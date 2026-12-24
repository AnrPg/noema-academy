/* code@1: the browser runner of JavaScript, TypeScript and SQL (an adapter of the port in types.ts, docs/INTERACTIVE_CODE.md).
   Where code runs: <iframe sandbox="allow-scripts"> (opaque origin "null": no app storage, cookies or same-origin requests)
   holding only OUR runner script (allowed by its hash), which starts one blob: Worker per run or test. The frame's policy blocks
   every request (connect-src 'none'); the Worker inherits it. The learner's code, the pack's tests and setup run only inside that
   Worker. TypeScript is turned into JavaScript on the page (program.ts). SQL runs on SQLite (sql.js): the page reads its two files
   once (engine/vendor/sqljs) and hands their bytes to the frame, which compiles the module once and gives it to every Worker; each
   run and each test starts from a fresh database with sql.setup. JavaScript files share one scope, joined in the order of the item's
   files with the entry last (no import or export). The comparisons are in grade.ts.

   Time: timeMs (clamped by grade.ts clampTime) is ONE budget for the whole job (a run, or all the tests of a test run together). It counts the time the learner's
   code runs; starting a fresh Worker for each test is not counted. A test that runs past what is left of the budget is a Timeout,
   and the tests after it are not run (error type NotRun). stop() ends the job at once.

   Output: stdout and stderr together keep at most OUT_MAX characters (one huge console.log too); a cut output is marked truncated.

   Grading integrity (JavaScript): before the learner's code runs, the harness captures what it needs (postMessage, Reflect.apply,
   the built-ins assertEqual compares with), locks assert, assertEqual, AssertionError, input, readLine and isMain on the global
   object (not writable, not configurable), removes Worker (a nested copy of the Worker would leak its secret), and makes a second
   evaluation of its own script a SyntaxError (importScripts of its own URL). The Worker's messages carry a random token per Worker
   that only the harness's closures hold; the frame ignores every other message. The test runs in a block that binds assert,
   assertEqual and AssertionError to the harness's own (a learner's function of the same name does not shadow them), and a code test
   passes only if that block finished (a learner's top-level `return` does not skip it). Learner code runs in strict mode. What stays
   possible: a test that relies on other built-ins (JSON.stringify, Array.prototype…) can be fooled by a learner who rewrites them;
   tests should compare with assert / assertEqual.

   isMain (JavaScript, TypeScript): true in Run and in output tests, false in code tests, like Python's __name__ == "__main__". Code
   that reads input at the top level belongs under `if (isMain) { … }`; a code test calls the learner's functions.

   Timers: after the program's main part ends, Run and output tests wait (within the budget) until the timers the program set have
   fired, so the output of setTimeout and of promises it did not await is kept. A timer still pending when the budget runs out is a
   timeout (the output so far is kept). A code test does not wait: its assertions have run.

   Files (JavaScript, TypeScript): the item's files that are not code (.txt, .csv, .json) are readable by name: readFile(name) gives
   the text (FileNotFoundError when there is no such file), readJson(name) its JSON value. Both are locked like assert.

   Output tests with "match": "regex" are matched in the frame, in a Worker of their own, on what is left of the job's budget (a slow
   pattern is that test's timeout, never a frozen page); matchRegex() offers the same to python.ts.

   A failed assertEqual without a message carries expected and got (the two values as text, at most 2,000 characters each) on its
   error (CodeError.expected / got), so the page words it in the learner's language; message keeps the English text for logs.

   SQL: a rows test compares the result of the LAST statement (a statement that returns no rows, such as UPDATE, gives an empty
   result); a result set keeps at most ROWS_MAX rows and counts the rest, and a cut result never matches. */
import type { RuntimeHost } from '../types.ts';
import {
  CELL_MAX,
  OUT_MAX,
  ROWS_MAX,
  TABLE_CHARS_MAX,
  capText,
  clampTime,
  errorKind,
  outputMatches,
  rowsDiff,
  rowsMatch,
  truthy,
} from './grade.ts';
import type { SandboxTable } from './grade.ts';
import { joinProgram, toJs, whereIs } from './program.ts';
import { planTree } from './sqlplan.ts';
import type { PlanRow } from './sqlplan.ts';
import type {
  CodeError,
  CodeJob,
  CodeRunner,
  CodeRunResult,
  CodeTestResult,
  SchemaColumn,
  SchemaIndex,
  SchemaTable,
  SqlInfo,
} from './types.ts';

type Obj = Readonly<Record<string, unknown>>;
const isObj = (v: unknown): v is Obj => v != null && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);
export const SQLJS = 'vendor/sqljs/1.13.0/';

/** the browser runner: the port, a way to stop the job that runs, and a regular expression matched off the page */
export interface SandboxRunner extends CodeRunner {
  /** ends the job that runs now (its Worker is stopped at once); that run() resolves with fail 'stopped'. With no job: nothing. */
  stop(): void;
  /** an output test's regular expression ("match": "regex", flag m) against text, in a Worker of the sandboxed frame stopped after
      timeMs (clamped as clampTime): a slow pattern is 'timeout', never a frozen page. 'unavailable' when the frame cannot start.
      JavaScript and TypeScript tests use it inside run(); python.ts can call it for its output tests. */
  matchRegex(pattern: string, text: string, timeMs: number): Promise<boolean | 'timeout' | 'unavailable'>;
  /** the code workshop's SQL view (sqlview.ts): in a fresh database of the same sealed frame, the setup, then the query's statements
      but its last; then EXPLAIN QUERY PLAN of the last statement, and the tables (sqlite_schema, pragma table_info, index_list,
      index_info, foreign_key_list, count(*)) after it. Under SQL_INFO_MS; never changes what run() does. It can be ended like a run:
      opts.signal aborting, or stop(), ends its Worker at once and it answers { fail: 'stopped' } (an aborted signal: before it
      starts). The caller draws a run's Result first and asks sqlInfo afterwards; it need not ask after a run that timed out,
      failed or met an error in the setup (the SQL view then says why Plan and Schema are empty). */
  sqlInfo(setup: string, query: string, opts?: SqlInfoOpts): Promise<SqlInfo>;
}

