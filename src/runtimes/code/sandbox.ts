/* code@1: the browser runner of JavaScript, TypeScript and SQL (an adapter of the port in types.ts, docs/INTERACTIVE_CODE.md §6).
   Where code runs: <iframe sandbox="allow-scripts"> (opaque origin "null": no app storage, cookies or same-origin requests)
   holding only OUR runner script (allowed by its hash), which starts one blob: Worker per run or test and stops it after timeMs.
   The frame's policy blocks every request (connect-src 'none'); the Worker inherits it. The learner's code, the pack's tests and
   setup run only inside that Worker. TypeScript is turned into JavaScript on the page (sucrase: types removed, lines kept).
   SQL runs on SQLite (sql.js): the page reads its two files once (engine/vendor/sqljs) and hands their bytes to the frame, which
   compiles the module once and gives it to every Worker; each run and each test starts from a fresh database with sql.setup.
   JavaScript files share one scope, joined in the order of the item's files with the entry last (no import or export). */
import { transform } from 'sucrase';
import type { RuntimeHost } from '../types.ts';
import type { CodeError, CodeJob, CodeRunner, CodeRunResult } from './types.ts';

type Obj = Readonly<Record<string, unknown>>;
const isObj = (v: unknown): v is Obj => v != null && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);
export const SQLJS = 'vendor/sqljs/1.13.0/';
/** what one stream of output may hold (characters) */
const OUT_MAX = 20000;

/* ---------- the code that runs inside the Worker ---------- */
/** the JavaScript harness: console, input(), assert, assertEqual; the learner's files and the test follow it, in an async function */
const JS_HARNESS = String.raw`"use strict";
const __out = [], __err = [], __LIM = ${OUT_MAX}; let __n = 0;
const __fmt = v => { if (typeof v === 'string') return v; try { const s = JSON.stringify(v); return s === undefined ? String(v) : s; } catch (e) { return String(v); } };
const __w = (a, arr) => { const s = a.map(__fmt).join(' ') + '\n'; if (__n < __LIM) { arr.push(s); __n += s.length; } };
console.log = console.info = console.debug = (...a) => __w(a, __out); console.warn = console.error = (...a) => __w(a, __err);
const __in = String(self.__STDIN || '').split('\n'); let __i = 0;
self.input = p => { if (p != null) { const s = String(p); if (__n < __LIM) { __out.push(s); __n += s.length; } } return __i < __in.length ? __in[__i++] : null; };
self.readLine = () => (__i < __in.length ? __in[__i++] : null);
class AssertionError extends Error { constructor(m) { super(m); this.name = 'AssertionError'; } }
self.AssertionError = AssertionError;
const __eq = (a, b) => { if (Object.is(a, b)) return true; if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b)); if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false; if (Array.isArray(a) !== Array.isArray(b)) return false; if (a instanceof Map && b instanceof Map) return a.size === b.size && [...a].every(([k, v]) => b.has(k) && __eq(v, b.get(k))); if (a instanceof Set && b instanceof Set) return a.size === b.size && [...a].every(v => b.has(v)); const ka = Object.keys(a), kb = Object.keys(b); return ka.length === kb.length && ka.every(k => Object.prototype.hasOwnProperty.call(b, k) && __eq(a[k], b[k])); };
self.assert = (c, m) => { if (!c) throw new AssertionError(m || 'assertion failed'); };
self.assertEqual = (a, b, m) => { if (!__eq(a, b)) throw new AssertionError(m || ('expected ' + __fmt(b) + ', got ' + __fmt(a))); };
const __errOf = e => { const st = e && e.stack ? String(e.stack) : ''; const m = st.match(/:(\d+):(\d+)\)?\s*(?:\n|$)/); return { type: (e && e.name) || 'Error', message: String(e && e.message !== undefined ? e.message : e).slice(0, 2000), at: m ? +m[1] : 0 }; };
const __done = e => postMessage({ stdout: __out.join(''), stderr: __err.join(''), error: e });
`;
/** the SQL harness (after sql.js): runs the setup and the learner's SQL in a fresh database, then the test */
const SQL_HARNESS = String.raw`
const __cell = v => (v instanceof Uint8Array ? '[' + v.length + ' bytes]' : v);
self.onmessage = async e => {
  const d = e.data;
  try {
    const SQL = await initSqlJs({ instantiateWasm: (imports, ok) => { WebAssembly.instantiate(d.module, imports).then(i => ok(i)); return {}; } });
    const db = new SQL.Database();
    try { if (d.setup) db.exec(d.setup); } catch (x) { postMessage({ error: { type: 'SetupError', message: String(x && x.message || x) } }); return; }
    let tables = [];
    try { tables = db.exec(d.sql).map(t => ({ columns: t.columns, rows: t.values.slice(0, 500).map(r => r.map(__cell)) })); }
    catch (x) { postMessage({ tables: [], error: { type: 'SQLError', message: String(x && x.message || x).slice(0, 2000) } }); return; }
    let check = null;
    if (d.query) { try { const r = db.exec(d.query); const v = r[0] && r[0].values[0] ? r[0].values[0][0] : null; check = { value: v }; } catch (x) { check = { error: String(x && x.message || x).slice(0, 2000) }; } }
    postMessage({ tables, check });
  } catch (x) { postMessage({ fail: 'build', message: String(x && x.message || x) }); }
};
`;

