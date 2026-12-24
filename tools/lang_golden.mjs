/* noema-academy — the golden test of the language runtime (src/features/languages/domain, built as build/langcore-node.cjs).

   It began as the parity harness of phase P1 (engine/langcore.js → TypeScript): it ran the OLD runtime and the NEW one side by
   side on every course under library/languages (and the mini course of the tests), with the same learner history and the same
   seeded random sources, and compared what every API function returned — 211 functions, 332,658 calls, all the same. Before
   the old file was deleted, its outputs on a compact, representative sample of those calls (the --quick sample: a few words
   and sentences of each course, every function) were recorded as golden fixtures: tests/fixtures/lang-golden/<section>.json.gz.

     · per section (the calls without a course, then each course) and per function: the number of calls and a SHA-256 over every
       call's label and result (results normalized: Sets, Maps and the properties of a Set kept; object keys in any order);
     · a few calls of each function in full (the first four and every power of two), so a difference shows what changed;
     · the hash of every input file a section read (the course's JSON, tests/fixtures/lang-vectors.json, the catalogues of
       phenomena). The inputs themselves are FROZEN: tests/fixtures/lang-golden/inputs.json.gz holds the text of every file the
       recording read, and the test reads the courses from there, never from library/languages — content edits (the
       language builder's uploads, refills) never touch the guard. A section whose frozen inputs do not hash as recorded FAILS
       (exit 1); nothing is skipped.

   The test runs the TypeScript runtime twice (two instances of build/langcore-node.cjs: one builds the inputs as the old one
   did, the other answers) and compares the answers with the fixtures; it also checks that every function of NoemaLang is
   called and that the exercise types equal the validator's IMPLEMENTED_TYPES (validate-rules.ts).

   Usage: npm run build && node tools/lang_golden.mjs [--verbose]       compare with the fixtures (CI)
          node tools/lang_golden.mjs --record --because "<why>"
                       record the fixtures again. Since engine/langcore.js is gone this records the TypeScript runtime's OWN
                       answers, so it would turn the guard into a snapshot of whatever the code does now and hide a regression.
                       Guarded: it refuses without --because (the reason is kept in each fixture's history, with the date and
                       the functions whose answers changed, printed first), and a fixture recorded from the TypeScript runtime
                       says so at every run. Only for a deliberate change of the runtime's behaviour, reviewed call by call.
          node tools/lang_golden.mjs --record --because "<why>" --from-tree
                       the same, the inputs read again from the tree (library/languages, tests/fixtures) and frozen anew
          node tools/lang_golden.mjs --full      every word and sentence of each course of the tree (no fixtures: a smoke run)
   While engine/langcore.js was in the tree, the harness also compared every call with it (and --record recorded only when
   all agreed). Exit code 0 = every call agrees; 1 = a difference (the first ones are printed, with the call). */
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const FULL = process.argv.includes('--full'), QUICK = !FULL, VERBOSE = process.argv.includes('--verbose'), RECORD = process.argv.includes('--record');
const argOf = name => { const i = process.argv.indexOf(name); return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1].trim() : null; };
const BECAUSE = argOf('--because'), FROM_TREE = FULL || process.argv.includes('--from-tree');
if (RECORD && FULL) { console.error('✗ the fixtures hold the compact sample: --record goes without --full'); process.exit(2); }
if (RECORD && !BECAUSE) { console.error('✗ --record writes the TypeScript runtime\'s own answers as the reference: say why with --because "<the deliberate change>" (kept in the fixtures)'); process.exit(2); }
if (FROM_TREE && !RECORD && !FULL) { console.error('✗ --from-tree goes with --record (it freezes the inputs anew); the test reads the frozen inputs'); process.exit(2); }
const NEW_FILE = path.join(ROOT, 'build', 'langcore-node.cjs');
if (!fs.existsSync(NEW_FILE)) { console.error('✗ build/langcore-node.cjs is missing: run `npm run build` first'); process.exit(2); }
/** A fresh instance of the TypeScript runtime (its module state — clock, explanation locale, speech caps — of its own). */
const freshNew = () => { delete require.cache[require.resolve(NEW_FILE)]; return require(NEW_FILE); };
const OLD_FILE = path.join(ROOT, 'engine', 'langcore.js');
const PARITY = fs.existsSync(OLD_FILE);   // the old runtime (deleted in phase P1's last step): compared with while it is there
const OLD = PARITY ? require(OLD_FILE) : freshNew();   // without it, a second instance builds the inputs as it did
const NEW = freshNew();
const GOLDEN = path.join(ROOT, 'tests', 'fixtures', 'lang-golden');
/* ---------- the inputs: frozen (tests/fixtures/lang-golden/inputs.json.gz), or the tree's with --from-tree / --full ---------- */
const FROZEN_FILE = path.join(GOLDEN, 'inputs.json.gz');
const FROZEN = FROM_TREE ? null : fs.existsSync(FROZEN_FILE) ? JSON.parse(gunzipSync(fs.readFileSync(FROZEN_FILE)).toString('utf8')).files : null;
if (!FROM_TREE && !FROZEN) { console.error(`✗ ${path.relative(ROOT, FROZEN_FILE)} is missing: the golden inputs are frozen there (record with --record --because … --from-tree)`); process.exit(1); }
const relOf = abs => path.relative(ROOT, abs).split(path.sep).join('/');
/** An input file's text (null: none) — the frozen copy's, or the tree's. */
const textOf = abs => FROZEN ? (FROZEN[relOf(abs)] ?? null) : fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null;
/** The .json files of an input folder, sorted. */
const jsonFiles = abs => {
  if (!FROZEN) return fs.existsSync(abs) ? fs.readdirSync(abs).filter(f => f.endsWith('.json')).sort() : [];
  const pre = relOf(abs) + '/';
  return Object.keys(FROZEN).filter(k => k.startsWith(pre) && !k.slice(pre.length).includes('/') && k.endsWith('.json')).map(k => k.slice(pre.length)).sort();
};

/** Functions whose results depend on sections not ported yet → the section. A porter removes the entry with the section. */
const PENDING = {
  exercises: 'generators of P4–P9 (GEN): only the calls whose generators include one; the core types must agree',
  lessonCheck: 'generators of P4–P9 (GEN), through exercises: only the lessons with such a function',
};
/** The generator types the core builds itself (lang-exercises.ts); any other type comes from a later section (GEN). */
const CORE_TYPES = new Set(['inflect', 'principal_parts', 'gender_article', 'measure_word', 'sentence_meaning', 'build_sentence', 'word_order', 'transform', 'quiz']);
const GEN_PORTED = [   // the GEN types ported so far by the sections' porters: add them here as they land
  'paradigm', 'analyze', 'morph_build', 'root_pattern', 'agree', 'contrast', 'parse', 'gloss', 'proofread', 'combine',   // P5
  'root_family', 'compound_split', 'sense_split', 'collocation', 'confusables', 'intensity_scale', 'register_pick', 'nuance_pick',   // P5v
  'connotation', 'idiom_meaning', 'example_cloze', 'sense_pick', 'etymology_link',
  'glyph_form', 'transliterate', 'vowelize', 'tone_mark', 'char_compose', 'trace', 'spell',   // P4 (lang-script)
  'listen_pick', 'listen_tone', 'dictation', 'listen_meaning', 'shadowing', 'speak',         // P9 (lang-speech)
  'parallel_translate', 'parallel_align', 'which_language', 'cognate_bridge', 'compare_rule',   // P6
  'translate', 'rewrite', 'expand', 'number_words', 'clock', 'date', 'register', 'dialogue_turn',   // P7
];
/** Does exercises(C, …, code, fid, {auto}) use a generator of a section not ported yet? */
function genPending(C, code, fid, auto) {
  const g = C.lang[code].grammar[fid]; if (!g) return false;
  const gens0 = g.generators && g.generators.length ? g.generators : [{ type: 'sentence_meaning' }, { type: 'build_sentence' }, { type: 'transform' }];
  const types = gens0.concat(auto ? OLD.autoGenerators(C, code, fid, gens0) : []).map(x => x.type);
  return types.some(t => !CORE_TYPES.has(t) && !GEN_PORTED.includes(t));
}

/* ---------- the old API by section (the Object.assign(API, {…}) lines of engine/langcore.js) ---------- */
function oldSections() {
  if (!PARITY) return {};
  const src = fs.readFileSync(path.join(ROOT, 'engine', 'langcore.js'), 'utf8'), out = {};
  const names = s => s.split(',').map(x => x.trim().split(':')[0].trim()).filter(x => /^[A-Za-z_$][\w$]*$/.test(x));
  const core = /const API = \{([\s\S]*?)\};/.exec(src);
  out.core = names(core[1]).concat(['wordParams', 'GEN']);
  for (const m of src.matchAll(/Object\.assign\(API, \{([^}]*)\}\);\s*(?:\/\/\s*(P\d\w*)[^\n]*)?/g)) {
    const sec = m[2] || (/parallelLanes/.test(m[1]) ? 'P4' : /DEEP_TYPES/.test(m[1]) ? 'P5v' : /typedAnswer/.test(m[1]) ? 'P7' : '?');
    out[sec] = (out[sec] || []).concat(names(m[1]));
  }
  out.P8 = (out.P8 || []).concat(Object.keys(OLD).filter(k => !Object.values(out).flat().includes(k)));   // Object.assign(API, LANG_P8)
  return out;
}

/* ---------- deep comparison ---------- */
function norm(x, seen = new Map()) {
  if (x === null || typeof x !== 'object') return typeof x === 'function' ? '[function]' : x;
  if (seen.has(x)) return '[cycle]';
  seen.set(x, true);
  let r;
  if (x instanceof Set) { r = { $set: [...x].map(v => norm(v, seen)) }; for (const k of Object.keys(x)) r['$.' + k] = norm(x[k], seen); }
  else if (x instanceof Map) r = { $map: [...x].map(([k, v]) => [norm(k, seen), norm(v, seen)]) };
  else if (Array.isArray(x)) r = x.map(v => norm(v, seen));
  else { r = {}; for (const k of Object.keys(x)) if (!k.startsWith('_')) r[k] = norm(x[k], seen); }   // _caches (X._script, X._lemmaIdx …) are not results
  seen.delete(x);
  return r;
}
/** → null when equal, else the path of the first difference */
function diff(a, b, at = '') {
  if (a === b) return null;
  if (typeof a === 'number' && typeof b === 'number' && Number.isNaN(a) && Number.isNaN(b)) return null;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return `${at || '.'}: ${show(a)} ≠ ${show(b)}`;
  if (Array.isArray(a) !== Array.isArray(b)) return `${at}: array ≠ object`;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return `${at}: length ${a.length} ≠ ${b.length}`;
    for (let i = 0; i < a.length; i++) { const d = diff(a[i], b[i], `${at}[${i}]`); if (d) return d; }
    return null;
  }
  const ka = Object.keys(a).filter(k => a[k] !== undefined).sort(), kb = Object.keys(b).filter(k => b[k] !== undefined).sort();
  if (ka.join('\0') !== kb.join('\0')) return `${at}: keys {${ka.filter(k => !kb.includes(k)).join(',')}} vs {${kb.filter(k => !ka.includes(k)).join(',')}}`;
  for (const k of ka) { const d = diff(a[k], b[k], `${at}.${k}`); if (d) return d; }
  return null;
}
const show = v => { const s = JSON.stringify(v); return s === undefined ? String(v) : s.length > 160 ? s.slice(0, 160) + '…' : s; };

/* ---------- the run ---------- */
const stats = {};   // fn → {calls, same, diff, pending}
const failures = [];
const intendedSeen = new Set();   // the documented, deliberate changes of the port that a call showed
const stat = fn => (stats[fn] = stats[fn] || { calls: 0, same: 0, diff: 0, pending: 0 });
/** The deliberate changes of the port (P8 is built on the validator of a course folder, validate*.ts): a call marked with one
    is reported, never failing; every other difference fails. */
const INTENDED = {
  cycle: `D13: the validator's orderConflicts also finds a circle through three or more paths when no two paths disagree`,
  forms: `a word's forms are checked by the validator's checkForms / checkWordShape (cell tags against UniMorph + extraTags, plene spellings, its wording of the contrasts and Chinese fields)`,
};
const outcome = f => { try { return { v: f() }; } catch (e) { return { err: String(e && e.message || e) }; } };
/** Calls fn on both runtimes with the arguments argsOf(runtime) gives, and compares the results. pending: this call depends on
    a section not ported yet (default: the function is in PENDING). */