/** how a sqlInfo can be ended before it answers */
export interface SqlInfoOpts {
  /** aborting it ends the sqlInfo (its Worker in the frame is stopped): it answers { fail: 'stopped' } */
  readonly signal?: AbortSignal;
}

/** the time budget of sqlInfo (ms, after the setup: the query's earlier statements, the plan and the tables together) */
export const SQL_INFO_MS = 2000;

/* ---------- the code that runs inside the Worker ---------- */
/** the JavaScript harness (see the head of this file). @@H@@ (a random name), @@K@@ (the token), @@MODE@@ (run · code · output),
    @@BUDGET@@ (ms), @@STDIN@@ (the lines) and @@FILES@@ (the item's data files as one JSON text) are filled in by the frame for each
    Worker, in one pass (a value that holds "@@…@@" is never filled in again); the learner's program follows it */
const JS_HARNESS = String.raw`"use strict";
const __noemaOnce = 0;
{ const @@H@@ = (() => {
  const G = self, R = Reflect, apply = R.apply, defP = Object.defineProperty, gd = Object.getOwnPropertyDescriptor, P = Promise, then = P.prototype.then, Err = Error, Str = String, Num = Number;
  const K = @@K@@, MODE = @@MODE@@, BUDGET = @@BUDGET@@, LIM = ${String(OUT_MAX)}, IN = @@STDIN@@, FILES = JSON.parse(@@FILES@@), parse = JSON.parse;
  const post = G.postMessage, oST = G.setTimeout, oCT = G.clearTimeout, oSI = G.setInterval, perf = G.performance, pnow = perf.now;
  const now = () => apply(pnow, perf, []);
  const SPr = Str.prototype, slice = SPr.slice, indexOf = SPr.indexOf, split = SPr.split, rx = RegExp.prototype.exec, lineRe = /^:(\d+):/, href = Str(G.location.href);
  const is = Object.is, abs = Math.abs, mx = Math.max, isArr = Array.isArray, keys = Object.keys, own = Object.prototype.hasOwnProperty, stringify = JSON.stringify;
  const MP = Map.prototype, SP = Set.prototype, mSize = gd(MP, 'size').get, mHas = MP.has, mGet = MP.get, mEach = MP.forEach, sSize = gd(SP, 'size').get, sHas = SP.has, sEach = SP.forEach, dTime = Date.prototype.getTime;
  const brand = (f, v) => { try { apply(f, v, []); return true; } catch (e) { return false; } };
  try { delete G.Worker; } catch (e) { /* not there */ }
  try { delete G.SharedWorker; } catch (e) { /* not there */ }
  let out = '', err = '', n = 0, cut = false, li = 0, sent = false, ran = false, floating = null;
  const fmt = v => { if (typeof v === 'string') return v; try { const s = stringify(v); return s === undefined ? Str(v) : s; } catch (e) { try { return Str(v); } catch (x) { return '[object]'; } } };
  const put = (s, toErr) => { const room = LIM - n; if (s.length > room) { s = apply(slice, s, [0, room > 0 ? room : 0]); cut = true; } n += s.length; if (toErr) err += s; else out += s; };
  const w = (a, toErr) => { let s = ''; for (let i = 0; i < a.length; i++) { const room = LIM - n - s.length - 1; if (room <= 0) { cut = true; break; } let p = fmt(a[i]); if (p.length > room) { p = apply(slice, p, [0, room]); cut = true; } s += (i ? ' ' : '') + p; } put(s + '\n', toErr); };
  const con = G.console, o = (...a) => w(a, false), e2 = (...a) => w(a, true);
  con.log = con.info = con.debug = o; con.warn = con.error = e2;
  const input = p => { if (p != null) put(Str(p), false); return li < IN.length ? IN[li++] : null; };
  const readLine = () => (li < IN.length ? IN[li++] : null);
  class AssertionError extends Err { constructor(m, x) { super(m); defP(this, 'name', { value: 'AssertionError', writable: true, configurable: true }); if (x) { defP(this, 'expected', { value: x[0] }); defP(this, 'got', { value: x[1] }); } } }
  class FileNotFoundError extends Err { constructor(m) { super(m); defP(this, 'name', { value: 'FileNotFoundError', writable: true, configurable: true }); } }
  const readFile = name => { let k = Str(name); if (apply(slice, k, [0, 2]) === './') k = apply(slice, k, [2]); if (!apply(own, FILES, [k])) throw new FileNotFoundError('no file ' + stringify(k) + ' (the files: ' + stringify(keys(FILES)) + ')'); return FILES[k]; };
  const readJson = name => parse(readFile(name));
  const eq = (a, b) => {
    if (is(a, b)) return true;
    if (typeof a === 'number' && typeof b === 'number') return abs(a - b) <= 1e-9 * mx(1, abs(a), abs(b));
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
    if (isArr(a) !== isArr(b)) return false;
    const am = brand(mSize, a), bm = brand(mSize, b);
    if (am || bm) { if (!am || !bm || apply(mSize, a, []) !== apply(mSize, b, [])) return false; let ok = true; apply(mEach, a, [(v, k) => { if (ok && !(apply(mHas, b, [k]) && eq(v, apply(mGet, b, [k])))) ok = false; }]); return ok; }
    const as = brand(sSize, a), bs = brand(sSize, b);
    if (as || bs) { if (!as || !bs || apply(sSize, a, []) !== apply(sSize, b, [])) return false; let ok = true; apply(sEach, a, [v => { if (ok && !apply(sHas, b, [v])) ok = false; }]); return ok; }
    const ad = brand(dTime, a), bd = brand(dTime, b);
    if (ad || bd) return ad && bd && is(apply(dTime, a, []), apply(dTime, b, []));
    const ka = keys(a), kb = keys(b);
    if (ka.length !== kb.length) return false;
    for (let i = 0; i < ka.length; i++) { const k = ka[i]; if (!apply(own, b, [k]) || !eq(a[k], b[k])) return false; }
    return true;
  };
  const assert = (c, m) => { if (!c) throw new AssertionError(m ? Str(m) : ''); };
  const assertEqual = (a, b, m) => { if (eq(a, b)) return; if (m) throw new AssertionError(Str(m)); const x = apply(slice, fmt(b), [0, 2000]), y = apply(slice, fmt(a), [0, 2000]); throw new AssertionError('expected ' + x + ', got ' + y, [x, y]); };
  const lock = (k, v) => defP(G, k, { value: v, writable: false, enumerable: false, configurable: false });
  lock('assert', assert); lock('assertEqual', assertEqual); lock('AssertionError', AssertionError); lock('input', input); lock('readLine', readLine); lock('readFile', readFile); lock('readJson', readJson); lock('isMain', MODE !== 'code');
  const pend = Object.create(null); let pn = 0;
  const drop = id => { if (pend[id] === 1) { pend[id] = 0; pn--; } };
  G.setTimeout = (fn, ms, ...a) => { const id = apply(oST, G, [() => { drop(id); if (typeof fn === 'function') apply(fn, G, a); }, ms]); pend[id] = 1; pn++; return id; };
  G.setInterval = (fn, ms, ...a) => { const id = apply(oSI, G, [() => { if (typeof fn === 'function') apply(fn, G, a); }, ms]); pend[id] = 1; pn++; return id; };
  G.clearTimeout = G.clearInterval = id => { drop(id); apply(oCT, G, [id]); };
  const atOf = st => { const r = [], L = apply(split, st, ['\n']); for (let i = 0; i < L.length && r.length < 20; i++) { const l = L[i], j = apply(indexOf, l, [href]); if (j < 0) continue; const m = apply(rx, lineRe, [apply(slice, l, [j + href.length])]); if (m) r[r.length] = Num(m[1]); } return r; };
  const errOf = e => { try { if (e !== null && (typeof e === 'object' || typeof e === 'function')) { const nm = e.name, msg = e.message, st = e.stack, ex = e.expected, gt = e.got; const r = { type: typeof nm === 'string' && nm ? apply(slice, nm, [0, 100]) : 'Error', message: apply(slice, msg === undefined ? Str(e) : Str(msg), [0, 2000]), at: typeof st === 'string' ? atOf(st) : [] }; if (typeof ex === 'string' && typeof gt === 'string') { r.expected = apply(slice, ex, [0, 2000]); r.got = apply(slice, gt, [0, 2000]); } return r; } return { type: 'Error', message: apply(slice, Str(e), [0, 2000]), at: [] }; } catch (x) { return { type: 'Error', message: '', at: [] }; } };
  G.addEventListener('unhandledrejection', ev => { if (!floating) floating = errOf(ev.reason); ev.preventDefault(); });
  const done = (error, late) => { if (sent) return; sent = true; apply(post, G, [{ k: K, t: 'done', stdout: out, stderr: err, error: error || null, timeout: late === true, cut }]); };
  apply(post, G, [{ k: K, t: 'go' }]);
  const deadline = now() + BUDGET - 25;
  const settle = () => new P(res => { let idle = 0; const tick = () => { if (pn > 0) idle = 0; else if (++idle > 2) return res(false); if (pn > 0 && now() >= deadline) return res(true); apply(oST, G, [tick, pn > 0 ? 5 : 0]); }; apply(oST, G, [tick, 0]); });
  const ok = () => { if (MODE === 'code') { done(ran ? null : { type: 'Ended', message: 'the program ended before the test ran', at: [] }); return; } apply(then, settle(), [late => done(floating, late)]); };
  const bad = e => done(errOf(e));
  return { assert, assertEqual, AssertionError, start: p => { apply(then, p, [ok, bad]); }, ran: () => { ran = true; } };
})();`;