/* ---------- the runner script of the sandboxed frame (its source is this function's text: self-contained) ---------- */
function frameMain(N: string, JSH: string, SQLH: string, OUT: number): void {
  'use strict';
  type M = Record<string, unknown>;
  let port: MessagePort | null = null,
    sqlJs = '',
    sqlModule: WebAssembly.Module | null = null;
  const tx = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
  const cap = (v: unknown): string => tx(v).slice(0, OUT);
  /** one Worker for one source; resolves with its first message, or {timeout} after ms, or {crash} on an error it did not catch */
  function once(src: string, init: unknown, ms: number): Promise<M> {
    return new Promise(res => {
      let w: Worker | null = null,
        done = false;
      const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
      const end = (r: M): void => {
        if (done) return;
        done = true;
        clearTimeout(t);
        w?.terminate();
        URL.revokeObjectURL(url);
        res(r);
      };
      const t = setTimeout(() => {
        end({ timeout: true });
      }, ms);
      try {
        w = new Worker(url);
      } catch (e) {
        end({ fail: 'worker', message: String(e) });
        return;
      }
      w.onmessage = e => {
        end(e.data && typeof e.data === 'object' ? (e.data as M) : {});
      };
      w.onerror = e => {
        e.preventDefault();
        end({ crash: { type: /^(\w*Error)\b/.exec(e.message)?.[1] ?? 'Error', message: cap(e.message), at: e.lineno } });
      };
      if (init !== undefined) w.postMessage(init);
    });
  }
  async function job(j: M): Promise<M> {
    const ms = Math.max(200, Math.min(Number(j.timeMs) || 5000, 10000));
    if (j.language === 'sql') {
      if (!sqlModule) return { fail: 'build' };
      const run = (query: unknown) =>
        once(sqlJs + '\n' + SQLH, { module: sqlModule, setup: tx(j.sqlSetup), sql: tx(j.sql), query: query || null }, ms);
      if (j.mode === 'run') return await run(null);
      const out: M[] = [];
      for (const t of (j.tests as M[] | undefined) || []) out.push(await run(t.query));
      return { tests: out };
    }
    // JavaScript: the harness, the setup, the files, then the test, in one async function
    const build = (stdin: string, test: string): { src: string; at: readonly [number, number] } => {
      const pre = 'self.__STDIN = ' + JSON.stringify(stdin) + ';\n' + JSH + '(async () => {\n';
      const a0 = pre.split('\n').length - 1; // the line before the first of the program
      const body = tx(j.program);
      const src = pre + body + '\n;{\n' + test + '\n}\n})().then(() => __done(null), e => __done(__errOf(e)));\n';
      return { src, at: [a0, a0 + body.split('\n').length + 1] as const }; // and the line before the first of the test
    };
    const fix = (r: M, at: readonly [number, number]): M => {
      const e = (r.error || r.crash) as M | undefined;
      if (e && typeof e === 'object') {
        const n = Number(e.at) || 0;
        const where = n > at[1] ? { inTest: true } : n > at[0] ? { line: n - at[0] } : {};
        return { ...r, error: { type: cap(e.type), message: cap(e.message), ...where }, crash: undefined };
      }
      return r;
    };
    if (j.mode === 'run') {
      const b = build(tx(j.stdin), '');
      return fix(await once(b.src, undefined, ms), b.at);
    }
    const out: M[] = [];
    for (const t of (j.tests as M[] | undefined) || []) {
      const b = build(tx(t.stdin), tx(t.code));
      out.push(fix(await once(b.src, undefined, ms), b.at));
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
    if (d.k === 'job') {
      const id = d.id;
      job(d.job as M).then(
        r => port?.postMessage({ k: 'done', id, r }),
        (x: unknown) => port?.postMessage({ k: 'done', id, r: { fail: 'build', message: String(x) } }),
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
    `(${frameMain.toString()})(${JSON.stringify(nonce)}, ${JSON.stringify(JS_HARNESS)}, ${JSON.stringify(SQL_HARNESS)}, ${String(OUT_MAX)});`.replace(
      /<\/(script)/gi,
      '<\\/$1',
    );
  const csp = CSP(await b64sha(js)).replace(/"/g, '&quot;');
  // '<' + 'script': the app's one-file bundle inlines this code in a <script> whose text also holds '<!--' (loop-guard.ts); a literal
  // '<script' after it would put the HTML parser in its 'double escaped' state (tools/build.py esc)
  const tag = String.fromCharCode(60) + 'script>';
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}">${tag}${js}</script></head><body></body></html>`;
}

/** TypeScript → JavaScript with the same lines (types removed); a syntax error → the error with its line */
export function toJs(language: string, src: string, file: string): { js: string } | { error: CodeError } {
  if (language !== 'typescript' || !/\.ts$/.test(file)) return { js: src };
  try {
    return { js: transform(src, { transforms: ['typescript'], disableESTransforms: true, keepUnusedImports: true }).code };
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    const at = /\((\d+):(\d+)\)/.exec(m);
    return { error: { type: 'SyntaxError', message: m.replace(/\s*\(\d+:\d+\)\s*$/, ''), file, ...(at ? { line: Number(at[1]) } : {}) } };
  }
}

/** the program of a JavaScript or TypeScript job: the files in order, the entry last, and where each file starts (its first line - 1) */
export function joinProgram(
  job: Pick<CodeJob, 'language' | 'files' | 'entry'>,
): { program: string; starts: readonly (readonly [string, number])[] } | { error: CodeError } {
  const names = Object.keys(job.files).filter(n => /\.(js|ts)$/.test(n) && n !== job.entry);
  names.push(job.entry);
  let program = '',
    line = 0;
  const starts: [string, number][] = [];
  for (const n of names) {
    const r = toJs(job.language, job.files[n] ?? '', n);
    if ('error' in r) return r;
    starts.push([n, line]);
    program += r.js + '\n';
    line += r.js.split('\n').length;
  }
  return { program, starts };
}

/** a line of the joined program → the file and its line */
export function whereIs(starts: readonly (readonly [string, number])[], line: number): { file?: string; line?: number } {
  let hit: readonly [string, number] | undefined;
  for (const s of starts) if (line > s[1]) hit = s;
  return hit ? { file: hit[0], line: line - hit[1] } : {};
}

/** compares what a program printed with what a test expects */
export function outputMatches(got: string, want: string, match: string | undefined): boolean {
  const norm = (s: string): string[] =>
    s
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map(l => l.replace(/\s+$/, ''));
  switch (match) {
    case 'exact':
      return got === want;
    case 'lines': {
      const a = norm(got).filter(l => l !== ''),
        b = norm(want).filter(l => l !== '');
      return a.length === b.length && a.every((l, i) => l.trim() === b[i]?.trim());
    }
    case 'contains':
      return got.includes(want);
    case 'regex':
      try {
        return new RegExp(want, 'm').test(got);
      } catch {
        return false;
      }
    default:
      return norm(got).join('\n').trim() === norm(want).join('\n').trim();
  }
}

/** compares the last result set of the learner's SQL with a test's rows (and columns, when it names them) */
export function rowsMatch(
  got: { readonly columns: readonly string[]; readonly rows: readonly (readonly unknown[])[] } | undefined,
  rows: readonly (readonly unknown[])[],
  columns: readonly string[] | undefined,
  ordered: boolean,
): boolean {
  if (!got) return rows.length === 0;
  if (
    columns &&
    (columns.length !== got.columns.length || columns.some((c, i) => c.toLowerCase() !== String(got.columns[i]).toLowerCase()))
  )
    return false;
  if (got.rows.length !== rows.length) return false;
  const same = (a: unknown, b: unknown): boolean =>
    typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b)) : a === b;
  const rowEq = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && a.every((v, i) => same(v, b[i]));
  if (ordered) return got.rows.every((r, i) => rowEq(r, rows[i] ?? []));
  const key = (r: readonly unknown[]): string => JSON.stringify(r.map(v => (typeof v === 'number' ? Number(v.toPrecision(12)) : v)));
  const a = got.rows.map(key).sort(),
    b = rows.map(key).sort();
  return a.every((k, i) => k === b[i]);
}

/** the truth of a check query's single value (1, true, a non-zero number, 't' / 'true' / 'yes') */
const truthy = (v: unknown): boolean =>
  typeof v === 'number' ? v !== 0 : typeof v === 'string' ? /^(1|t|true|yes)$/i.test(v.trim()) : v === true;

/** the browser runner for one host (mounted in box: a hidden frame) */
export function createSandboxRunner(host: Pick<RuntimeHost, 'asset' | 'warn'>, box: HTMLElement): CodeRunner {
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts'); // exactly this token: never allow-same-origin
  frame.setAttribute('allow', ALLOW);
  frame.setAttribute('referrerpolicy', 'no-referrer');
  frame.setAttribute('aria-hidden', 'true');
  frame.setAttribute('title', 'code');
  frame.className = 'act-coderunner';
  frame.style.cssText = 'position:absolute;width:1px;height:1px;border:0;opacity:0;pointer-events:none';
  let port: MessagePort | null = null,
    closed = false,
    seq = 0,
    sqlReady: Promise<boolean> | null = null;
  const waits = new Map<string, (r: Obj) => void>();
  const ready = new Promise<MessagePort | null>(res => {
    const hello = (e: MessageEvent): void => {
      const d = e.data as Obj | null;
      if (e.source !== frame.contentWindow || !isObj(d) || d.t !== 'hello' || d.nonce !== nonce) return;
      removeEventListener('message', hello);
      const ch = new MessageChannel();
      ch.port1.onmessage = (m: MessageEvent) => {
        const x = m.data as Obj | null;
        if (!isObj(x)) return;
        if (x.k === 'ready') res(ch.port1);
        else if (x.k === 'done' && typeof x.id === 'string') {
          waits.get(x.id)?.(isObj(x.r) ? x.r : {});
          waits.delete(x.id);
        } else if (x.k === 'sql:ok' || x.k === 'sql:fail') waits.get('sql')?.({ ok: x.k === 'sql:ok' });
      };
      frame.contentWindow?.postMessage({ t: 'port', nonce }, '*', [ch.port2]);
    };
    addEventListener('message', hello);
    void frameDoc(nonce).then(doc => {
      if (closed) {
        res(null);
        return;
      }
      frame.srcdoc = doc;
      box.append(frame);
    });
    setTimeout(() => {
      res(null);
    }, 15000);
  });
  const ask = async (msg: Obj, key: string): Promise<Obj> => {
    port = port ?? (await ready);
    if (!port || closed) return { fail: closed ? 'closed' : 'timeout' };
    const p = new Promise<Obj>(res => waits.set(key, res));
    port.postMessage(msg);
    return p;
  };
  const sql = (): Promise<boolean> =>
    (sqlReady =
      sqlReady ??
      (async () => {
        try {
          const [js, wasm] = await Promise.all([
            fetch(host.asset(SQLJS + 'sql-wasm.js')).then(r => (r.ok ? r.text() : Promise.reject(new Error(String(r.status))))),
            fetch(host.asset(SQLJS + 'sql-wasm.wasm')).then(r => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status))))),
          ]);
          const r = await ask({ k: 'sql', js, wasm }, 'sql');
          return r.ok === true;
        } catch (e) {
          host.warn('[noema] code@1 sql.js', e);
          sqlReady = null; // try again next time (offline now)
          return false;
        }
      })());

  async function run(job: CodeJob): Promise<CodeRunResult> {
    const id = 'c' + String(++seq);
    if (job.language === 'sql') {
      if (!(await sql())) return { stdout: '', stderr: '', fail: 'offline' };
      const sqlText = job.files[job.entry] ?? '';
      const r = await ask(
        {
          k: 'job',
          id,
          job: {
            mode: job.mode,
            language: 'sql',
            timeMs: job.timeMs,
            sqlSetup: job.sqlSetup,
            sql: sqlText,
            tests: job.tests.map(t => ({ query: t.query ?? null })),
          },
        },
        id,
      );
      if (typeof r.fail === 'string') return { stdout: '', stderr: '', fail: r.fail };
      const one = (x: Obj): { tables: NonNullable<CodeRunResult['tables']>; error?: CodeError; timeout?: boolean } => ({
        tables: Array.isArray(x.tables) ? (x.tables as NonNullable<CodeRunResult['tables']>) : [],
        ...(isObj(x.error) ? { error: { type: String(x.error.type), message: String(x.error.message), file: job.entry } } : {}),
        ...(x.timeout === true ? { timeout: true } : {}),
      });
      if (job.mode === 'run') return { stdout: '', stderr: '', ...one(r) };
      const list = Array.isArray(r.tests) ? (r.tests as Obj[]) : [];
      return {
        stdout: '',
        stderr: '',
        tests: job.tests.map((t, i) => {
          const x = list[i] ?? {},
            o = one(x);
          if (o.timeout) return { ok: false, error: { type: 'Timeout', message: '' } };
          if (o.error) return { ok: false, error: o.error };
          if (t.query != null) {
            const c = isObj(x.check) ? x.check : {};
            if (typeof c.error === 'string') return { ok: false, error: { type: 'CheckError', message: c.error } };
            return { ok: truthy(c.value) };
          }
          const last = o.tables.at(-1);
          const ok = rowsMatch(last, t.rows ?? [], t.columns, t.ordered === true);
          return ok ? { ok } : { ok, got: last ? JSON.stringify(last.rows.slice(0, 5)) : '' };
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
          timeMs: job.timeMs,
          program: (job.setup && 'js' in setup ? setup.js + '\n' : '') + joined.program,
          stdin: job.stdin,
          tests,
        },
      },
      id,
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
        ...(line > 0 ? whereIs(joined.starts, line) : {}),
      };
    };
    if (job.mode === 'run') {
      const e = errOf(r);
      return {
        stdout: str(r.stdout),
        stderr: str(r.stderr),
        ...(e ? { error: e } : {}),
        ...(r.timeout === true ? { timeout: true } : {}),
      };
    }
    const list = Array.isArray(r.tests) ? (r.tests as Obj[]) : [];
    return {
      stdout: '',
      stderr: '',
      tests: job.tests.map((t, i) => {
        const x = list[i] ?? {};
        if (x.timeout === true) return { ok: false, error: { type: 'Timeout', message: '' } };
        const e = errOf(x);
        if (e) return { ok: false, error: e };
        if (t.output != null) {
          const got = str(x.stdout);
          const ok = outputMatches(got, t.output, t.match);
          return ok ? { ok } : { ok, got: got.slice(0, 2000) };
        }
        return { ok: true };
      }),
    };
  }

  return {
    run,
    close() {
      closed = true;
      for (const f of waits.values()) f({ fail: 'closed' });
      waits.clear();
      port?.close();
      frame.remove();
    },
  };
}