function check(fn, label, argsOf, { post = x => x, pending = !!PENDING[fn], intended = null } = {}) {
  const s = stat(fn); s.calls++;
  const a = outcome(() => post(OLD[fn](...argsOf(OLD, 'old')), OLD)), b = outcome(() => post(NEW[fn](...argsOf(NEW, 'new')), NEW));
  const nb = b.err ? null : norm(b.v);
  golden(fn, label, b.err ? 'throws ' + JSON.stringify(b.err) : stable(nb));
  const d = a.err || b.err ? (a.err === b.err ? null : `throws: ${show(a.err)} ≠ ${show(b.err)}`) : diff(norm(a.v), nb);
  if (!d) { s.same++; return; }
  if (pending) { s.pending++; return; }
  if (intended) { s.intended = (s.intended || 0) + 1; intendedSeen.add(intended); return; }
  s.diff++;
  if (failures.length < 25) failures.push(`${fn}(${label}) ${d}`);
}

/* ---------- the golden fixtures ---------- */
/** One text per normalized value: object keys sorted and undefined members left out (as diff compares), NaN and ±Infinity kept. */
function stable(x) {
  if (x === undefined) return 'u';
  if (typeof x === 'number') return Number.isFinite(x) ? JSON.stringify(x) : String(x);
  if (x === null || typeof x !== 'object') return JSON.stringify(x);
  if (Array.isArray(x)) return '[' + x.map(stable).join(',') + ']';
  return '{' + Object.keys(x).filter(k => x[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + stable(x[k])).join(',') + '}';
}
const sha = t => createHash('sha256').update(t).digest('hex');
let SEC = '-';   // the section the calls belong to: '-' (no course) or the course's folder
const runs = new Map();   // section → fn → { n, h (running hash), s: [[i, label, value or #hash]] }
const inputs = new Map();   // section → { file: hash of its text }
const inputTexts = {};   // file → text (what --from-tree freezes)
/** An input file of the current section (its hash goes into the fixture: frozen inputs that do not hash as recorded fail). */
function input(file, text) { if (!inputs.has(SEC)) inputs.set(SEC, {}); const rel = relOf(file); inputs.get(SEC)[rel] = text === null ? 'missing' : sha(text).slice(0, 16); if (text !== null) inputTexts[rel] = text; return text; }   // a missing file: its hash differs from the recording (a problem), never a crash (P1-R2-08)
const SAMPLE_CHARS = 4000;   // a sampled result longer than this is kept as its hash
const sampled = i => i < 4 || (i & (i - 1)) === 0;
function golden(fn, label, text) {
  if (FULL) return;
  if (!runs.has(SEC)) runs.set(SEC, new Map());
  const m = runs.get(SEC);
  if (!m.has(fn)) m.set(fn, { n: 0, h: createHash('sha256'), s: [] });
  const r = m.get(fn);
  r.h.update(label + '\0' + text + '\n');
  if (sampled(r.n)) r.s.push([r.n, label, text.length > SAMPLE_CHARS ? '#' + sha(text) : text]);
  r.n++;
}
const sectionFile = sec => path.join(GOLDEN, (sec === '-' ? 'no-course' : path.basename(sec)) + '.json.gz');
const digests = new Map();   // the running hash of a function's calls, read once
const digestOf = r => { if (!digests.has(r)) digests.set(r, r.h.digest('hex')); return digests.get(r); };
/** → the problems of the run against the fixtures (every one fails the run), the functions whose answers changed, the notes,
    and the sections whose inputs changed. A section whose inputs differ is not compared — unless `evenIfInputsDiffer` (the
    report of --record: what the new recording accepts is still said, P1-R2-07). */
function compareGolden({ evenIfInputsDiffer = false } = {}) {
  const problems = [], notes = [], changedFns = [], inputsChanged = [];
  for (const [sec, m] of runs) {
    const f = sectionFile(sec), what = sec === '-' ? 'the calls without a course' : sec;
    if (!fs.existsSync(f)) { problems.push(`${path.relative(ROOT, f)} is missing: record it with node tools/lang_golden.mjs --record --because "<why>"`); continue; }
    const g = JSON.parse(gunzipSync(fs.readFileSync(f)).toString('utf8')), now = inputs.get(sec) || {};
    if (!/langcore\.js/.test(g.recorded || '')) notes.push(`${what}: its fixture was recorded from the TypeScript runtime itself (${(g.history || []).map(h => `${h.at}: ${h.because}`).join('; ') || 'no reason kept'}), not from engine/langcore.js`);
    const changed = [...new Set([...Object.keys(g.inputs), ...Object.keys(now)])].filter(k => g.inputs[k] !== now[k]);
    if (changed.length) {
      inputsChanged.push({ section: what, files: changed });
      problems.push(`${what}: ${changed.length} input file(s) differ from the recording (${changed.slice(0, 3).join(', ')}${changed.length > 3 ? ', …' : ''}) — the frozen inputs (tests/fixtures/lang-golden/inputs.json.gz) must hash as recorded; not compared`);
      if (!evenIfInputsDiffer) continue;
    }
    for (const fn of [...new Set([...Object.keys(g.calls), ...m.keys()])].sort()) {
      const want = g.calls[fn], got = m.get(fn), where = `${sec === '-' ? '' : path.basename(sec) + ' · '}${fn}`;
      if (!want) { problems.push(`${where}: called ${got.n} times, not in the fixtures`); changedFns.push(where); continue; }
      if (!got) { problems.push(`${where}: in the fixtures (${want.n} calls), not called`); changedFns.push(where); continue; }
      if (want.n === got.n && want.h === digestOf(got)) continue;
      changedFns.push(where);
      const first = want.s.find(([i, l, v]) => { const o = got.s.find(x => x[0] === i); return !o || o[1] !== l || o[2] !== v; });
      const o = first && got.s.find(x => x[0] === first[0]);
      problems.push(`${where}: ${got.n} calls (fixtures ${want.n}), results differ` + (first ? ` — call #${first[0]} ${first[1]}: ${show(first[2])} ≠ ${o ? (o[1] !== first[1] ? 'call ' + o[1] : show(o[2])) : 'none'}` : ' (in a call that is not sampled)'));
    }
  }
  return { problems, notes, changedFns, inputsChanged };
}
/** Records the fixtures (the reason and what changed kept in each one's history) and, from the tree, the frozen inputs. */
function recordGolden(changedFns, inputsChanged = []) {
  fs.mkdirSync(GOLDEN, { recursive: true });
  const previous = new Map();
  for (const f of fs.readdirSync(GOLDEN)) if (f.endsWith('.json.gz') && f !== path.basename(FROZEN_FILE)) {
    previous.set(f, JSON.parse(gunzipSync(fs.readFileSync(path.join(GOLDEN, f))).toString('utf8')));
    fs.rmSync(path.join(GOLDEN, f));
  }
  let bytes = 0;
  const at = new Date().toISOString().slice(0, 10);
  for (const [sec, m] of runs) {
    const calls = Object.fromEntries([...m.keys()].sort().map(fn => { const r = m.get(fn); return [fn, { n: r.n, h: digestOf(r), s: r.s }]; }));
    const was = previous.get(path.basename(sectionFile(sec))), mine = changedFns.filter(w => sec === '-' ? !w.includes(' · ') : w.startsWith(path.basename(sec) + ' · '));
    const what = sec === '-' ? 'the calls without a course' : sec, newInputs = inputsChanged.find(x => x.section === what);
    const history = [...(was?.history || []), { at, because: BECAUSE, changed: mine.slice(0, 200), inputs: FROM_TREE ? 'read again from the tree' : 'frozen', ...(newInputs ? { inputsChanged: newInputs.files.slice(0, 200) } : {}) }];
    const body = { format: 'noema.lang-golden/v1', section: sec, recorded: PARITY ? 'engine/langcore.js (every call equal to build/langcore-node.cjs)' : 'build/langcore-node.cjs (the TypeScript runtime itself: --record --because)', inputs: inputs.get(sec) || {}, history, calls };
    const gz = gzipSync(JSON.stringify(body, null, 1), { level: 9 });
    fs.writeFileSync(sectionFile(sec), gz); bytes += gz.length;
    console.log(`  recorded ${path.relative(ROOT, sectionFile(sec))}: ${Object.keys(calls).length} functions, ${Object.values(calls).reduce((n, c) => n + c.n, 0)} calls, ${(gz.length / 1024).toFixed(0)} KB`);
  }
  if (FROM_TREE) {
    const files = Object.fromEntries(Object.keys(inputTexts).sort().map(k => [k, inputTexts[k]]));
    const gz = gzipSync(JSON.stringify({ format: 'noema.lang-golden-inputs/v1', frozen: at, files }), { level: 9 });
    fs.writeFileSync(FROZEN_FILE, gz); bytes += gz.length;
    console.log(`  froze ${Object.keys(files).length} input files: ${path.relative(ROOT, FROZEN_FILE)}, ${(gz.length / 1024).toFixed(0)} KB`);
  }
  console.log(`  golden fixtures: ${(bytes / 1024).toFixed(0)} KB`);
}
/** A small seeded random source (the same sequence for both runtimes). */
const rngOf = seed => { let a = seed >>> 0 || 1; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const sample = (arr, n, seed = 7) => { if (!QUICK || arr.length <= n) return arr; const r = rngOf(seed), out = arr.slice(); for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; } return out.slice(0, n); };

/* the API surface */
const sections = oldSections();
const surface = [];
for (const k of Object.keys(NEW)) {
  if (!(k in OLD)) { surface.push(`NoemaLang.${k} is new (not in engine/langcore.js)`); continue; }
  if (typeof NEW[k] !== typeof OLD[k]) surface.push(`NoemaLang.${k}: ${typeof NEW[k]} ≠ ${typeof OLD[k]}`);
  else if (typeof NEW[k] !== 'function' && k !== 'GEN') { const d = diff(norm(OLD[k]), norm(NEW[k])); if (d) surface.push(`NoemaLang.${k} ${d}`); }
}
const todo = Object.fromEntries(Object.entries(sections).map(([sec, ns]) => [sec, [...new Set(ns)].filter(n => !(n in NEW))]));

/* the courses */
function folderIO(dir) {
  const read = rel => { const p = path.join(dir, rel), t = textOf(p); return t === null ? null : JSON.parse(input(p, t)); };
  const list = rel => jsonFiles(path.join(dir, rel));
  return { read, list };
}
const LIB = path.join(ROOT, 'library', 'languages');
const COURSES = FROZEN
  ? Object.keys(FROZEN).filter(k => k.endsWith('/course.json')).map(k => path.join(ROOT, path.dirname(k))).sort((a, b) => Number(a.includes('tests')) - Number(b.includes('tests')) || a.localeCompare(b))
  : [
    ...fs.readdirSync(LIB).filter(d => !d.startsWith('_') && fs.existsSync(path.join(LIB, d, 'course.json'))).map(d => path.join(LIB, d)),
    path.join(ROOT, 'tests', 'fixtures', 'lang-mini'),
  ];

/* functions without a course */
const V = JSON.parse(input(path.join(ROOT, 'tests', 'fixtures', 'lang-vectors.json'), textOf(path.join(ROOT, 'tests', 'fixtures', 'lang-vectors.json'))));
for (const c of V.canon) for (const fn of ['canon', 'cellParts']) check(fn, show(c[0]), () => [c[0]]);
for (const c of V.strip) { check('stripMarks', show(c), () => [c[0], c[1]]); check('hasMarks', show(c), () => [c[0], c[1]]); }
for (const c of V.pinyinValid) for (const fn of ['pinyinSyllableErrors', 'pinyinTone']) check(fn, c[0], () => [c[0]]);
for (const c of V.pinyinNumbers) { check('pinyinNumbersToMarks', c[0], () => [c[0]]); check('pinyinMarksToNumbers', c[1], () => [c[1]]); check('pinyinSplit', c[0], () => [c[0]]); }
for (const c of V.join) check('joinTokens', show(c), () => [c[0], c[1]]);
for (const s of ['', 'abc', 'Ärger', 'ẞ', '漢字', 'x']) { check('capFirst', s, () => [s]); check('nfc', s, () => [s]); check('isHan', s, () => [s || 'a']); }
for (const c of ['V;PRS;3;SG', 'N;NOM;SG;PSS1S', 'N;POSS;3;PL;FEM', 'N;POSS;2;SG;MASC', 'ADJ', '', 'V;PST;PTCP', 'N;GEN;DU;CSTR']) { check('cellLabel', c, () => [c]); check('cellHas', c, () => [c, ['SG']]); }
for (const v of [{ Number: 'PL' }, { Polarity: 'NEG', Tense: 'PST' }, { Address: 'informal (to a friend)' }, { Formality: 'Formal' }, { Weird: 'x' }, null])
  check('variantLabel', show(v), () => [v]);
for (const s of [3, 0, 99]) for (const g of [true, false, 'again', 'hard', 'good', 'easy', 0, 5, 'nope']) check('sm2', `${s},${g}`, () => [s ? { reps: s, ivl: s * 2, ease: 2.3, lapses: 1, streak: s, due: 10 } : null, g, 20]);
const NOTES = ['plain', '**bold** and *it* and \\* star', '- a\n- b\n  more\n→ ex\n\n1. one\n2) two', '→ alone', 'a *b c* d*e*', '**x', '*', 'line\r\nline2', null];
for (const t of NOTES) check('noteMarkdown', show(t), () => [t]);
for (const f of ['on', 'draft', 'preview', { status: 'on', coverage: { 1: { total: 3, done: 2, stale: 1 } } }, { status: 'on', coverage: { 1: { total: 3, done: 2, missing: 1 } } }, { status: 'on', coverage: { tier1: 0.5 } }, null])
  for (const o of [{}, { preview: true }, { drafts: true }]) check('facadeUsable', show([f, o]), () => [f, o]);
for (const o of [{}, { native: { code: 'el' }, facades: { el: 'on' } }, { native: { code: 'el-GR' }, facades: ['el', 'el-CY'], uiLocale: 'el-CY' }, { override: 'ru', facades: { ru: 'draft' }, drafts: true }, { uiLocale: 'en-US' }, { native: { code: 'de' }, facades: { de: { status: 'preview' } }, preview: true }])
  check('explanationLocale', show(o), () => [o]);
const KNOWS = [[], ['el'], [{ code: 'ru', level: 'native' }, { code: 'de', level: 'C1' }, { code: 'fr', level: 'B2' }], [{ name: 'Quenya', level: 'native', type: 'fusional', family: 'Elvish' }, { code: 'tr', level: 'c2' }], [{ code: 'zz', level: 'native', family: 'Semitic' }], [{ name: 'Mystery', level: 'C1' }]];
for (const k of KNOWS) { check('speaksOf', show(k), () => [k, { code: 'ru' }]); check('nativeOf', show(k), () => [null, null, k]); }
const CNOTES = [{ for: 'el', text: 'el note' }, { for: 'ru', text: 'ru' }, { for: 'family:Slavic', text: 'slav' }, { for: 'type:fusional', text: 'fus' }, { for: 'de', text: 'de', ai: true }, { for: 'Quenya', text: 'q' }, { for: 'branch:Semitic', text: 'sem' }, { for: 'zh', text: null }, null];
for (const nat of [null, { code: 'el', name: 'Greek' }, { name: 'Quenya', family: 'Elvish', type: 'fusional' }, { code: 'he', branch: 'Semitic (Northwest)' }])
  for (const o of [{}, { speaks: ['de', { name: 'Quenya', level: 'C2' }], learning: ['ar', 'zh'], page: 'ru', seeAlso: [{ lang: 'zh', fn: 'f' }, { lang: 'ja', fn: 'g' }] }]) {
    check('contrastFor', show([nat, o]), () => [CNOTES, nat, o]);
    check('contrastNotes', show([nat, o]), R => [R.contrastFor(CNOTES, nat, o)]);
    check('contrastNotes', show([nat, o]) + ' folded:false', R => [R.contrastFor(CNOTES, nat, o), { folded: false }]);
    check('nativeKnows', show(nat), R => [R.nativeOf(null, nat)]);
    check('nativeRule', show([nat, o]), R => [R.nativeOf(null, nat), o]);
  }
for (const s of [{ gloss: 'Hello (to a woman, formal)!' }, { gloss: "I can't go." }, { mk: { k: 'x' } }, null, { gloss: '' }]) check('meaningKeyOf', show(s), () => [s]);
for (const s of ['', 'abc', 'Ελληνικά']) check('hash36', s, () => [s]);
for (const s of ['The (men) [pl] go', "you'll see"]) check('glossKey', s, () => [s]);
for (const a of [[['de', 'zh'], undefined, undefined], [['de', 'zh'], ['zh'], ['de']], [['de', 'zh'], ['fr'], null], [['de'], ['fr'], ['de']], [null, null, null]])
  check('studyLangs', show(a), () => a);
check('facadeAddress', 'x', () => ['c:veg.carrot/gloss']); check('facadeAddress', 'bad', () => ['zz:veg/gloss']); check('facadeAddress', 'esc', () => ['x:de:Haus/profile/a~1b~0c']);
check('facadeTexts', 'map', () => [{ 'c:a/gloss': { t: 'A' }, 'zz:b': 'B', 'n:x/title': 'X', bad: 1 }]);
check('facadeTexts', 'built', () => [{ locale: 'el', status: 'on', texts: { 'c:a/gloss': 'A' } }]);
check('facadeTexts', 'format', () => [{ format: 'x', 'c:a/gloss': 'A' }]);

/* every course */
for (const dir of COURSES) {
  SEC = path.relative(ROOT, dir);
  const name = path.relative(ROOT, dir), io = folderIO(dir), t0 = Date.now();
  check('readCourse', name, () => [io.read, io.list]);
  const D = { old: OLD.readCourse(io.read, io.list), new: NEW.readCourse(io.read, io.list) };
  const langs = D.old.course.languages;
  check('course', name, (R, w) => [D[w]]);
  check('course', name + ' languages', (R, w) => [D[w], { languages: langs.slice(-2) }]);
  const C = { old: OLD.course(D.old), new: NEW.course(D.new) };
  const C0 = C.old;
  check('pathGroups', name, (R, w) => [C[w]]);
  check('pathGroups', name + ' some', (R, w) => [C[w], langs.slice(1)]);

  // a facade over the master: every text address of a few kinds, translated as "[el] …"
  const fac = { locale: 'el', status: 'on', texts: {} };
  for (const f of D.old.fields) for (const c of f.concepts.slice(0, 20)) if (typeof c.gloss === 'string') fac.texts[`c:${c.id}/gloss`] = '[el] ' + c.gloss;
  for (const n of D.old.nodes.slice(0, 20)) if (typeof n.title === 'string') fac.texts[`n:${n.id}/title`] = '[el] ' + n.title;
  for (const code of langs) {
    for (const s of D.old.langs[code].bank.slice(0, 30)) if (typeof s.gloss === 'string') fac.texts[`s:${s.id}/gloss`] = '[el] ' + s.gloss;
    for (const f of Object.values(D.old.langs[code].lexicon).slice(0, 4)) for (const x of (f.lexemes || []).slice(0, 5)) for (const [i, se] of (x.profile?.senses || []).entries()) if (typeof se.def === 'string') fac.texts[`x:${x.id}/profile/senses/${i}/def`] = '[el] ' + se.def;
    for (const [fid, g] of Object.entries(D.old.langs[code].grammar).slice(0, 5)) (g.quiz || []).forEach((q, i) => { (q.options || []).forEach((o, j) => { if (typeof o === 'string') fac.texts[`g:${code}:${fid}/quiz/${i}/options/${j}`] = '[el] ' + o; }); });
  }
  check('masterStamps', name, (R, w) => [D[w]]);
  check('applyFacade', name, (R, w) => [D[w], fac]);
  check('applyFacade', name + ' master', (R, w) => [D[w], { locale: 'en' }]);
  const profiles = {}; for (const X of Object.values(C0.lang)) for (const lx of Object.values(X.lex)) if (lx.profile) profiles[lx.id] = lx.profile;
  check('facadeProfiles', name, () => [profiles, fac]);
  check('addProfiles', name, (R, w) => [R.course(D[w]), profiles]);

  // world: D16 / D18
  for (const k of KNOWS) {
    check('learnerProfiles', name + show(k), (R, w) => [C[w], k]);
    check('familiarFrom', name + show(k), (R, w) => [C[w], [{ feature: (D.old.world?.features || [])[0]?.id || 'x', value: 'x' }], k]);
    check('notesFor', name + show(k), (R, w) => [C[w], CNOTES.filter(Boolean), k]);
    check('nativeOf', name + show(k), (R, w) => [C[w], null, k]);
    for (const code of langs) check('forLearner', `${name} ${code} ${show(k)}`, (R, w) => [C[w], code, k]);
  }
  for (const by of [{ family: 'Semitic' }, { typology: 'fusional' }, { family: 'none' }, null]) check('prototype', name + show(by), (R, w) => [C[w], by]);

  // the learner: the same history on both runtimes, every step compared
  const L = { old: OLD.newLearner(C.old, { knows: KNOWS[2], speaker: 'el' }), new: NEW.newLearner(C.new, { knows: KNOWS[2], speaker: 'el' }) };
  check('newLearner', name, (R, w) => [C[w], { batch: 5, depth: { [langs[0]]: 1 }, aiNotes: true }]);
  const r = rngOf(42);
  const lessons = C0.order.filter(n => C0.nodes[n].kind === 'lesson');
  for (let day = 1; day <= 40; day++) {
    for (const code of langs) {
      const ids = Object.keys(C0.lang[code].lex), n = Math.min(ids.length, 25);
      for (let i = 0; i < n; i++) {
        const id = ids[Math.floor(r() * ids.length)], tr = r() < 0.5 ? 'r' : 'p', g = ['again', 'hard', 'good', 'easy', true, false][Math.floor(r() * 6)];
        if (r() < 0.2) check('introduce', `${code} ${id}`, (R, w) => [C[w], L[w], code, id, day]);
        else check('review', `${code} ${id} ${tr} ${g} d${day}`, (R, w) => [C[w], L[w], code, id, tr, g, day]);
      }
      const nid = lessons[Math.floor(r() * Math.max(1, lessons.length))];
      if (nid && r() < 0.3) check('recordCheck', `${code} ${nid}`, (R, w) => [C[w], L[w], code, nid, 0.5 + ((day * 7) % 5) / 10, day]);
      if (nid && r() < 0.3) check('recordStep', `${code} ${nid}`, (R, w) => [C[w], L[w], code, nid, 'tr', day]);
      const fids = Object.keys(C0.functions), fid = fids[day % Math.max(1, fids.length)];
      if (fid) check('practiceFunction', `${code} ${fid}`, (R, w) => [C[w], L[w], code, fid, day % 7, 8, day]);
    }
  }
  check('recordCheck', 'not a lesson', (R, w) => [C[w], L[w], langs[0], C0.order.find(n => C0.nodes[n].kind !== 'lesson') || 'x', 1, 1]);
  check('review', 'unknown word', (R, w) => [C[w], L[w], langs[0], 'nope', 'r', true, 1]);
  check('review', 'bad track', (R, w) => [C[w], L[w], langs[0], Object.keys(C0.lang[langs[0]].lex)[0], 'x', true, 1]);
  check('toKV', name, (R, w) => [C[w], L[w]]);
  check('fromKV', name, (R, w) => [C[w], R.toKV(C[w], L[w])]);

  // per language
  for (const code of langs) {
    const X = C0.lang[code], ids = sample(Object.keys(X.lex), 60), K = { old: OLD.known(C.old, L.old, code), new: NEW.known(C.new, L.new, code) };
    for (const fn of ['nodeStates', 'known']) check(fn, `${name} ${code}`, (R, w) => [C[w], L[w], code]);
    for (const nid of C0.order) {
      check('nodeState', `${code} ${nid}`, (R, w) => [C[w], L[w], code, nid]);
      check('lessonFunctions', `${code} ${nid}`, (R, w) => [C[w], code, nid]);
      if (C0.nodes[nid].kind === 'lesson') check('lessonSteps', `${code} ${nid}`, (R, w) => [C[w], L[w], code, nid]);
    }
    for (const cid of sample(Object.keys(C0.concepts), 80)) check('conceptState', `${code} ${cid}`, (R, w) => [C[w], L[w], code, cid, K[w]]);
    for (const id of ids) {
      check('itemState', `${code} ${id}`, (R, w) => [C[w], L[w], code, id, R.nodeStates(C[w], L[w], code)]);
      check('principalParts', `${code} ${id}`, (R, w) => [C[w], code, C[w].lang[code].lex[id]]);
      check('wordParams', `${code} ${id}`, (R, w) => [C[w], id, code, L[w]]);
      check('wordParams', `${code} ${id} no learner`, (R, w) => [C[w], C[w].lang[code].lex[id], code]);
      check('wordCard', `${code} ${id}`, (R, w) => [C[w], L[w], code, id, { k: K[w] }]);
    }
    check('wordCard', `${code} unknown`, (R, w) => [C[w], L[w], code, 'nope']);
    for (const fid of Object.keys(C0.functions)) {
      check('functionState', `${code} ${fid}`, (R, w) => [C[w], L[w], code, fid]);
      check('fnTaught', `${code} ${fid}`, (R, w) => [C[w], L[w], code, fid]);
      check('feasibility', `${code} ${fid}`, (R, w) => [C[w], L[w], code, fid, { k: K[w] }]);
      check('feasibility', `${code} ${fid} min1`, (R, w) => [C[w], L[w], code, fid, { minSentences: 1 }]);
      check('autoGenerators', `${code} ${fid}`, (R, w) => [C[w], code, fid, []]);
      for (const opts of [{}, { auto: true }, { strictKnown: true, max: 4 }])
        check('exercises', `${code} ${fid} ${show(opts)}`, (R, w) => [C[w], L[w], code, fid, { ...opts, k: K[w], rng: rngOf(fid.length * 31 + 7) }], { pending: genPending(C0, code, fid, !!opts.auto) });
    }
    for (const opts of [{}, { maxUnknown: 'auto' }, { maxUnknown: 2, variants: false }, { functions: Object.keys(C0.functions).slice(0, 1), maxUnknown: 99 }, { frame: (X.sentences[0] || {}).frame }])
      check('selectSentences', `${code} ${show(opts)}`, (R, w) => [C[w], code, { ...opts, known: K[w].R }]);
    const texts = sample(X.sentences.map(s => s.text), 120).concat(['', '  ', 'xyz qq!', '«Hallo», sagte er.']);
    for (const ex of ids.slice(0, 20)) for (const e of (X.lex[ex].profile?.examples || [])) texts.push(e.text);
    for (const t of texts) {
      check('tokenize', `${code} ${show(t)}`, (R, w) => [C[w], code, t]);
      check('analyze', `${code} ${show(t)}`, (R, w) => [C[w], code, t, K[w].R]);
      check('lookup', `${code} ${show(t.split(/\s+/)[0] || '')}`, (R, w) => [C[w], code, t.split(/\s+/)[0] || '']);
    }
    for (const s of sample(X.sentences, 40)) {
      const toks = (s.tokens || []).filter(k => !k.p).map(k => k.t);
      check('checkBuilt', `${code} ${s.id}`, (R, w) => [C[w], code, { answers: [s.text, ...(s.alts || [])] }, toks]);
      check('checkBuilt', `${code} ${s.id} reversed`, (R, w) => [C[w], code, { answers: [s.text] }, toks.slice().reverse()]);
      check('clockOf', `${code} ${s.id}`, (R, w) => [C[w], code, { ...s, time: undefined }]);
      check('dateOf', `${code} ${s.id}`, (R, w) => [C[w], code, { ...s, date: undefined }]);
      check('meaningKeyOf', s.id, () => [s]);
    }
    check('wordItems', `${code}`, (R, w) => [C[w], L[w], code, ids.slice(0, 20), { rng: rngOf(3) }]);
    for (const nid of lessons.slice(0, QUICK ? 3 : lessons.length))
      check('lessonCheck', `${code} ${nid}`, (R, w) => [C[w], L[w], code, nid, { rng: rngOf(9), k: K[w] }], { pending: OLD.lessonFunctions(C0, code, nid).some(f => genPending(C0, code, f, false)) });
    check('scriptModule', code, (R, w) => [C[w], code]);
    for (const s of sample(X.sentences, 30)) {
      check('ownSegmentation', `${code} ${s.id}`, (R, w) => [C[w], code, s.text]);
      const chars = [...s.text];
      for (let i = 0; i < Math.min(chars.length, 6); i++) check('knownSplit', `${code} ${s.id} @${i}`, (R, w) => [C[w], code, chars, i, 1]);
    }
    for (const nid of C0.order) check('applies', `${code} ${nid}`, () => [C0.nodes[nid], code, X.typology]);

    // P5 — the grammar lane: units, the lane, practice blocks, the checks of its items
    for (const s of sample(X.sentences, 60)) check('sentenceUnits', `${code} ${s.id}`, (R, w) => [C[w], code, C[w].lang[code].sentenceById[s.id]]);
    check('grammarLane', code, (R, w) => [C[w], L[w], code]);
    check('grammarLane', code + ' min1', (R, w) => [C[w], L[w], code, { k: K[w], minSentences: 1 }]);
    const fidsAll = Object.keys(C0.functions);
    for (let i = 0; i < fidsAll.length; i += 4) check('practiceBlock', `${code} ${i}`, (R, w) => [C[w], L[w], code, fidsAll.slice(i, i + 4), { k: K[w], rng: rngOf(i + 5), max: 12 }]);
    check('practiceBlock', `${code} no auto`, (R, w) => [C[w], L[w], code, fidsAll.slice(0, 6), { k: K[w], rng: rngOf(2), auto: false }]);
    for (const fid of fidsAll) {
      const items = OLD.exercises(C0, L.old, code, fid, { k: K.old, rng: rngOf(fid.length), auto: true, max: 40 });
      for (const [n, it] of items.entries()) {
        const slots = (it.units || []).filter(u => u.slot);
        if (it.type === 'slots') {
          const right = it.combos ? it.combos[0] : slots.map(u => u.slot.answer[0]);
          check('checkSlots', `${code} ${fid} #${n} right`, () => [it, right]);
          check('checkSlots', `${code} ${fid} #${n} wrong`, () => [it, right.map((v, i) => (i % 2 ? 'x' : v))]);
          check('checkSlots', `${code} ${fid} #${n} empty`, () => [it, []]);
        } else if (it.type === 'table') {
          const hid = it.rows.filter(r => r.hidden);
          check('checkTable', `${code} ${fid} #${n} right`, () => [it, hid.map(r => r.accept[0])]);
          check('checkTable', `${code} ${fid} #${n} wrong`, () => [it, hid.map((r, i) => (i % 2 ? r.options[0] : r.accept[0]))]);
        } else if (it.type === 'proofread') {
          for (const at of [it.wrongAt, it.wrongAt + 1]) for (const fix of [it.fix.accept[0], it.fix.options[0], null]) check('checkProofread', `${code} ${fid} #${n} ${at} ${fix}`, () => [it, at, fix]);
        }
      }
    }

    // P5v — vocabulary depth: every word's items, types and confusables; the profile sentences; masking
    const LX = Object.values(X.lex);
    for (const id of ids) {
      check('deepItems', `${code} ${id}`, (R, w) => [C[w], L[w], code, [id], { k: K[w], rng: rngOf(id.length + 11), max: 99 }]);
      check('deepTypes', `${code} ${id}`, (R, w) => [C[w], L[w], code, id, { k: K[w] }]);
      check('confusablesOf', `${code} ${id}`, (R, w) => [C[w], code, id]);
      check('compoundSplit', `${code} ${id}`, (R, w) => [C[w].lang[code].lex[id]]);
      for (const e of (X.lex[id].profile?.examples || []).slice(0, 3)) if (e.text) {
        check('deepSentence', `${code} ${id} ${show(e.text)}`, (R, w) => [C[w], code, e.text, id, K[w].R]);
        check('deepSentence', `${code} ${id} ${show(e.text)} 1`, (R, w) => [C[w], code, e.text, id, K[w].R, 1]);
      }
      const ety = X.lex[id].profile?.etymology?.text;
      if (ety) check('maskWords', `${code} ${id}`, () => [ety, [X.lex[id].lemma, ...Object.values(X.lex[id].forms || {})]]);
    }
    for (const types of [['root_family', 'compound_split'], ['sense_split', 'collocation', 'confusables'], ['intensity_scale', 'register_pick', 'nuance_pick', 'connotation'], ['idiom_meaning', 'example_cloze', 'sense_pick', 'etymology_link']])
      check('deepItems', `${code} many ${types}`, (R, w) => [C[w], L[w], code, sample(LX.map(x => x.id), 200, 3), { k: K[w], rng: rngOf(types.length), types, max: 30 }]);
    check('deepItems', `${code} strict`, (R, w) => [C[w], L[w], code, ids.slice(0, 30), { rng: rngOf(1), strictKnown: true, perWord: 1 }]);
    /* P4 — scripts and input */
    const M0 = OLD.scriptModule(C0, code), keys = M0 ? M0.order.slice(0, QUICK ? 8 : 40) : [];
    check('scriptTypes', code, (R, w) => [C[w], code]);
    for (const key of keys) {
      for (const [d, g] of [[1, 'good'], [2, 'good'], [5, true], [9, 'easy'], [30, 'again'], [31, 'hard']]) check('reviewGlyph', `${code} ${key} d${d}`, (R, w) => [C[w], L[w], code, key, d % 2 ? 'r' : 'p', g, d]);
      check('introduceGlyph', `${code} ${key}`, (R, w) => [C[w], L[w], code, key, 3]);
      for (const pos of ['isolated', 'initial', 'medial', 'final', 'regular']) check('glyphForm', `${code} ${key} ${pos}`, (R, w) => [C[w], code, key, pos]);
    }
    check('reviewGlyph', `${code} unknown`, (R, w) => [C[w], L[w], code, 'nope', 'r', true, 1]);
    if (keys[0]) check('reviewGlyph', `${code} bad track`, (R, w) => [C[w], L[w], code, keys[0], 'x', true, 1]);
    check('introduceGlyph', `${code} fresh`, (R, w) => [C[w], L[w], code, 'fresh-key', 4]);
    check('scriptState', code, (R, w) => [C[w], L[w], code]);
    check('scriptState', code + ' k', (R, w) => [C[w], L[w], code, K[w]]);
    check('needsTranslit', code, (R, w) => [C[w], L[w], code]);
    for (const day of [1, 10, 60]) check('scriptSession', `${code} d${day}`, (R, w) => [C[w], L[w], code, day, { rng: rngOf(day), k: K[w] }]);
    check('scriptSession', `${code} n6`, (R, w) => [C[w], L[w], code, 5, { n: 6, rng: rngOf(2) }]);
    for (const type of [undefined, 'glyph_form', 'transliterate', 'vowelize', 'tone_mark', 'char_compose', 'trace', 'spell', 'nope'])
      check('scriptItems', `${code} ${type}`, (R, w) => [C[w], L[w], code, { type, rng: rngOf(5), max: QUICK ? 10 : 40 }]);
    const fresh = { old: OLD.newLearner(C.old), new: NEW.newLearner(C.new) };
    for (const type of ['glyph_form', 'transliterate', 'spell']) check('scriptItems', `${code} ${type} new learner`, (R, w) => [C[w], fresh[w], code, { type, rng: rngOf(6) }]);
    for (const id of ids.slice(0, QUICK ? 15 : 60)) {
      const lx = X.lex[id], lemma = lx.lemma;
      check('letterClusters', `${code} ${id}`, (R, w) => [C[w], code, lemma]);
      check('glyphPositions', `${code} ${id}`, (R, w) => [C[w], code, lemma]);
      for (const pref of ['full', 'fading', 'none', undefined]) {
        check('markLevel', `${code} ${id} ${pref}`, (R, w) => [C[w], L[w], code, id, pref]);
        check('textMarkLevel', `${code} ${id} ${pref}`, (R, w) => [C[w], L[w], code, lemma, pref]);
      }
      for (const lv of ['full', 'light', 'none']) check('fadeMarks', `${code} ${id} ${lv}`, () => [code, lemma, lv]);
      const stripped = OLD.stripMarks(code, lemma);
      for (const typed of [lemma, stripped, lemma.toLowerCase(), lemma.replace(/ß/g, 'ss'), lemma.replace(/[äöü]/g, c => ({ ä: 'a', ö: 'o', ü: 'u' })[c]), stripped.slice(0, -1) + 'x', '', 'nǐ hǎo', lx.trad || lemma, lemma + ' '])
        check('checkTyped', `${code} ${id} ${show(typed)}`, (R, w) => [C[w], code, id, typed]);
      check('checkTyped', `${code} ${id} forms`, (R, w) => [C[w], code, id, Object.values(lx.forms || {})[0] || 'q', { forms: Object.values(lx.forms || {}) }]);
      if (lx.pinyin) for (const t of [lx.pinyin, OLD.pinyinMarksToNumbers(lx.pinyin), OLD.stripMarks('zh', lx.pinyin).normalize('NFD').replace(/[\u0300-\u036f]/g, '')]) {
        check('pinyinCandidates', `${code} ${show(t)}`, (R, w) => [C[w], code, t, { known: K[w].R }]);
        check('pinyinCandidates', `${code} ${show(t)} max2`, (R, w) => [C[w], code, t, { max: 2 }]);
      }
      /* P9 — listening and speaking */
      check('soundKey', `${code} ${id}`, (R, w) => [C[w], code, id]);
      check('homophones', `${code} ${id}`, (R, w) => [C[w], code, id]);
      check('spokenTones', `${code} ${id}`, (R, w) => [C[w], code, id]);
      check('romanize', `${code} ${id}`, () => [code, lemma]);
      check('spokenFold', `${code} ${id}`, () => [code, lemma]);
      check('speechText', `${code} ${id}`, (R, w) => [C[w], code, lemma]);
      check('speechPlain', `${code} ${id}`, (R, w) => [C[w], code, lemma]);
    }
    check('pinyinCandidates', `${code} ni3`, (R, w) => [C[w], code, 'ni3']);
    check('pinyinCandidates', `${code} hao`, (R, w) => [C[w], code, 'hao']);
    check('speechTag', code, (R, w) => [C[w], code]);
    for (const type of OLD.SPEECH_TYPES.concat(['nope']))
      for (const [ci, caps] of [null, { noListen: true }, { noSpeak: true }, { recognize: false }, { listen: { [code]: true }, recognize: { xx: true } }].entries()) {
        const opts = { rng: rngOf(ci + 11), max: QUICK ? 6 : 20, caps };
        check('speechItems', `${code} ${type} ${show(caps)}`, (R, w) => [C[w], L[w], code, type, { ...opts, rng: rngOf(ci + 11), k: K[w] }]);
        if (ci === 0) {
          check('speechItems', `${code} ${type} words P`, (R, w) => [C[w], L[w], code, type, { rng: rngOf(3), caps, wordsOnly: true, P: true }]);
          check('speechItems', `${code} ${type} fn`, (R, w) => [C[w], L[w], code, type, { rng: rngOf(4), caps, fn: 'f', words: ids.slice(0, 10), pos: 'NOUN', minWords: 1, maxWords: 4 }]);
          const items = OLD.speechItems(C.old, L.old, code, type, { ...opts, rng: rngOf(ci + 11) });
          for (const [n, it] of items.entries()) {
            const ans = String(it.answer ?? it.say ?? '');
            for (const text of [ans, OLD.stripMarks(code, ans), ans.toLowerCase(), ans.slice(0, -1), '', '3 ' + ans])
              check('checkDictation', `${code} ${type} #${n} ${show(text)}`, (R, w) => [C[w], code, it, text]);
            for (const alts of [ans, [ans.toUpperCase(), ans], [''], [], 'xyz qq', ['12', ans + ' 3'], [String(it.say || '').split(' ').reverse().join(' ')]])
              check('checkSpoken', `${code} ${type} #${n} ${show(alts)}`, (R, w) => [C[w], code, it, alts]);
            for (const ok of [true, false]) check('speechRecord', `${code} ${type} #${n} ${ok}`, (R, w) => [C[w], L[w], it, ok, 50]);
          }
        }
      }
    check('checkDictation', `${code} missing sentence`, (R, w) => [C[w], code, { kind: 'sentence', sentence: 'nope' }, 'x']);
    check('checkSpoken', `${code} missing`, (R, w) => [C[w], code, { kind: 'sentence', sentence: 'nope' }, ['x']]);
    check('speechRecord', `${code} unknown language`, (R, w) => [C[w], L[w], { lang: 'xx', type: 'speak' }, true, 1]);
  }
  check('parallelLanes', name, (R, w) => [C[w]]);
  check('parallelLanes', name + ' some', (R, w) => [C[w], langs.slice(1), { order: C0.order.slice().reverse() }]);
  for (const day of [1, 20, 90]) for (const caps of [undefined, null, { noSpeak: true }, { recognize: false }, { noListen: true }]) check('speechPlan', `${name} d${day} ${show(caps)}`, (R, w) => [C[w], L[w], caps === undefined ? { day } : { day, caps, n: 3 }]);
  check('speechPlan', name + ' default', (R, w) => [C[w], L[w]]);
  // P6 — the polyglot layer: parallel sentences, bridges, comparisons, polyglot items (the learner after its history)
  check('parallelGroups', name, (R, w) => [C[w]]);
  check('bridges', name, (R, w) => [C[w]]);
  {   // through a facade (D19): the master's sentences are not shown, a note is in the facade's own translation
    const fac2 = { locale: 'el', status: 'on', texts: { ...fac.texts } };
    for (const code of langs) for (const f of Object.values(D.old.langs[code].lexicon)) for (const x of (f.lexemes || [])) (Array.isArray(x.profile?.notes) ? x.profile.notes : []).forEach((n, i) => { if (n && typeof n.text === 'string') fac2.texts[`x:${x.id}/profile/notes/${i}/text`] = '[el] ' + n.text; });
    const CF = { old: OLD.course(OLD.applyFacade(D.old, fac2)), new: NEW.course(NEW.applyFacade(D.new, fac2)) };
    check('bridges', name + ' facade', (R, w) => [CF[w]]);
    check('polyItems', name + ' facade cognate_bridge', (R, w) => [CF[w], R.newLearner(CF[w], { knows: KNOWS[2] }), 'cognate_bridge', { rng: rngOf(5) }]);
  }
  const firstFn = Object.keys(C0.functions)[0];
  for (const fid of Object.keys(C0.functions)) { check('compareFn', `${name} ${fid}`, (R, w) => [C[w], fid]); check('compareFn', `${name} ${fid} some`, (R, w) => [C[w], fid, langs.slice(1)]); }
  for (const code of langs) {
    const X = C0.lang[code], other = langs.find(c => c !== code) || code;
    for (const s of sample(X.sentences, 40)) {
      check('parallelOf', `${code} ${s.id}`, (R, w) => [C[w], code, s.id]);
      check('equivalents', `${code} ${s.id} → ${other}`, (R, w) => [C[w], code, s.id, other]);
    }
    for (const id of sample(Object.keys(X.lex), 60)) {
      check('bridgesOf', `${code} ${id}`, (R, w) => [C[w], code, id]);
      check('knownLinks', `${code} ${id}`, (R, w) => [C[w], code, id]);
      check('knownLinks', `${code} ${id} knows`, (R, w) => [C[w], code, id, KNOWS[2]]);
      check('romanOf', `${code} ${id}`, (R, w) => [C[w], code, C[w].lang[code].lex[id]]);
      const p = X.lex[id].profile;
      for (const t of [p?.etymology?.text, ...(p?.pitfalls || []), ...((Array.isArray(p?.notes) ? p.notes : []).map(n => n && n.text))].filter(Boolean))
        check('mentionsIn', `${code} ${id} ${show(t)}`, (R, w) => [C[w], t, code]);
    }
  }
  for (const t of ['From Arabic كتاب (book), compare Hebrew כתב.', 'A false friend: German Gift (poison) and English gift.', 'Borrowed from French café via Russian кафе.', '']) for (const code of langs) check('mentionsIn', `${code} ${show(t)}`, (R, w) => [C[w], t, code]);
  const POLY_OPTS = [{}, { max: 3 }, { fn: firstFn }, { from: langs[0], to: langs[1] }, { from: langs[1], to: [langs[0], langs[2]] }, { pivot: langs[0] }, { knows: KNOWS[2] }, { knows: [{ code: 'en', level: 'native' }] }, { focus: langs[1] }, { langs: langs.slice(0, 2), max: 10 }, { langs: [langs[0]] }];
  // a learner who knows every word (reviewed for both tracks): the items that need known words are built
  const wellKnown = (R, CC) => { const LL = R.newLearner(CC, { knows: KNOWS[2] }); for (const c of langs) for (const id of Object.keys(CC.lang[c].lex)) { R.introduce(CC, LL, c, id, 1); for (let d = 1; d < 4; d++) { R.review(CC, LL, c, id, 'r', 'good', d); R.review(CC, LL, c, id, 'p', 'good', d); } } return LL; };
  const LK = { old: wellKnown(OLD, C.old), new: wellKnown(NEW, C.new) };
  for (const type of [...OLD.POLY_TYPES, 'nope']) for (const [i, o] of POLY_OPTS.entries()) {
    check('polyItems', `${name} ${type} ${show(o)}`, (R, w) => [C[w], L[w], type, { ...o, rng: rngOf(i * 13 + type.length) }]);
    check('polyItems', `${name} ${type} ${show(o)} known`, (R, w) => [C[w], LK[w], type, { ...o, rng: rngOf(i * 7 + type.length) }]);
  }
  for (const day of [2, 3, 40]) for (const minutes of [4, 5, 30]) check('planSession', `${name} known d${day} ${minutes}'`, (R, w) => [C[w], LK[w], { day, minutes }]);

  // the generators of P6 and P7 (GEN), on every function of a copy of the course that lists them all
  {
    const GENS = [...OLD.POLY_TYPES.map(type => ({ type })), { type: 'parallel_translate', to: langs.slice(-1) }, { type: 'which_language', langs: langs.slice(0, 2) },
      ...['translate', 'rewrite', 'expand', 'clock', 'date', 'register', 'dialogue_turn'].map(type => ({ type })), { type: 'translate', mode: 'typed' }];
    const withGens = () => { const d = JSON.parse(JSON.stringify(D.old)); for (const code of langs) Object.values(d.langs[code].grammar).forEach((g, i) => { g.generators = i ? GENS : [...GENS, { type: 'number_words' }]; }); return d; };   // number_words (every number 0–1000) once
    const CG = { old: OLD.course(withGens()), new: NEW.course(withGens()) };
    for (const code of langs) for (const fid of Object.keys(C0.lang[code].grammar).slice(0, QUICK ? 3 : 12))
      for (const [who, LW] of [['L', L], ['LK', LK]]) check('exercises', `${code} ${fid} P6+P7 ${who}`, (R, w) => [CG[w], LW[w], code, fid, { rng: rngOf(fid.length + 5), max: 40 }]);
  }
  // P7 — production and reading: the learner after its history (L) and the one who knows every word (LK)
  for (const code of langs) {
    const X = C0.lang[code], KK = { old: { L: OLD.known(C.old, L.old, code), LK: OLD.known(C.old, LK.old, code) }, new: { L: NEW.known(C.new, L.new, code), LK: NEW.known(C.new, LK.new, code) } };
    for (const who of ['L', 'LK']) {
      const LW = who === 'L' ? L : LK, tag = `${code} ${who}`;
      if (who === 'LK') for (const fid of sample(Object.keys(C0.functions), 8)) check('exercises', `${tag} ${fid} auto`, (R, w) => [C[w], LW[w], code, fid, { auto: true, k: KK[w][who], rng: rngOf(fid.length * 17 + 3) }], { pending: genPending(C0, code, fid, true) });
      for (const [i, o] of [{}, { max: 3 }, { mode: 'typed' }, { mode: 'tiles', fn: Object.keys(C0.functions)[0] }, { strictKnown: true }, { variants: false, functions: Object.keys(C0.functions).slice(0, 1) }].entries())
        check('translateItems', `${tag} ${show(o)}`, (R, w) => [C[w], LW[w], code, { ...o, rng: rngOf(i + 1) }]);
      for (const [i, o] of [{}, { kind: 'rewrite' }, { kind: 'expand', max: 3 }, { kind: 'rewrite', storedOnly: true }].entries())
        check('rewriteItems', `${tag} ${show(o)}`, (R, w) => [C[w], LW[w], code, { ...o, rng: rngOf(i + 11) }]);
      for (const nid of [undefined, ...C0.order.slice(0, 6)]) check('composeTask', `${tag} ${nid}`, (R, w) => [C[w], LW[w], code, { node: nid, rng: rngOf(5) }]);
      for (const [i, o] of [{}, { size: 4, perFamily: 1 }, { maxUnknown: 3 }].entries()) check('readerTexts', `${tag} ${show(o)}`, (R, w) => [C[w], LW[w], code, o]);
      for (const t of OLD.readerTexts(C.old, LK.old, code).slice(0, 6)) check('readerQuestions', `${tag} ${t.id}`, (R, w) => [C[w], LW[w], code, t, { rng: rngOf(t.id.length), n: 4 }]);
      for (const fn of ['numberItems', 'countingItems', 'clockItems', 'dateItems', 'registerItems', 'dialogueItems'])   // numberItems says every number 0–1000: one call per learner
        for (const [i, o] of (fn === 'numberItems' ? [{}] : [{}, { max: 3 }, { max: 0 }]).entries()) check(fn, `${tag} ${show(o)}`, (R, w) => [C[w], LW[w], code, { ...o, rng: rngOf(i * 5 + fn.length) }]);
      for (const ctx of [{}, { fn: Object.keys(C0.functions)[0], intent: 'explain' }, { fn: Object.keys(C0.functions)[1], intent: 'compare' }, { node: C0.order[2], intent: 'quiz' }, { node: 'nope', intent: 'chat' }])
        for (const o of [{}, { cap: 5, chatLang: 'el', native: { code: 'ru', name: 'Russian', supported: true }, tutorName: 'Ada' }]) {
          check('tutorContext', `${tag} ${show([ctx, o])}`, (R, w) => [C[w], LW[w], code, ctx, o]);
          check('tutorTask', `${tag} ${show([ctx, o])}`, (R, w) => [C[w], LW[w], code, ctx, o]);
        }
      const s0 = X.sentences.find(s => s.gloss) || X.sentences[0];
      const tasks = [{ kind: 'translate', gloss: s0?.gloss, reference: [s0?.text], answer: 'x' }, { kind: 'rewrite', source: s0?.text, sourceGloss: s0?.gloss, constraint: 'Make it plural · Say it in other words', reference: [], answer: 'y' },
        { kind: 'rewrite', source: 'a', constraint: 'z', reference: ['b'], answer: 'c' }, { kind: 'expand', source: 'a', sourceGloss: 'b', constraint: 'Add when it happens', answer: 'd' },
        { kind: 'compose', textType: 'message', topic: 'Food', required: Object.keys(X.lex).slice(0, 3), answer: 'e' }, { kind: 'compose', prompt: 'Write.', answer: 'f' }];
      for (const t of tasks) for (const o of [{}, { cap: 3, chatLang: 'de', native: { code: 'el', name: 'Greek', supported: true } }]) check('aiTask', `${tag} ${show([t, o])}`, (R, w) => [C[w], LW[w], code, t, o]);
      for (const o of [{}, { cap: 4, sentences: 3, topic: 'home', chatLang: 'ru' }]) {
        check('readerTask', `${tag} ${show(o)}`, (R, w) => [C[w], LW[w], code, o]);
        const data = { sentences: X.sentences.slice(0, 4).map(s => ({ text: s.text, gloss: s.gloss })).concat([{ text: 'qqq zzz', gloss: '?' }]) };
        check('readerTask', `${tag} ${show(o)} validate`, (R, w) => [C[w], LW[w], code, o], { post: r => r.validate(data) });
        check('readerTask', `${tag} ${show(o)} validate few`, (R, w) => [C[w], LW[w], code, o], { post: r => r.validate({ sentences: [{ text: 'qqq zzz' }, { text: 'www' }] }) });
      }
    }
    const K = { old: OLD.known(C.old, LK.old, code).R, new: NEW.known(C.new, LK.new, code).R };
    for (const s of sample(X.sentences, 40)) {
      const plainText = s.text.normalize('NFD').replace(/[\u064B-\u0652\u0591-\u05C7]/g, '').normalize('NFC');
      for (const t of [s.text, plainText, s.text.toUpperCase(), s.text.toLowerCase(), ...(s.alts || []), 'nope', '', '  ']) {
        check('typedAnswer', `${code} ${s.id} ${show(t)}`, (R, w) => [C[w], code, s, t]);
        check('sameWords', `${code} ${s.id} ${show(t)}`, (R, w) => [C[w], code, s, t]);
      }
      check('typedAnswer', `${code} ${s.id} alts`, (R, w) => [C[w], code, s, 'extra answer', ['extra answer']]);
      check('checkText', `${code} ${s.id}`, (R, w) => [C[w], code, s.text, K[w]]);
      check('checkText', `${code} ${s.id} no set`, (R, w) => [C[w], code, s.text]);
      check('composeCheck', `${code} ${s.id}`, (R, w) => [C[w], code, s.text + ' ' + s.text, { required: (s.tokens || []).map(k => k.l).filter(Boolean).slice(0, 2).concat(['nope']) }, K[w]]);
      check('turnsOf', `${code} ${s.id}`, () => [s]);
      check('frameFamily', `${s.frame}`, () => [s.frame]);
      check('readerProblems', `${code} ${s.id}`, (R, w) => [C[w], code, { sentences: [{ text: s.text }, { text: s.text + ' qqq' }] }, K[w]]);
    }
    check('readerProblems', `${code} none`, (R, w) => [C[w], code, {}]);
    check('numberWords', code, (R, w) => [C[w], code]);
    check('numberWords', `${code} known`, (R, w) => [C[w], code, K[w]]);
    for (const n of [-1, 0, 1, 2, 3, 7, 10, 11, 13, 16, 19, 20, 21, 22, 30, 31, 42, 58, 60, 77, 99, 100, 101, 1000, 1001, 2.5]) for (const g of ['MASC', 'FEM', undefined]) {
      check('numberWord', `${code} ${n} ${g}`, (R, w) => [C[w], code, n, { gender: g }]);
      check('numberWord', `${code} ${n} ${g} K`, (R, w) => [C[w], code, n, { gender: g, K: K[w] }]);
    }
  }
  check('nextLessons', name, (R, w) => [C[w], L[w], langs, Object.fromEntries(langs.map(c => [c, R.known(C[w], L[w], c)]))]);
  for (const day of [1, 20, 40, 90]) for (const minutes of [5, 30]) check('planSession', `${name} d${day} ${minutes}'`, (R, w) => [C[w], L[w], { day, minutes }]);
  check('planSession', `${name} no day`, (R, w) => [C[w], L[w]]);
  // P5 / P5v across the languages: the session's grammar and deepening; depth items recorded as reviews
  const words = Object.fromEntries(langs.map(c => [c, Object.keys(C0.lang[c].lex).slice(0, 8)]));
  check('sessionGrammar', name, (R, w) => [C[w], L[w], { rng: rngOf(4), words }]);
  check('sessionGrammar', name + ' one', (R, w) => [C[w], L[w], { langs: langs.slice(0, 1), rng: rngOf(5), max: 3, limit: 4 }]);
  for (const day of [1, 40, 400]) check('deepenPlan', `${name} d${day}`, (R, w) => [C[w], L[w], { day, rng: rngOf(day) }]);
  check('deepenPlan', `${name} n5`, (R, w) => [C[w], L[w], { day: 30, n: 5, languages: langs.slice(-1), rng: rngOf(8) }]);
  for (const t of ['root_family', 'sense_split', 'collocation', 'x']) check('deepTrack', t, () => [t]);
  const LR = { old: OLD.fromKV(C.old, OLD.toKV(C.old, L.old)), new: NEW.fromKV(C.new, NEW.toKV(C.new, L.new)) };
  for (const code of langs) for (const [i, id] of Object.keys(C0.lang[code].lex).slice(0, 10).entries()) {
    check('deepRecord', `${code} ${id}`, (R, w) => [C[w], LR[w], code, { lex: id, kind: OLD.DEEP_TYPES[i % 13] }, i % 3 > 0, 50 + i]);
    check('deepRecord', `${code} ${id} perLex`, (R, w) => [C[w], LR[w], code, { lex: id, track: 'p' }, true, 60 + i, { [id]: i % 2 === 0, nope: true }]);
  }
  check('toKV', name + ' after deepRecord', (R, w) => [C[w], LR[w]]);
  // a learner who knows every word (the depth types need met words): items, the session's deepening and grammar
  const LD = { old: OLD.newLearner(C.old, {}), new: NEW.newLearner(C.new, {}) };
  for (const code of langs) for (const id of Object.keys(C0.lang[code].lex)) for (let d = 1; d < 6; d++) for (const w of ['old', 'new']) { const R = w === 'old' ? OLD : NEW; R.review(C[w], LD[w], code, id, 'r', 'good', d); R.review(C[w], LD[w], code, id, 'p', 'good', d); }
  for (const code of langs) {
    const KK = { old: OLD.known(C.old, LD.old, code), new: NEW.known(C.new, LD.new, code) };
    for (const id of sample(Object.keys(C0.lang[code].lex), 80, 5)) check('deepItems', `${code} ${id} all known`, (R, w) => [C[w], LD[w], code, [id], { k: KK[w], rng: rngOf(id.length), max: 99 }]);
    check('deepItems', `${code} all known many`, (R, w) => [C[w], LD[w], code, Object.keys(C0.lang[code].lex), { k: KK[w], rng: rngOf(6), max: 60 }]);
  }
  for (const day of [6, 9]) check('deepenPlan', `${name} all known d${day}`, (R, w) => [C[w], LD[w], { day, n: 6, rng: rngOf(day) }]);
  check('sessionGrammar', name + ' all known', (R, w) => [C[w], LD[w], { rng: rngOf(4), words }]);
  check('ruleLangs', name, (R, w) => [C[w], L[w], R.nativeOf(C[w], { code: 'ru' })]);
  for (const nat of [{ code: 'el' }, { code: 'ar' }, { name: 'Quenya', family: 'Semitic' }]) check('nativeOf', `${name} ${show(nat)}`, (R, w) => [C[w], nat]);
  console.log(`  ${name}: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
SEC = '-';
/* P4 and P9 without a course */
for (const [c, t] of [[['你', '好'], [3, 3]], [['不', '是'], [4, 4]], [['老', '虎', '好'], [3, 3, 3]], [['我', '很', '好'], [3, 3, 3]], [['一'], [1]], [['好'], [3]]])
  check('toneSandhi', show(c), () => [c, t]);
for (const t of ['ni3hao3', 'ni hao', 'nǐhǎo', 'lv4', "xi'an", 'zhongguo', 'hello', '', null, 'ma0', 'a9', '3', 'shi4 bu2 shi4', 'nü3er2']) check('parsePinyin', show(t), () => [t]);
for (const [a, b] of [['Haus', 'Hause'], ['Straße', 'Strasse'], ['', 'x'], ['abc', ''], ['über', 'uber'], ['שָׁלוֹם', 'שלום'], ['你好', '你们好']]) check('letterDiff', show([a, b]), () => [a, b]);
const STROKES = [[[0, 0], [100, 0], [200, 0]], [[200, 0], [0, 0]], [[0, 0]], [], [[0, 0], [0, 500], [10, 900]], [[5, 5], [95, 10], [210, 3]]];
for (const a of STROKES) { check('resample', show(a), () => [a]); check('resample', show(a) + ' 5', () => [a, 5]); for (const b of STROKES.filter(x => x.length >= 2)) check('strokeMatch', show([a, b]), () => [a, b]); }
for (const x of ['⿰女子', '⿱艹化', '？', '', null, '⿻口一']) check('idsParts', show(x), () => [x]);
for (const [code, t] of [['he', 'שָׁלוֹם'], ['he', 'בַּיִת'], ['he', 'רוּחַ'], ['he', 'סֵפֶר־תּוֹרָה'], ['ar', 'السَّلَامُ عَلَيْكُمْ'], ['ar', 'كِتَابٌ'], ['ar', 'مَدْرَسَةٌ'], ['ar', 'القَمَرُ'], ['de', 'Haus']])
  { check('romanize', show([code, t]), () => [code, t]); check('spokenFold', show([code, t]), () => [code, t]); check('speechText', show([code, t]), () => [null, code, t]); check('speechPlain', show([code, t]), () => [null, code, t]); check('fadeMarks', show([code, t]), () => [code, t, 'light']); }
const VOICES = [{ name: 'A', lang: 'de-DE', localService: true }, { name: 'B', lang: 'de_AT', localService: false }, { name: 'C', lang: 'zh-HK' }, { name: 'D', lang: 'zh-CN', localService: false }, { name: 'E', lang: 'iw-IL' }, { name: 'F', lang: 'yue-Hant-HK' }, { name: 'G', lang: 'zh-TW' }];
for (const tag of ['de-DE', 'de', 'zh-CN', 'he-IL', 'ar-SA', 'zh-HK']) { check('voicesFor', tag, () => [VOICES, tag]); for (const n of [null, 'B', 'Z']) check('pickVoice', `${tag} ${n}`, () => [VOICES, tag, n]); }
for (const code of ['de', 'zh', 'xx']) check('speechTag', code, () => [null, code]);
for (const caps of [null, { noListen: true }, { listen: { de: true } }]) { check('setSpeechCaps', show(caps), () => [caps]); check('getSpeechCaps', show(caps), () => []); }
check('setSpeechCaps', 'reset', () => [null]);
for (const it of [null, {}, { seen: 1 }, { seen: 1, r: { ivl: 4, streak: 2 } }, { r: { ivl: 4, streak: 2 }, p: { ivl: 30, streak: 3 } }, { r: { ivl: 4, streak: 2 }, p: { ivl: 4, streak: 2 } }]) check('glyphTrackState', show(it), () => [it]);
check('dayNumber', 'a date', () => [new Date(Date.UTC(2026, 11, 24, 12))]);
for (const loc of ['el', null]) check('setExplainLocale', show(loc), () => [loc]);   // Node has no NoemaI18n: the English catalog either way
for (const c of ['de', 'ar', 'he', 'zh']) for (const n of [0, 7, 42, '13']) check('digitsIn', `${c} ${n}`, () => [c, n]);
for (const w of ['שָׁלוֹשׁ', 'בַּיִת', 'בְּ', 'מַיִם', 'אֲנִי', 'אֱמֶת', 'חֳדָשִׁים', 'עֶשֶׂר', '', 'x']) check('heAnd', w, () => [w]);
for (const f of ['fr.like', 'fr.notlike', 'x', '', null, 'a.b.c']) check('frameFamily', show(f), () => [f]);
for (const [a, b] of [['كتب', 'כתב'], ['سلم', 'שלם'], ['ك ت ب', 'כ־ת־ב'], ['xy', 'כת'], [null, 'כתב'], ['ab', null]]) check('rootsCorrespond', show([a, b]), () => [a, b]);
for (const seed of [0, 1, 12345]) { check('seeded', String(seed), () => [seed], { post: f => [f(), f(), f()] }); check('shuffled', String(seed), () => [[1, 2, 3, 4, 5, 6], rngOf(seed)]); }

/* P8 — through Claude: account courses, the queue, the checks of answers and packages, the merges, the tasks as text */
{
  const NOW = Date.UTC(2026, 11, 24, 9, 30), cl = x => JSON.parse(JSON.stringify(x));
  for (const t of ['Four languages my way', '', 'Ελληνικά & Deutsch!', null, 'x'.repeat(80)]) check('langNewCourseId', show(t), () => [t, rngOf(5)]);
  check('langPackKey', 'x', () => ['c1', 'fa']); check('langPackPath', 'x', () => ['c1', 'fa']); check('langClaimKey', 'x', () => ['c1', 'node:a:de']);
  check('langInboxKey', 'seq', () => ['c1', '000000001-abcd']); check('langEmptyPatch', 'x', () => ['c1']);
  const P = (name, steps) => [name, steps.map(([nid, g]) => [nid, new Set(g)])];
  const pairs = [P('a/x', [['n1', ['s1']], ['n2', ['s2']]]), P('b/y', [['m1', ['s2']], ['m2', ['s1']]])];
  check('langOrderConflicts', 'a pair', () => [pairs, null]); check('langOrderConflicts', 'a pair, mine', () => [pairs, 'b/']); check('langOrderConflicts', 'none', () => [pairs.slice(0, 1)]);
  const circle = [P('a', [['1', ['x']], ['2', ['y']]]), P('b', [['1', ['y']], ['2', ['z']]]), P('c', [['1', ['z']], ['2', ['x']]])];
  check('langOrderConflicts', 'a circle through three paths', () => [circle], { intended: INTENDED.cycle });
  check('langNewCourse', 'no title', () => [{ title: ' ', languages: ['de'], now: NOW }]);
  check('langNewCourse', 'no language', () => [{ title: 'T', languages: ['german', 7], now: NOW }]);
}
for (const dir of COURSES) {
  SEC = path.relative(ROOT, dir);
  const name = path.relative(ROOT, dir), io = folderIO(dir), NOW = Date.UTC(2026, 11, 24, 9, 30), cl = x => JSON.parse(JSON.stringify(x));
  const D0 = OLD.readCourse(io.read, io.list), D = { old: D0, new: NEW.readCourse(io.read, io.list) }, langs = D0.course.languages;
  const C = { old: OLD.course(D.old), new: NEW.course(D.new) };
  check('langCoursePaths', name, (R, w) => [D[w]]);
  check('langCoursePaths', name + ' label', (R, w) => [D[w], 'lbl']);
  check('langOrderConflicts', name, R => [R.langCoursePaths(cl(D0)), null]);
  check('langOrderConflicts', name + ' with a type', R => [R.langCoursePaths(cl(D0)).concat(R.langCoursePaths(cl(D0), 'twin')), 'twin/']);
  for (const code of langs.concat(['fa'])) for (const typ of [null, 'fusional', 'isolating']) check('langPackagePlan', `${name} ${code} ${typ}`, (R, w) => [D[w], code, typ]);
  for (const o of [{}, { name: 'Persian', toolkitUrl: 'https://x/t.zip', files: [{ url: 'https://x/c.js', name: 'course.pack.js' }], typ: 'fusional' }, { connector: false }])
    for (const code of [langs[0], 'fa', 'el']) check('langPackageGuide', `${name} ${code} ${show(o)}`, (R, w) => [D[w], code, o]);
  check('langLibraryRecord', name, (R, w) => [C[w], NOW]);
  const nc = { title: 'Four languages my way', languages: ['DE', 'ar', 'xx-y', 'de'], depth: { de: 2, ar: '9' }, knownLanguages: ['EL', ' ru', ''], id: null, now: NOW, library: [D0] };
  check('langNewCourse', name, R => [{ ...nc, id: 'u-four-abcd', library: [cl(D0)] }]);
  // the queue of an account course: the same steps on both runtimes
  const Q = { old: OLD.langNewCourse({ ...nc, id: 'u-q', library: [cl(D0)] }), new: NEW.langNewCourse({ ...nc, id: 'u-q', library: [cl(D0)] }) };
  const fids = D0.functions.map(f => f.id), nids = D0.nodes.map(n => n.id);
  let tick = NOW;
  for (let i = 0; i < 14; i++) {
    const kind = ['lang.node', 'lang.function', 'lang.compare', 'lang.refill', 'lang.core'][i % 5], a = { node: nids[i % nids.length], lang: langs[i % langs.length], fn: fids[i % fids.length] };
    tick += 1000;
    check('langQueue', `${name} ${kind} ${i}`, (R, w) => [Q[w].record, kind, kind === 'lang.node' ? { node: a.node, lang: a.lang } : kind === 'lang.compare' ? { fn: a.fn } : kind === 'lang.core' ? {} : { fn: a.fn, lang: a.lang }, { now: tick, night: i % 3 === 0 }]);
  }
  check('langQueue', 'unknown kind', (R, w) => [Q[w].record, 'lang.x', {}, { now: tick }]);
  for (const fn of ['langOpenTasks', 'langWork']) check(fn, name, (R, w) => [Q[w].record]);
  const claims = [{ key: 'a:langclaim:u-q:core', updated_at: new Date(NOW).toISOString() }, { key: `a:langclaim:u-q:node:${nids[1]}:${langs[1 % langs.length]}`, updated_at: new Date(NOW - 5 * 3600e3).toISOString() }, { key: 'a:langclaim:other:core', updated_at: new Date(NOW).toISOString() }];
  check('langSettle', name, (R, w) => [Q[w].record, { claims, now: NOW + 60e3 }]);
  const S = { old: OLD.langSettle(Q.old.record, { claims, now: NOW + 60e3 }), new: NEW.langSettle(Q.new.record, { claims, now: NOW + 60e3 }) };
  for (const o of [{}, { want: 'node' }, { want: 'lang.function' }, { want: 'lang.core' }, { task: 'core' }, { task: 'core', force: true }, { task: 'nope' }]) check('langNext', `${name} ${show(o)}`, (R, w) => [S[w], o]);
  check('langNext', name + ' a record without core', (R, w) => [{ ...S[w], tasks: S[w].tasks.filter(t => t.kind !== 'lang.core') }, { want: 'node' }]);
  for (const id of ['core', `compare:${fids[2 % fids.length]}`, 'nope']) check('langTaskById', id, (R, w) => [S[w], id]);
  check('langMessage', name, (R, w) => [S[w]]); check('langMessage', name + ' 3', (R, w) => [S[w], { count: 3 }]); check('langMessage', name + ' empty', (R, w) => [{ ...S[w], tasks: [] }, { count: 2 }]);
  // what a course still needs: the course without some of its words and pages
  const part = cl(D0);
  for (const code of langs) { const lx = part.langs[code].lexicon; Object.keys(lx).forEach((nid, i) => { if (i % 3 === 1) delete lx[nid]; }); Object.keys(part.langs[code].grammar).forEach((f, i) => { if (i % 4 === 2) delete part.langs[code].grammar[f]; }); }
  part.compare = {};
  check('langNeeds', name, (R, w) => [S[w], part]);
  check('langNeeds', name + ' no core', (R, w) => [S[w], { ...part, nodes: [] }]);
  check('langNeeds', name + ' unreadable', (R, w) => [S[w], { ...part, langs: null }]);
  for (const o of [{ now: NOW }, { now: NOW, langs: [langs[0]], functions: false }]) check('langQueueNight', `${name} ${show(o)}`, (R, w) => [cl(Q[w].record), part, o]);
  // the learner's known words → a refill request
  const L = { old: OLD.newLearner(C.old, { speaker: 'el' }), new: NEW.newLearner(C.new, { speaker: 'el' }) };
  for (const R of [OLD, NEW]) { const w = R === OLD ? 'old' : 'new'; for (const code of langs) Object.keys(C0of(C, w).lang[code].lex).slice(0, 40).forEach((id, i) => R.review(C[w], L[w], code, id, i % 2 ? 'r' : 'p', true, 1 + i % 5)); }
  for (const code of langs) for (const fid of fids.slice(0, 8)) check('langRefillRequest', `${code} ${fid}`, (R, w) => [C[w], L[w], code, fid]);
  // the words as the tasks list them
  for (const code of langs) {
    check('langWordLines', `${name} ${code}`, (R, w) => [D[w], code]);
    check('langWordLines', `${name} ${code} before`, (R, w) => [D[w], code, { before: nids[Math.floor(nids.length / 2)], max: 50 }]);
    check('langWordLines', `${name} ${code} only`, (R, w) => [D[w], code, { only: new Set(Object.keys(C0of(C, w).lang[code].lex).slice(0, 9)) }]);
  }
  // the answers: every node, page and sentence of the course answered again into the course without it
  const rec = OLD.langLibraryRecord(C.old, NOW);
  for (const code of langs) {
    const X = D0.langs[code], nodeIds = Object.keys(X.lexicon);
    for (const nid of pick(nodeIds, 12, 3)) {
      const data = cl(D0), node = D0.nodes.find(n => n.id === nid);
      delete data.langs[code].lexicon[nid];
      const bank = data.langs[code].bank.filter(s => (s.tokens || []).some(k => (X.lexicon[nid].lexemes || []).some(x => x.id === k.l)));
      data.langs[code].bank = data.langs[code].bank.filter(s => !bank.includes(s));
      const grammar = {};
      if (node.kind === 'lesson') for (const f of OLD.lessonFunctions(OLD.course(D0), code, nid)) if (X.grammar[f]) { grammar[f] = X.grammar[f]; }
      const task = { id: `node:${nid}:${code}`, kind: 'lang.node', node: nid, lang: code, status: 'queued' }, ans = { lexicon: X.lexicon[nid], bank, grammar };
      check('checkLangAnswer', `${code} ${nid}`, () => [rec, cl(data), task, cl(ans)]);
      const bad = cl(ans); (bad.lexicon.lexemes || []).slice(0, 2).forEach(x => { x.forms = { ...(x.forms || {}), 'N;NOM;SG': '' }; x.senses = ['nope', ...(x.senses || [])]; delete x.ref; x.features = { ...(x.features || {}), zzz: 1 }; });
      (bad.bank || []).slice(0, 3).forEach(s => { s.id = 'x'; s.text += '!'; (s.tokens || [])[0] && ((s.tokens[0]).f = 'V;ZZZ'); s.functions = [...(s.functions || []), 'fn.none']; });
      check('checkLangAnswer', `${code} ${nid} broken`, () => [rec, cl(data), task, bad]);
      const odd = cl(ans); (odd.lexicon.lexemes || []).slice(0, 1).forEach(x => { x.forms = { ...(x.forms || {}), 'N;QQQ': 'x' }; x.plene = { 'N;NOM;ZZ': 'y' }; });
      if ((odd.lexicon.lexemes || []).length) check('checkLangAnswer', `${code} ${nid} cell tags`, () => [rec, cl(data), task, odd], { intended: INTENDED.forms });
      check('langTaskSpec', `${code} ${nid}`, () => [rec, cl(data), task, { peers: [], courseUrl: 'https://x/c.js' }]);
      check('langTaskText', `${code} ${nid}`, () => [rec, cl(data), task, { mode: 'paste', files: [{ url: 'https://x/c.js', name: 'course.pack.js' }, { url: 'https://x/p.json', name: 'patch.json' }] }]);
      const R1 = { old: [cl(rec), cl(data)], new: [cl(rec), cl(data)] };
      check('applyLangAnswer', `${code} ${nid}`, (R, w) => [R1[w][0], R1[w][1], task, cl(ans), { now: NOW }], { post: (line, R) => [line, R1[R === OLD ? 'old' : 'new']] });
    }
    for (const fid of pick(Object.keys(X.grammar), 10, 4)) {
      const data = cl(D0), bank = data.langs[code].bank.filter(s => (s.functions || []).includes(fid));
      delete data.langs[code].grammar[fid]; data.langs[code].bank = data.langs[code].bank.filter(s => !bank.includes(s));
      const task = { id: `function:${fid}:${code}`, kind: 'lang.function', fn: fid, lang: code, status: 'queued' }, ans = { grammar: X.grammar[fid], bank };
      check('checkLangAnswer', `${code} ${fid}`, () => [rec, cl(data), task, cl(ans)]);
      const page = cl(X.grammar[fid]); page.notes = (page.notes || []).slice(0, 4); page.quiz = [{ q: 'q', why: '', options: ['a', 'a'], answer: 'b' }]; page.generators = [{ type: 'inflect' }, { type: 'nope', bank: { frames: ['zz'] } }];
      check('checkLangAnswer', `${code} ${fid} broken`, () => [rec, cl(data), task, { grammar: page, bank: bank.slice(0, 2) }]);
      for (const mode of ['connector', 'paste']) check('langTaskText', `${code} ${fid} ${mode}`, () => [rec, cl(data), task, { mode }]);
      const R1 = { old: [cl(rec), cl(data)], new: [cl(rec), cl(data)] };
      check('applyLangAnswer', `${code} ${fid}`, (R, w) => [R1[w][0], R1[w][1], task, cl(ans), { now: NOW }], { post: (line, R) => [line, R1[R === OLD ? 'old' : 'new']] });
      // a refill with the learner's known words
      const req = OLD.langRefillRequest(C.old, L.old, code, fid);
      const rt = { id: `refill:${fid}:${code}:1`, kind: 'lang.refill', fn: fid, lang: code, n: 1, status: 'queued', ...req };
      const rb = bank.slice(0, 4).map((s, i) => ({ ...s, id: `${code}.refill.${i}` }));
      check('checkLangAnswer', `${code} ${fid} refill`, () => [rec, cl(D0), rt, { bank: rb }]);
      check('langTaskText', `${code} ${fid} refill`, () => [rec, cl(D0), rt, {}]);
      const R2 = { old: [cl(rec), cl(D0), OLD.langEmptyPatch(D0.course.id)], new: [cl(rec), cl(D0), NEW.langEmptyPatch(D0.course.id)] };
      check('applyLangAnswer', `${code} ${fid} refill`, (R, w) => [R2[w][0], R2[w][1], rt, { bank: rb }, { now: NOW, patch: R2[w][2] }], { post: (line, R) => { const x = R2[R === OLD ? 'old' : 'new']; return [line, x[0], x[2], x[1].langs[code].bank.length]; } });
      check('langApplyPatch', `${code} ${fid}`, () => [cl(D0), { langs: { [code]: { bank: rb.concat(bank.slice(0, 1)) }, zz: { bank: [] } } }]);
    }
  }
  // a comparison and the core
  for (const fid of fids.slice(0, 6)) {
    const task = { id: `compare:${fid}`, kind: 'lang.compare', fn: fid, status: 'queued' };
    for (const ans of [{ compare: { function: fid, rows: [{ aspect: 'form', cells: Object.fromEntries(langs.map(c => [c, c + ' x'])) }] } }, { compare: { function: 'x', rows: [{ aspect: '', cells: { xx: '', [langs[0]]: '' } }] } }, { compare: {} }, []]) {
      check('checkLangAnswer', `compare ${fid} ${show(ans).slice(0, 40)}`, () => [rec, cl(D0), task, ans]);
    }
    check('langTaskText', `compare ${fid}`, () => [rec, cl(D0), task]);
  }
  {
    const acc = OLD.langNewCourse({ title: 'Mine', languages: langs, id: 'u-mine-abcd', now: NOW });
    const task = acc.record.tasks[0], core = { fields: D0.fields, nodes: D0.nodes, functions: D0.functions, frames: D0.frames, typology: D0.typology, languages: Object.fromEntries(langs.map(c => [c, D0.langs[c].language])) };
    check('checkLangAnswer', `${name} core`, () => [acc.record, cl(acc.data), task, cl(core), { peers: [cl(D0)] }]);
    check('checkLangAnswer', `${name} core alone`, () => [acc.record, cl(acc.data), task, cl(core)]);
    const swapped = cl(core), ls = swapped.nodes.filter(n => n.kind === 'lesson' && !(n.prereqs || []).length);
    swapped.nodes.forEach(n => { if (n.prereqs && n.prereqs.length) n.prereqs = n.prereqs.slice().reverse(); });
    swapped.nodes.reverse(); if (ls[0]) ls[0].prereqs = [swapped.nodes[0].id];
    check('checkLangAnswer', `${name} core swapped`, () => [acc.record, cl(acc.data), task, swapped, { peers: [cl(D0)] }]);
    const broken = cl(core); broken.fields[0].concepts.push({ id: 'zz.x', tier: 4, rank: -1 }); broken.functions.push({ id: broken.functions[0].id, category: 'x' }); broken.nodes.push({ id: 'zz', kind: 'x', concepts: ['zz.x', 'zz.x'], prereqs: ['zz', 'nope'], functions: ['a'], stage: 'advanced', langs: ['qq'], path: 'odd' }); broken.languages = { qq: {}, [langs[0]]: { code: 'x', dir: 'up' } };
    check('checkLangAnswer', `${name} core broken`, () => [acc.record, cl(acc.data), task, broken]);
    check('checkLangAnswer', `${name} not an object`, () => [acc.record, cl(acc.data), task, 'text']);
    check('checkLangAnswer', `${name} schema`, () => [acc.record, cl(acc.data), task, { fields: 1, nodes: [] }]);
    check('checkLangAnswer', `${name} node before the core`, () => [acc.record, cl(acc.data), { id: 'node:x:de', kind: 'lang.node', node: 'x', lang: 'de', status: 'queued' }, { lexicon: { lexemes: [] } }]);
    for (const p of [[], [cl(D0)]]) check('langTaskText', `${name} core ${p.length}`, () => [acc.record, cl(acc.data), task, { peers: p, libraryUrl: 'https://x/c.js' }]);
    check('langTaskSpec', `${name} core`, () => [acc.record, cl(acc.data), task, { peers: [cl(D0)] }]);
    const R1 = { old: [cl(acc.record), cl(acc.data)], new: [cl(acc.record), cl(acc.data)] };
    check('applyLangAnswer', `${name} core`, (R, w) => [R1[w][0], R1[w][1], task, cl(core), { now: NOW }], { post: (line, R) => [line, R1[R === OLD ? 'old' : 'new']] });
    // the inbox merged into a working copy
    const rows = [{ key: 'a:langin:u-mine-abcd:2', value: JSON.stringify({ task: 'core', data: core }) }, { key: 'a:langin:u-mine-abcd:1', value: '{bad' }, { key: 'a:langin:u-mine-abcd:3', value: { task: 'nope', data: {} } }];
    check('langMerged', name, () => [acc.record, acc.data, rows, { peers: [cl(D0)] }], { post: m => { for (const l of m.rec.log || []) l.t = 0; for (const t of m.rec.tasks || []) if (t.doneAt) t.doneAt = 'x'; m.rec.updated = 'x'; return m; } });   // merged() stamps the device's clock
  }
  // a language package: one language of the course, packaged and checked against the course without it
  for (const code of langs) {
    const without = cl(D0); without.course.languages = langs.filter(c => c !== code); delete without.langs[code];
    if (without.world) without.world.languages = without.world.languages.filter(l => l.code !== code);
    const phenText = input(path.join(LIB, '_phenomena', code + '.json'), textOf(path.join(LIB, '_phenomena', code + '.json')));
    if (phenText === null) { stat('checkLangPackage').diff++; failures.push(`${name} ${code}: its phenomena file is missing from the inputs (library/languages/_phenomena/${code}.json)`); continue; }   // P1-R2-08
    const phen = JSON.parse(phenText);
    const pkg = { format: 'noema.langpack/v1', code, course: D0.course.id, name: D0.langs[code].language.name || code, language: D0.langs[code].language, lexicon: D0.langs[code].lexicon, grammar: D0.langs[code].grammar, bank: D0.langs[code].bank,
      phenomena: phen, typology: (D0.world?.languages || []).find(l => l.code === code), checks: { validator: { errors: 0 } }, flag: '🏳', built: '2026-12-24', seeAlso: Object.fromEntries(langs.filter(c => c !== code).slice(0, 1).map(c => [c, { [Object.keys(D0.langs[c].grammar)[0]]: [{ lang: code, fn: Object.keys(D0.langs[c].grammar)[0], note: 'one line' }] }])) };
    check('checkLangPackage', `${name} ${code}`, () => [cl(without), cl(pkg), { peers: [cl(D0)] }]);
    check('checkLangPackage', `${name} ${code} max 3`, () => [cl(without), cl(pkg), { max: 3 }]);
    const bad = cl(pkg); bad.format = 'x'; bad.course = 'other'; bad.facades = { el: { 'zz:a/b': { t: '', src: 'q' } }, 'bad locale': 1 }; bad.checks = {};
    check('checkLangPackage', `${name} ${code} wrong head`, () => [cl(without), bad]);
    const bad2 = cl(pkg); bad2.language = { ...bad2.language, dir: 'up', typology: 'odd' }; delete bad2.lexicon[Object.keys(bad2.lexicon)[0]]; bad2.lexicon.zz = {}; bad2.phenomena = { ...phen, phenomena: phen.phenomena.slice(0, 3).concat([{ id: 'p', area: 'x', typology: [{ feature: 'nope', value: 1 }] }]) }; bad2.seeAlso = { zz: {} };
    check('checkLangPackage', `${name} ${code} wrong body`, () => [cl(without), bad2]);
    check('checkLangPackage', `${name} ${code} not an object`, () => [cl(without), null]);
    check('checkLangPackage', `${name} ${code} again`, () => [cl(D0), cl(pkg)]);
    check('langApplyPackage', `${name} ${code}`, () => [cl(without), cl(pkg)]);
    check('langApplyPackage', `${name} ${code} a course language`, () => [cl(D0), cl(pkg)]);
    check('langApplyPackage', `${name} ${code} no language`, () => [cl(without), { code }]);
  }
}
SEC = '-';
function C0of(C, w) { return C[w]; }
/** n items of a list drawn with a seed, in every mode (the P8 answers copy the whole course: a sample is enough). */
function pick(arr, n, seed) { const r = rngOf(seed), out = arr.slice(); for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; } return out.slice(0, n); }


/* the exercise types the runtime makes (validate-rules.ts IMPLEMENTED_TYPES, read by tools/lang_phenomena.py): the core's own,
   the registered generators (GEN) and the vocabulary lane's — the same set as the old runtime makes */
{
  const tools = path.join(ROOT, 'build', 'noema-tools.cjs');
  const [r] = JSON.parse(execFileSync(process.execPath, [tools, 'batch'], { input: JSON.stringify([['lang.exerciseTypes']]) }).toString());
  const made = [...new Set([...CORE_TYPES, ...Object.keys(OLD.GEN), 'learn_batch', 'recognize'])].sort();
  const notAllowed = r.value.implemented.filter(t => !r.value.allowed.includes(t)), d = diff(made, r.value.implemented);
  if (d || notAllowed.length) { stat('(IMPLEMENTED_TYPES)').diff++; failures.push(`IMPLEMENTED_TYPES (validate-rules.ts) ≠ the old runtime's types ${d || ''}${notAllowed.length ? ' · not allowed: ' + notAllowed.join(', ') : ''}`); }
}

/* the report */
const rows = Object.entries(stats).sort((a, b) => a[0].localeCompare(b[0]));
const ported = rows, pending = rows.filter(([, s]) => s.pending);
const calls = ported.reduce((n, [, s]) => n + s.calls, 0), bad = ported.reduce((n, [, s]) => n + s.diff, 0);
if (VERBOSE) for (const [fn, s] of rows) console.log(`  ${fn.padEnd(22)} ${String(s.calls).padStart(6)} calls · ${s.same} same${s.diff ? ` · ${s.diff} DIFFERENT` : ''}${s.pending ? ` · ${s.pending} differ (pending)` : ''}`);
const untested = Object.keys(NEW).filter(k => typeof NEW[k] === 'function' && !stats[k]);
console.log(`lang golden: ${ported.length} functions, ${calls} calls on ${COURSES.length} courses${PARITY ? ` — against engine/langcore.js: ${bad ? `${bad} DIFFERENT` : 'all the same'}` : ''}`);
for (const x of intendedSeen) if (PARITY) console.log(`  intended (a documented change of the port): ${x}`);
for (const [fn, s] of pending) console.log(`  pending (${PENDING[fn] || '?'}): ${fn} — ${s.pending} of ${s.calls} calls differ (they wait on a section), the other ${s.calls - s.pending} agree`);
if (untested.length) console.log(`  not called by the harness: ${untested.join(', ')}`);
if (PARITY) console.log('  still in engine/langcore.js only: ' + (Object.entries(todo).filter(([, ns]) => ns.length).map(([sec, ns]) => `${sec} ${ns.length}`).join(' · ') || 'nothing'));
if (VERBOSE) for (const [sec, ns] of Object.entries(todo)) if (ns.length) console.log(`    ${sec}: ${ns.join(', ')}`);
for (const s of surface) console.log('  ✗ surface: ' + s);
for (const f of failures) console.log('  ✗ ' + f);
let goldenBad = 0;
if (RECORD) {
  if (bad || surface.length || untested.length) console.log('  ✗ not recorded: the runtimes differ');
  else {
    const { changedFns, inputsChanged } = compareGolden({ evenIfInputsDiffer: true });   // what this recording accepts as the new reference: said before it is written
    console.log(`  --record because: ${BECAUSE}`);
    for (const x of inputsChanged) console.log(`  ⚠ ${x.section}: ${x.files.length} input file(s) changed (${x.files.slice(0, 3).join(', ')}${x.files.length > 3 ? ', …' : ''}) — its answers compared with the old fixtures all the same`);
    console.log(changedFns.length ? `  ⚠ the answers of ${changedFns.length} function(s) change in the fixtures: ${changedFns.slice(0, 40).join(', ')}${changedFns.length > 40 ? ', …' : ''}` : '  the answers are the same as the fixtures\'');
    recordGolden(changedFns, inputsChanged);
  }
} else if (!FULL) {
  const { problems, notes } = compareGolden();
  goldenBad = problems.length;
  for (const n of notes) console.log('  ⚠ ' + n);
  console.log(`  golden fixtures (tests/fixtures/lang-golden, frozen inputs): ${problems.length ? `${problems.length} DIFFERENT` : `${[...runs.keys()].length} of ${[...runs.keys()].length} sections the same`}`);
  for (const p of problems.slice(0, 25)) console.log('  ✗ ' + p);
}
process.exit(bad || surface.length || untested.length || goldenBad ? 1 : 0);