/** the SQL harness (after sql.js): runs the setup and the learner's SQL in a fresh database, then the test's query */
const SQL_HARNESS = String.raw`
const __cell = v => (v instanceof Uint8Array ? '[' + v.length + ' bytes]' : typeof v === 'string' && v.length > ${String(CELL_MAX)} ? v.slice(0, ${String(CELL_MAX)}) + '…' : v);
self.onmessage = async e => {
  const d = e.data;
  try {
    const SQL = await initSqlJs({ instantiateWasm: (imports, ok) => { WebAssembly.instantiate(d.module, imports).then(i => ok(i)); return {}; } });
    const db = new SQL.Database();
    try { if (d.setup) db.exec(d.setup); } catch (x) { postMessage({ error: { type: 'SetupError', message: String(x && x.message || x).slice(0, 2000) } }); return; }
    postMessage({ k: 'go' });
    const tables = []; let last = -1, room = ${String(TABLE_CHARS_MAX)};
    try {
      for (const st of db.iterateStatements(d.sql)) {
        const columns = st.getColumnNames();
        if (!columns.length) { while (st.step()) { /* a statement that returns no rows */ } last = -1; continue; }
        const t = { columns, rows: [], rowCount: 0, cut: false };
        while (st.step()) {
          t.rowCount++;
          if (t.rows.length < ${String(ROWS_MAX)} && room > 0) { const r = st.get().map(__cell); for (const v of r) room -= typeof v === 'string' ? v.length + 2 : 8; t.rows.push(r); }
          else t.cut = true;
        }
        tables.push(t); last = tables.length - 1;
      }
    } catch (x) { postMessage({ tables: [], error: { type: 'SQLError', message: String(x && x.message || x).slice(0, 2000) } }); return; }
    let check = null;
    if (d.query) { try { const r = db.exec(d.query); const v = r[0] && r[0].values[0] ? r[0].values[0][0] : null; check = { value: v }; } catch (x) { check = { error: String(x && x.message || x).slice(0, 2000) }; } }
    postMessage({ tables, last, check });
  } catch (x) { postMessage({ fail: 'build', message: String(x && x.message || x) }); }
};
`;

/** the SQL view's harness (after sql.js, sandbox.ts sqlInfo): the setup, the query's statements but its last, EXPLAIN QUERY PLAN of the
    last, then the last itself when it returns no rows (so a CREATE INDEX shows in the schema), then the tables */
const SQL_INFO_HARNESS = String.raw`
self.onmessage = async e => {
  const d = e.data;
  const msg = x => String(x && x.message || x).slice(0, 2000);
  try {
    const SQL = await initSqlJs({ instantiateWasm: (imports, ok) => { WebAssembly.instantiate(d.module, imports).then(i => ok(i)); return {}; } });
    const db = new SQL.Database();
    try { if (d.setup) db.exec(d.setup); } catch (x) { postMessage({ fail: 'setup', message: msg(x) }); return; }
    postMessage({ k: 'go' });
    const blank = s => !String(s || '').replace(/--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g, '').replace(/[\s;]+/g, '');
    let plan = [], planError = null, last = '';
    try {
      const it = db.iterateStatements(d.sql || '');
      for (const st of it) {
        if (blank(it.getRemainingSQL())) { last = st.getSQL(); break; }
        while (st.step()) { /* an earlier statement */ }
      }
    } catch (x) { planError = msg(x); }
    if (last && planError === null) {
      try { const r = db.exec('EXPLAIN QUERY PLAN ' + last); plan = r[0] ? r[0].values.slice(0, 500).map(v => ({ id: Number(v[0]), parent: Number(v[1]), detail: String(v[3]).slice(0, 500) })) : []; }
      catch (x) { planError = msg(x); }
      try { const st = db.prepare(last); if (!st.getColumnNames().length) while (st.step()) { /* CREATE, INSERT…: the schema after it */ } st.free(); } catch (x) { /* its error is the run's to show */ }
    }
    const q = (sql, p) => { const st = db.prepare(sql); try { if (p) st.bind(p); const out = []; while (st.step()) out.push(st.get()); return out; } finally { st.free(); } };
    const schema = [];
    for (const [name, type] of q("SELECT name, type FROM sqlite_schema WHERE type IN ('table', 'view') AND substr(name, 1, 7) <> 'sqlite_' ORDER BY type, name LIMIT 60")) {
      const fk = {};
      if (type === 'table') for (const r of q('SELECT "from", "table", "to" FROM pragma_foreign_key_list(?)', [name])) fk[r[0]] = r[1] + (r[2] == null ? '' : '.' + r[2]);
      const columns = q('SELECT name, type, "notnull", pk FROM pragma_table_info(?)', [name]).slice(0, 200).map(r => {
        const c = { name: String(r[0]), type: String(r[1] || ''), pk: Number(r[3]) || 0, notNull: r[2] === 1 };
        if (fk[r[0]]) c.ref = fk[r[0]];
        return c;
      });
      const indexes = type !== 'table' ? [] : q('SELECT name, "unique", origin FROM pragma_index_list(?) ORDER BY name', [name]).slice(0, 50).map(r => ({
        name: String(r[0]), unique: r[1] === 1, auto: r[2] !== 'c',
        columns: q('SELECT name FROM pragma_index_info(?) ORDER BY seqno', [r[0]]).map(c => (c[0] == null ? '…' : String(c[0]))),
      }));
      const t = { name: String(name), kind: type === 'view' ? 'view' : 'table', columns, indexes };
      if (type === 'table') { try { t.rows = Number(q('SELECT count(*) FROM "' + String(name).replace(/"/g, '""') + '"')[0][0]); } catch (x) { /* no count */ } }
      schema.push(t);
    }
    postMessage({ plan, planError, schema });
  } catch (x) { postMessage({ fail: 'build', message: msg(x) }); }
};
`;

/* ---------- the runner script of the sandboxed frame (its source is this function's text: self-contained) ---------- */
function frameMain(
  N: string,
  JSH: string,
  SQLH: string,
  OUT: number,
  EK: (m: string) => { type: string; message: string },
  SQLI: string,
): void {
  'use strict';
  type M = Record<string, unknown>;
  /** a job in the frame: stop() sets aborted and ends its Worker */
  interface Handle {
    aborted: boolean;
    kill: (() => void) | null;
  }
  /** a Worker gets this long to start (load its script, build its database) before its budget starts */
  const BOOT_MS = 10000;
  /** the frame's own stop comes this long after the budget (the harness reports a pending timer just before it) */
  const GRACE_MS = 150;
  let port: MessagePort | null = null,
    sqlJs = '',
    sqlModule: WebAssembly.Module | null = null;
  const jobs = new Map<unknown, Handle>();
  const tx = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
  const cap = (v: unknown): string => tx(v).slice(0, OUT);
  const rnd = (): string => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
  /** one Worker for one source. Its budget (ms) starts when it says 'go'; resolves with its result (or {timeout}, {crash},
      {stopped}) and how long it ran. With a token, only messages that carry it count. */
  function once(src: string, init: unknown, budget: number, token: string | null, h: Handle): Promise<{ r: M; used: number }> {
    return new Promise(res => {
      let w: Worker | null = null,
        done = false,
        t0 = 0,
        t: ReturnType<typeof setTimeout> | undefined;
      const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
      const end = (r: M): void => {
        if (done) return;
        done = true;
        clearTimeout(t);
        w?.terminate();
        URL.revokeObjectURL(url);
        h.kill = null;
        res({ r, used: t0 ? performance.now() - t0 : 0 });
      };
      t = setTimeout(() => {
        end({ timeout: true });
      }, BOOT_MS);
      h.kill = () => {
        end({ stopped: true });
      };
      try {
        w = new Worker(url);
      } catch (e) {
        end({ fail: 'worker', message: String(e) });
        return;
      }
      w.onmessage = e => {
        const d = e.data as M | null;
        if (!d || typeof d !== 'object') return;
        if (token !== null && d.k !== token) return; // not the harness: the learner's own postMessage
        if (token !== null ? d.t === 'go' : d.k === 'go') {
          if (t0) return;
          t0 = performance.now();
          clearTimeout(t);
          t = setTimeout(
            () => {
              end({ timeout: true });
            },
            Math.max(0, budget) + GRACE_MS,
          );
          return;
        }
        end(d);
      };
      w.onerror = e => {
        e.preventDefault();
        const k = EK(e.message);
        end({ crash: { type: k.type, message: cap(k.message), at: e.lineno } });
      };
      if (init !== undefined) w.postMessage(init);
    });
  }
  /** the Worker that matches an output test's regular expression (flag m) against the output, off the page and under the budget */
  const RXW =
    "postMessage({ k: 'go' }); onmessage = function (e) { var r = false; try { r = new RegExp(e.data.w, 'm').test(e.data.g); } catch (x) { r = false; } postMessage({ k: 'rx', m: r === true }); };";
  async function job(j: M, h: Handle): Promise<M> {
    let left = Number(j.timeMs) > 0 ? Number(j.timeMs) : 0; // clamped on the page (grade.ts clampTime)
    const step = async (src: string, init: unknown, token: string | null): Promise<M> => {
      const { r, used } = await once(src, init, left, token, h);
      left -= used;
      return r;
    };
    const list = (j.tests as M[] | undefined) || [];
    if (j.language === 'sql') {
      if (!sqlModule) return { fail: 'build' };
      const run = (query: unknown): Promise<M> =>
        step(sqlJs + '\n' + SQLH, { module: sqlModule, setup: tx(j.sqlSetup), sql: tx(j.sql), query: query || null }, null);
      if (j.mode === 'run') {
        const r = await run(null);
        return r.stopped ? { fail: 'stopped' } : r;
      }
      const out: M[] = [];
      for (const t of list) {
        if (h.aborted) return { fail: 'stopped' };
        if (left <= 0) break; // the budget is spent: the rest are not run
        const r = await run(t.query);
        if (r.stopped) return { fail: 'stopped' };
        out.push(r);
        if (r.timeout) break;
      }
      return { tests: out };
    }
    // JavaScript: the harness, then the setup and the files, then the test, in one async function
    const build = (stdin: string, test: string, mode: string): { src: string; at: readonly [number, number]; token: string } => {
      const H = '__h' + rnd(),
        token = rnd();
      const fill: Record<string, string> = {
        H,
        K: JSON.stringify(token),
        MODE: JSON.stringify(mode),
        BUDGET: String(Math.max(0, Math.floor(left))),
        STDIN: JSON.stringify(stdin.split('\n')),
        FILES: JSON.stringify(JSON.stringify(j.files && typeof j.files === 'object' ? j.files : {})),
      };
      const harness = JSH.replace(/@@(H|K|MODE|BUDGET|STDIN|FILES)@@/g, (_m: string, k: string) => fill[k] ?? '');
      const pre = harness + '\n' + H + '.start((async () => {\n';
      const a0 = pre.split('\n').length - 1; // the line before the first of the program
      const body = tx(j.program);
      const src =
        pre +
        body +
        `\n;{ const assert = ${H}.assert, assertEqual = ${H}.assertEqual, AssertionError = ${H}.AssertionError;\n` +
        test +
        `\n}\n${H}.ran();\n})());\n}\n`;
      return { src, at: [a0, a0 + body.split('\n').length + 1] as const, token }; // and the line before the first of the test
    };
    const fix = (r: M, at: readonly [number, number]): M => {
      const res: M = {
        ...r,
        stdout: cap(r.stdout),
        stderr: cap(r.stderr),
        cut: r.cut === true || tx(r.stdout).length + tx(r.stderr).length > OUT,
      };
      const e = (r.error || r.crash) as M | undefined;
      if (e && typeof e === 'object') {
        const lines = Array.isArray(e.at) ? (e.at as unknown[]).map(Number) : [Number(e.at) || 0];
        const n = lines.find(x => x > at[0]) ?? 0; // the first place that is not the harness
        const where = n > at[1] ? { inTest: true } : n > at[0] ? { line: n - at[0] } : {};
        const values = typeof e.expected === 'string' && typeof e.got === 'string' ? { expected: cap(e.expected), got: cap(e.got) } : {};
        return { ...res, error: { type: cap(e.type), message: cap(e.message), ...where, ...values }, crash: undefined };
      }
      return res;
    };
    const one = async (stdin: string, test: string, mode: string): Promise<M> => {
      const b = build(stdin, test, mode);
      return fix(await step(b.src, undefined, b.token), b.at);
    };
    if (j.mode === 'run') {
      const r = await one(tx(j.stdin), '', 'run');
      return r.stopped ? { fail: 'stopped' } : r;
    }
    const out: M[] = [];
    for (const t of list) {
      if (h.aborted) return { fail: 'stopped' };
      if (left <= 0) break;
      const r = await one(tx(t.stdin), t.output != null ? '' : tx(t.code), t.output != null ? 'output' : 'code');
      if (r.stopped) return { fail: 'stopped' };
      if (t.output != null && t.match === 'regex' && !r.timeout && !r.error) {
        // the pattern runs here, in its own Worker, on what is left of the budget: a slow pattern is this test's timeout
        const m = await step(RXW, { w: tx(t.output), g: tx(r.stdout) }, null);
        if (m.stopped) return { fail: 'stopped' };
        const x: M = m.timeout ? { ...r, timeout: true } : { ...r, rx: m.m === true };
        out.push(x);
        if (x.timeout) break;
        continue;
      }
      out.push(r);
      if (r.timeout) break;
    }
    return { tests: out };
  }
  function onPort(e: MessageEvent): void {
    const d = e.data as M;
    if (d.k === 'sql') {
      sqlJs = tx(d.js);
      WebAssembly.compile(d.wasm as ArrayBuffer).then(
        m => {
          sqlModule = m;
          port?.postMessage({ k: 'sql:ok' });
        },
        () => port?.postMessage({ k: 'sql:fail' }),
      );
      return;
    }
    if (d.k === 'stop') {
      const h = jobs.get(d.id);
      if (h) {
        h.aborted = true;
        h.kill?.();
      }
      return;
    }
    if (d.k === 'sqlinfo') {
      // the SQL view (sqlInfo): its own Worker on a fresh database, under its own short budget
      const id = d.id;
      if (!sqlModule) {
        port?.postMessage({ k: 'done', id, r: { fail: 'build' } });
        return;
      }
      const h: Handle = { aborted: false, kill: null };
      jobs.set(id, h); // a 'stop' with its id ends its Worker (SandboxRunner.stop, or the caller's signal)
      once(sqlJs + '\n' + SQLI, { module: sqlModule, setup: tx(d.setup), sql: tx(d.sql) }, Number(d.ms) || 0, null, h).then(
        ({ r }) => {
          jobs.delete(id);
          port?.postMessage({
            k: 'done',
            id,
            r: r.stopped || h.aborted ? { fail: 'stopped' } : r.timeout ? { fail: 'timeout' } : r.crash ? { fail: 'build' } : r,
          });
        },
        (x: unknown) => {
          jobs.delete(id);
          port?.postMessage({ k: 'done', id, r: { fail: 'build', message: String(x) } });
        },
      );
      return;
    }
    if (d.k === 'rx') {
      const id = d.id;
      const h: Handle = { aborted: false, kill: null };
      once(RXW, { w: tx(d.w), g: tx(d.g) }, Number(d.ms) || 0, null, h).then(
        ({ r }) => {
          port?.postMessage({ k: 'done', id, r: r.timeout ? { timeout: true } : { rx: r.m === true } });
        },
        (x: unknown) => port?.postMessage({ k: 'done', id, r: { fail: 'build', message: String(x) } }),
      );
      return;
    }
    if (d.k === 'job') {
      const id = d.id;
      const h: Handle = { aborted: false, kill: null };
      jobs.set(id, h);
      job(d.job as M, h).then(
        r => {
          jobs.delete(id);
          port?.postMessage({ k: 'done', id, r });
        },
        (x: unknown) => {
          jobs.delete(id);
          port?.postMessage({ k: 'done', id, r: { fail: 'build', message: String(x) } });
        },
      );
    }
  }
  addEventListener('message', e => {
    if (port || !e.ports[0] || !e.data || (e.data as M).t !== 'port' || (e.data as M).nonce !== N) return;
    port = e.ports[0];
    port.onmessage = onPort;
    port.postMessage({ k: 'ready' });
  });
  parent.postMessage({ t: 'hello', nonce: N }, '*');
}

const CSP = (hash: string): string =>
  [
    "default-src 'none'",
    `script-src 'sha256-${hash}' blob: 'wasm-unsafe-eval'`,
    'worker-src blob:',
    'child-src blob:',
    "connect-src 'none'",
    "frame-src 'none'",
    "img-src 'none'",
    "style-src 'none'",
    "font-src 'none'",
    "media-src 'none'",
    "object-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
    "manifest-src 'none'",
  ].join('; ');
const ALLOW = ['camera', 'microphone', 'geolocation', 'usb', 'payment', 'display-capture', 'fullscreen', 'clipboard-read']
  .map(f => f + " 'none'")
  .join('; ');
const b64sha = async (text: string): Promise<string> =>
  btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))));
async function frameDoc(nonce: string): Promise<string> {
  const js =
    `(${frameMain.toString()})(${JSON.stringify(nonce)}, ${JSON.stringify(JS_HARNESS)}, ${JSON.stringify(SQL_HARNESS)}, ${String(OUT_MAX)}, ${errorKind.toString()}, ${JSON.stringify(SQL_INFO_HARNESS)});`.replace(
      /<\/(script)/gi,
      '<\\/$1',
    );
  const csp = CSP(await b64sha(js)).replace(/"/g, '&quot;');
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><script>${js}</script></head><body></body></html>`;
}

/** the files of a JavaScript or TypeScript job that are not code (.txt, .csv, .json): what readFile(name) reads */
const dataFiles = (files: Readonly<Record<string, string>>): Record<string, string> => {
  const r: Record<string, string> = {};
  for (const [n, v] of Object.entries(files)) if (!/\.(js|ts)$/.test(n) && typeof v === 'string') r[n] = v;
  return r;
};

/** the frame's answer to sqlinfo, read as data (every field checked and capped) */
function sqlInfoOf(r: Obj): SqlInfo {
  const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  const rows: PlanRow[] = arr(r.plan)
    .filter(isObj)
    .slice(0, 500)
    .map(x => ({ id: Number(x.id) || 0, parent: Number(x.parent) || 0, detail: str(x.detail).slice(0, 500) }));
  const schema: SchemaTable[] = arr(r.schema)
    .filter(isObj)
    .slice(0, 60)
    .map((x): SchemaTable => {
      const columns = arr(x.columns)
        .filter(isObj)
        .slice(0, 200)
        .map((c): SchemaColumn => {
          const ref = str(c.ref);
          return { name: str(c.name), type: str(c.type), pk: Number(c.pk) || 0, notNull: c.notNull === true, ...(ref ? { ref } : {}) };
        });
      const indexes = arr(x.indexes)
        .filter(isObj)
        .slice(0, 50)
        .map((i): SchemaIndex => ({
          name: str(i.name),
          unique: i.unique === true,
          auto: i.auto === true,
          columns: arr(i.columns).map(c => str(c)),
        }));
      return {
        name: str(x.name),
        kind: x.kind === 'view' ? 'view' : 'table',
        columns,
        indexes,
        ...(typeof x.rows === 'number' && Number.isFinite(x.rows) ? { rows: x.rows } : {}),
      };
    });
  const planError = typeof r.planError === 'string' ? r.planError.slice(0, 2000) : undefined;
  return { plan: planTree(rows), schema, ...(planError != null ? { planError } : {}) };
}

const NOT_RUN: CodeTestResult = { ok: false, error: { type: 'NotRun', message: '' } };
const TIMEOUT: CodeTestResult = { ok: false, error: { type: 'Timeout', message: '' } };

/** the browser runner for one host (mounted in box: a hidden frame). A frame that does not start (or cannot be built) is dropped,
    and the next run builds a new one. */
export function createSandboxRunner(host: Pick<RuntimeHost, 'asset' | 'warn'>, box: HTMLElement): SandboxRunner {
  let closed = false,
    seq = 0,
    sqlReady: Promise<'ok' | 'offline' | 'build'> | null = null,
    conn: Promise<MessagePort | null> | null = null,
    live: MessagePort | null = null,
    frame: HTMLIFrameElement | null = null,
    unlisten: (() => void) | null = null,
    cur: { id: string; stopped: boolean; halt: (r: CodeRunResult) => void } | null = null;
  /** the sqlInfo calls that have not answered yet: each one's way to end it (stop() ends them all) */
  const infos = new Map<string, () => void>();
  const waits = new Map<string, (r: Obj) => void>();

  /** builds the sandboxed frame and resolves with its port (null: it did not start in 15 s, or cannot be built here) */
  function connect(): Promise<MessagePort | null> {
    const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
    const f = document.createElement('iframe');
    f.setAttribute('sandbox', 'allow-scripts'); // exactly this token: never allow-same-origin
    f.setAttribute('allow', ALLOW);
    f.setAttribute('referrerpolicy', 'no-referrer');
    f.setAttribute('aria-hidden', 'true');
    f.setAttribute('title', 'code');
    f.className = 'act-coderunner';
    f.style.cssText = 'position:absolute;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
    frame = f;
    return new Promise<MessagePort | null>(res => {
      let settled = false;
      const finish = (p: MessagePort | null): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        removeEventListener('message', hello);
        unlisten = null;
        res(p);
      };
      const hello = (e: MessageEvent): void => {
        const d = e.data as Obj | null;
        if (e.source !== f.contentWindow || !isObj(d) || d.t !== 'hello' || d.nonce !== nonce) return;
        removeEventListener('message', hello);
        const ch = new MessageChannel();
        ch.port1.onmessage = (m: MessageEvent) => {
          const x = m.data as Obj | null;
          if (!isObj(x)) return;
          if (x.k === 'ready') finish(ch.port1);
          else if (x.k === 'done' && typeof x.id === 'string') {
            const w = waits.get(x.id);
            waits.delete(x.id);
            w?.(isObj(x.r) ? x.r : {});
          } else if (x.k === 'sql:ok' || x.k === 'sql:fail') {
            const w = waits.get('sql');
            waits.delete('sql');
            w?.({ ok: x.k === 'sql:ok' });
          }
        };
        f.contentWindow?.postMessage({ t: 'port', nonce }, '*', [ch.port2]);
      };
      addEventListener('message', hello);
      unlisten = () => {
        finish(null);
      };
      const timer = setTimeout(() => {
        host.warn('[noema] code@1: the code frame did not start');
        finish(null);
      }, 15000);
      frameDoc(nonce).then(
        doc => {
          if (closed || settled) {
            finish(null);
            return;
          }
          f.srcdoc = doc;
          box.append(f);
        },
        (e: unknown) => {
          host.warn('[noema] code@1: the code frame cannot be built here (crypto.subtle?)', e);
          finish(null);
        },
      );
    });
  }
  /** the frame's port; a frame that did not start is dropped, so the next call builds a new one */
  async function portNow(): Promise<MessagePort | null> {
    const c = (conn = conn ?? connect());
    const p = await c;
    if (p) live = p;
    else if (conn === c) {
      conn = null;
      sqlReady = null;
      frame?.remove();
      frame = null;
    }
    return p;
  }
  const ask = async (msg: Obj, key: string, alive: () => boolean = () => true): Promise<Obj> => {
    const port = await portNow();
    if (closed) return { fail: 'closed' };
    if (!alive()) return { fail: 'stopped' };
    if (!port) return { fail: 'unavailable' };
    return new Promise<Obj>(res => {
      waits.set(key, res);
      port.postMessage(msg);
    });
  };
  /** sql.js in the frame: 'ok', 'offline' (its files could not be read) or 'build' (they could not be compiled); a failure is tried
      again on the next run */
  const sql = (): Promise<'ok' | 'offline' | 'build'> =>
    (sqlReady =
      sqlReady ??
      (async (): Promise<'ok' | 'offline' | 'build'> => {
        let js: string, wasm: ArrayBuffer;
        try {
          [js, wasm] = await Promise.all([
            fetch(host.asset(SQLJS + 'sql-wasm.js')).then(r => (r.ok ? r.text() : Promise.reject(new Error(String(r.status))))),
            fetch(host.asset(SQLJS + 'sql-wasm.wasm')).then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status))))),
          ]);
        } catch (e) {
          host.warn('[noema] code@1 sql.js', e);
          return 'offline';
        }
        const r = await ask({ k: 'sql', js, wasm }, 'sql');
        if (r.ok !== true) host.warn('[noema] code@1 sql.js could not start', r.fail ?? '');
        return r.ok === true ? 'ok' : 'build';
      })().then(v => {
        if (v !== 'ok') sqlReady = null;
        return v;
      }));

  async function work(job: CodeJob, id: string, alive: () => boolean): Promise<CodeRunResult> {
    if (job.language === 'sql') {
      const s = await sql();
      if (!alive()) return { stdout: '', stderr: '', fail: 'stopped' };
      if (s !== 'ok') return { stdout: '', stderr: '', fail: s };
      const sqlText = job.files[job.entry] ?? '';
      const r = await ask(
        {
          k: 'job',
          id,
          job: {
            mode: job.mode,
            language: 'sql',
            timeMs: clampTime(job.timeMs),
            sqlSetup: job.sqlSetup,
            sql: sqlText,
            tests: job.tests.map(t => ({ query: t.query ?? null })),
          },
        },
        id,
        alive,
      );
      if (typeof r.fail === 'string') return { stdout: '', stderr: '', fail: r.fail };
      const one = (x: Obj): { tables: SandboxTable[]; last: SandboxTable | undefined; error?: CodeError; timeout?: boolean } => {
        const tables = Array.isArray(x.tables) ? (x.tables as SandboxTable[]) : [];
        const last = typeof x.last === 'number' ? (x.last >= 0 ? tables[x.last] : undefined) : tables.at(-1);
        return {
          tables,
          last,
          ...(isObj(x.error) ? { error: { type: str(x.error.type, 'Error'), message: str(x.error.message), file: job.entry } } : {}),
          ...(x.timeout === true ? { timeout: true } : {}),
        };
      };
      if (job.mode === 'run') {
        const o = one(r);
        return {
          stdout: '',
          stderr: '',
          tables: o.tables,
          ...(o.error ? { error: o.error } : {}),
          ...(o.timeout ? { timeout: true } : {}),
        };
      }
      const list = Array.isArray(r.tests) ? (r.tests as Obj[]) : [];
      return {
        stdout: '',
        stderr: '',
        tests: job.tests.map((t, i): CodeTestResult => {
          const x = list[i];
          if (!x) return NOT_RUN;
          const o = one(x);
          if (o.timeout) return TIMEOUT;
          if (o.error) return { ok: false, error: o.error };
          if (t.query != null) {
            const c = isObj(x.check) ? x.check : {};
            if (typeof c.error === 'string') return { ok: false, error: { type: 'CheckError', message: c.error } };
            return { ok: truthy(c.value) };
          }
          const want = t.rows ?? [];
          if (rowsMatch(o.last, want, t.columns, t.ordered === true)) return { ok: true };
          return {
            ok: false,
            got: o.last ? JSON.stringify(o.last.rows.slice(0, 5)) : '',
            diff: rowsDiff(o.last, want, t.columns, t.ordered === true),
          };
        }),
      };
    }
    const joined = joinProgram(job);
    if ('error' in joined) {
      return job.mode === 'run'
        ? { stdout: '', stderr: '', error: joined.error }
        : { stdout: '', stderr: '', error: joined.error, tests: job.tests.map(() => ({ ok: false, error: joined.error })) };
    }
    const setup = toJs(job.language, job.setup, 'setup.ts');
    const tests = job.tests.map(t => ({
      ...t,
      code: t.code
        ? (() => {
            const r = toJs(job.language, t.code, 'test.ts');
            return 'js' in r ? r.js : 'throw new SyntaxError("test")';
          })()
        : '',
    }));
    const r = await ask(
      {
        k: 'job',
        id,
        job: {
          mode: job.mode,
          language: job.language,
          timeMs: clampTime(job.timeMs),
          program: (job.setup && 'js' in setup ? setup.js + '\n' : '') + joined.program,
          stdin: job.stdin,
          files: dataFiles(job.files),
          tests,
        },
      },
      id,
      alive,
    );
    if (typeof r.fail === 'string') return { stdout: '', stderr: '', fail: r.fail };
    const setupLines = 'js' in setup && job.setup ? setup.js.split('\n').length : 0;
    const errOf = (x: Obj): CodeError | undefined => {
      if (!isObj(x.error)) return undefined;
      const e = x.error,
        line = typeof e.line === 'number' ? e.line - setupLines : 0;
      return {
        type: str(e.type, 'Error'),
        message: str(e.message),
        ...(e.inTest === true ? { inTest: true } : {}),
        ...(typeof e.expected === 'string' && typeof e.got === 'string' ? { expected: e.expected, got: e.got } : {}),
        ...(line > 0 ? whereIs(joined.starts, line) : {}),
      };
    };
    if (job.mode === 'run') {
      const e = errOf(r);
      const so = capText(r.stdout),
        se = capText(r.stderr, OUT_MAX - so.text.length);
      return {
        stdout: so.text,
        stderr: se.text,
        ...(e ? { error: e } : {}),
        ...(r.timeout === true ? { timeout: true } : {}),
        ...(r.cut === true || so.cut || se.cut ? { truncated: true } : {}),
      };
    }
    const list = Array.isArray(r.tests) ? (r.tests as Obj[]) : [];
    return {
      stdout: '',
      stderr: '',
      tests: job.tests.map((t, i): CodeTestResult => {
        const x = list[i];
        if (!x) return NOT_RUN;
        if (x.timeout === true) return TIMEOUT;
        const e = errOf(x);
        if (e) return { ok: false, error: e };
        if (t.output != null) {
          const got = capText(x.stdout).text;
          // a regular expression was matched in the frame (off the page, under the budget): its answer is rx
          const ok = t.match === 'regex' ? x.rx === true : outputMatches(got, t.output, t.match);
          return ok ? { ok } : { ok, got: got.slice(0, 2000) };
        }
        return { ok: true };
      }),
    };
  }

  async function run(job: CodeJob): Promise<CodeRunResult> {
    if (closed) return { stdout: '', stderr: '', fail: 'closed' };
    const id = 'c' + String(++seq);
    let halt: (r: CodeRunResult) => void = () => undefined;
    const halted = new Promise<CodeRunResult>(res => {
      halt = res;
    });
    const me = { id, stopped: false, halt };
    cur = me;
    try {
      return await Promise.race([work(job, id, () => !me.stopped && !closed), halted]);
    } finally {
      if (cur === me) cur = null;
    }
  }
  function stop(): void {
    for (const end of [...infos.values()]) end();
    const c = cur;
    if (!c) return;
    cur = null;
    c.stopped = true;
    waits.delete(c.id);
    live?.postMessage({ k: 'stop', id: c.id });
    c.halt({ stdout: '', stderr: '', fail: 'stopped' });
  }

  async function matchRegex(pattern: string, text: string, timeMs: number): Promise<boolean | 'timeout' | 'unavailable'> {
    if (closed) return 'unavailable';
    const id = 'x' + String(++seq);
    const r = await ask({ k: 'rx', id, w: pattern, g: text, ms: clampTime(timeMs) }, id);
    if (typeof r.fail === 'string') return 'unavailable';
    return r.timeout === true ? 'timeout' : r.rx === true;
  }

  async function sqlInfo(setup: string, query: string, opts: SqlInfoOpts = {}): Promise<SqlInfo> {
    const { signal } = opts;
    if (closed) return { fail: 'closed' };
    if (signal?.aborted) return { fail: 'stopped' };
    const id = 'q' + String(++seq);
    let ended = false;
    let halt: (r: Obj) => void = () => undefined;
    const halted = new Promise<Obj>(res => {
      halt = res;
    });
    const end = (): void => {
      if (ended) return;
      ended = true;
      infos.delete(id);
      if (waits.delete(id)) live?.postMessage({ k: 'stop', id });
      halt({ fail: 'stopped' });
    };
    infos.set(id, end);
    signal?.addEventListener('abort', end, { once: true });
    try {
      const work = async (): Promise<Obj> => {
        const s = await sql();
        if (s !== 'ok') return { fail: s };
        if (ended) return { fail: 'stopped' };
        return ask({ k: 'sqlinfo', id, setup, sql: query, ms: SQL_INFO_MS }, id, () => !ended && !closed);
      };
      const r = await Promise.race([work(), halted]);
      if (typeof r.fail === 'string') return { fail: r.fail };
      return sqlInfoOf(r);
    } finally {
      ended = true;
      infos.delete(id);
      signal?.removeEventListener('abort', end);
    }
  }

  return {
    run,
    stop,
    matchRegex,
    sqlInfo,
    close() {
      stop();
      closed = true;
      for (const f of waits.values()) f({ fail: 'closed' });
      waits.clear();
      unlisten?.();
      live?.close();
      frame?.remove();
      frame = null;
    },
  };
}
