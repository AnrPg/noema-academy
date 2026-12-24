/* noema-academy — code@1, the coding activity (docs/INTERACTIVE_CODE.md, docs/adr/052-code-activities.md): the learner writes real code
   in a language, runs it, and hidden tests grade it. One pure check of an item in its pack form (make_pack.py puts the files inline),
   shared by the app, the connector and the tools. No user-visible text: these are messages for the author. */
import { has, isNum, isObj, isStr, qv, type Obj } from '../util.ts';
import { KEY_RE, PY_BASE, PY_EXTRAS, PY_IMPORTS, PY_PACKAGES_MAX } from './rules.ts';
import { readyServerLanguage, SERVER_LANGUAGES_READY } from '../../../../contracts/code-runner.ts';

export const CODE = 'code@1';
/** the languages of code@1 and the file extensions each takes (the entry's first) */
export const CODE_LANGS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  python: ['.py', '.txt', '.csv', '.json'],
  javascript: ['.js', '.txt', '.csv', '.json'],
  typescript: ['.ts', '.js', '.txt', '.csv', '.json'],
  sql: ['.sql'],
});
/** the languages of code@1 that run on our server (docs/INTERACTIVE_CODE.md "The server runner: the screens"): the server
    languages of RUN_LANGUAGES whose image is built (SERVER_LANGUAGES_READY), each with its code files' extensions (the entry's
    first) and the data files .txt .csv .json. Such an item needs a connection: "requiresNetwork": true. Its tests are output tests
    (what the program prints for an input, and its exit code when asked), one run on our server per distinct input. */
export const CODE_SERVER_LANGS: Readonly<Record<string, readonly string[]>> = Object.freeze(
  Object.fromEntries(
    SERVER_LANGUAGES_READY.map(id => {
      const l = readyServerLanguage(id);
      const entry = l?.entry ?? '';
      const first = entry.slice(entry.lastIndexOf('.'));
      return [id, [...new Set([first, ...(l?.exts ?? []), '.txt', '.csv', '.json'])]];
    }),
  ),
);
/** the distinct inputs (a test's stdin) a server item's tests may have: each is one run on our server, and a learner has 30 runs
    in 10 minutes */
export const SERVER_INPUTS_MAX = 5;
/** the engines a sql item may name (DuckDB and PGlite come with the code workshop, docs/INTERACTIVE_CODE.md §1) */
export const SQL_ENGINES: readonly string[] = ['sqlite'];
export const CODE_FILE_RE = /^[A-Za-z][A-Za-z0-9_-]{0,40}\.[A-Za-z]{1,5}$/;
export const CODE_LIM = Object.freeze({
  files: 8,
  fileBytes: 32 * 1024,
  totalBytes: 48 * 1024,
  tests: 40,
  /** everything one run carries (files, setup, sql.setup, stdin, tests): a Python job travels in one py:step message of
      py-module@1's runner, which takes at most 64 KB (docs/INTERACTIVE_CODE.md §2); the other languages keep the same limit */
  jobBytes: 56 * 1024,
  testCode: 8 * 1024,
  /** the most an output test's expected "output" may hold, in bytes */
  output: 16 * 1024,
  /** what a JavaScript, TypeScript or SQL run keeps of its output (stdout and stderr together), in characters (grade.ts OUT_MAX);
   * a Python run's output is cut to fit the runner's reply (docs/INTERACTIVE_CODE.md §6). The runners cut and say so. */
  outputChars: 16 * 1024,
  /** an output test's regular expression ("match": "regex"), in characters */
  regex: 500,
  stdin: 16 * 1024,
  rows: 500,
  time: [500, 10000] as const,
  timeDefault: 5000,
});
/** how an output test compares what the program printed with "output" */
export const MATCHES: readonly string[] = ['exact', 'trim', 'lines', 'contains', 'regex'];
const TEST_KEYS = ['label', 'weight', 'hidden', 'code', 'stdin', 'output', 'match', 'rows', 'columns', 'ordered', 'query', 'exitCode'];

const bytes = (t: string): number => new TextEncoder().encode(t).length;
const ext = (n: string): string => n.slice(n.lastIndexOf('.'));

/** the language of an item, or null */
export const codeLanguage = (a: unknown): string | null =>
  isObj(a) && typeof a.language === 'string' && (has(CODE_LANGS, a.language) || has(CODE_SERVER_LANGS, a.language)) ? a.language : null;
/** a language of code@1 that runs on our server */
export const onServer = (lang: string): boolean => has(CODE_SERVER_LANGS, lang);

/** the entry file's name: the last part of entry (activities/<id>/main.py → main.py) */
export const codeEntry = (a: Obj): string => (typeof a.entry === 'string' ? a.entry.slice(a.entry.lastIndexOf('/') + 1) : '');

/** why an output test's regular expression could take too long on the learner's output, or null when it looks safe. The runners
    match the pattern off the page under the job's time budget (a slow pattern is a timeout, docs/INTERACTIVE_CODE.md §3), so this
    is a lint, not the guard: it refuses the patterns that are slow by construction. A group repeated more than once (*, +, {n,},
    {n,m} with m ≥ 2, {n} with n ≥ 2) that holds a variable repetition (*, +, ?, {n,}, {n,m}), such as (a+)+, (\w*)*, (.*a){12} or
    (\d+,)*, is refused, and so is one that holds an alternation whose branches are not plain texts with different first letters,
    such as (a|a)* or (\d|x)+ ((ab|cd)+ is fine). A back-reference is refused too. The rule refuses some patterns that would be fast. */
export function riskyRegex(src: string): string | null {
  if (src.length > CODE_LIM.regex) return `a regular expression of at most ${CODE_LIM.regex} characters`;
  const NEST = 'a repeated group that repeats inside, such as (a+)+ or (.*a){12}, can take very long: rewrite it without the nesting';
  const ALT = 'a repeated group with alternatives that can match the same text, such as (a|a)* or (\\d|x)+, can take very long: rewrite it';
  /** an open group: where its text starts, whether something inside repeats a variable number of times, whether it holds an
      alternation that is risky when repeated, and where its own | are */
  interface G {
    start: number;
    vary: boolean;
    alt: boolean;
    bars: number[];
  }
  const groups: G[] = [];
  let closed: G | null = null; // the group that closed just before i
  /** the quantifier at i: its length, whether it varies (matches a variable number of times) and whether it repeats (more than once) */
  const quant = (i: number): { len: number; vary: boolean; rep: boolean } | null => {
    const c = src[i];
    if (c === '*' || c === '+') return { len: 1, vary: true, rep: true };
    if (c === '?') return { len: 1, vary: true, rep: false };
    if (c !== '{') return null;
    const m = /^\{(\d+)(,(\d*))?\}/.exec(src.slice(i, i + 24));
    if (!m) return null;
    const lo = Number(m[1]),
      hi = m[2] == null ? lo : m[3] === '' ? Infinity : Number(m[3]);
    return { len: m[0].length, vary: hi !== lo, rep: hi >= 2 };
  };
  /** the alternation of a group's text is safe to repeat: every branch a plain text, their first letters all different */
  const plainAlt = (g: G, end: number): boolean => {
    const cuts = [g.start, ...g.bars.map(b => b + 1)];
    const branches = cuts.map((c, k) => src.slice(c, k < g.bars.length ? g.bars[k] : end));
    const firsts = new Set<string>();
    for (const b of branches) {
      if (!b || /[\\[\](){}.*+?|^$]/.test(b)) return false;
      const f = b[0] as string;
      if (firsts.has(f)) return false;
      firsts.add(f);
    }
    return true;
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    const q = quant(i);
    if (q) {
      if (closed && q.rep) {
        if (closed.vary) return NEST;
        if (closed.alt) return ALT;
      }
      if (q.vary && groups.length) (groups[groups.length - 1] as G).vary = true;
      i += q.len - 1;
      if (src[i + 1] === '?') i++; // a lazy quantifier (*?, +?, {n,m}?)
      closed = null;
      continue;
    }
    closed = null;
    if (c === '\\') {
      if (/[1-9k]/.test(src[i + 1] ?? '')) return 'no back-references (\\1, \\k<name>) in an output test';
      i++;
    } else if (c === '[') {
      for (i++; i < src.length && src[i] !== ']'; i++) if (src[i] === '\\') i++;
    } else if (c === '(') {
      let start = i + 1;
      if (src[i + 1] === '?') {
        // (?: (?= (?! (?<= (?<! (?<name>
        const m = /^\(\?(?::|=|!|<=|<!|<[A-Za-z_$][\w$]*>)/.exec(src.slice(i, i + 40));
        start = i + (m ? m[0].length : 2);
      }
      groups.push({ start, vary: false, alt: false, bars: [] });
      i = start - 1;
    } else if (c === '|') {
      const g = groups[groups.length - 1];
      if (g) g.bars.push(i);
    } else if (c === ')') {
      const g = groups.pop();
      if (!g) continue;
      if (g.bars.length && !plainAlt(g, i)) g.alt = true;
      const outer = groups[groups.length - 1];
      if (outer) {
        // what repeats inside a group repeats inside every group around it
        if (g.vary) outer.vary = true;
        if (g.alt) outer.alt = true;
      }
      closed = g;
    }
  }
  return null;
}

/** the top-level modules a Python text imports (import a.b, c as d · from a.b import c; relative imports left out) */
export function pyImports(src: string): string[] {
  const out = new Set<string>();
  for (const m of src.matchAll(/^[ \t]*(?:from[ \t]+([A-Za-z_][\w.]*)[ \t]+import\b|import[ \t]+([^\n#;]+))/gm)) {
    if (m[1]) out.add(m[1].split('.')[0] as string);
    else
      for (const part of (m[2] ?? '').replace(/[()\\]/g, ' ').split(','))
        if (/^\s*[A-Za-z_]/.test(part)) out.add(part.trim().split(/[\s.]/)[0] as string);
  }
  return [...out].filter(Boolean);
}

/** the package of the scientific set (PY_BASE, PY_EXTRAS) a top-level module belongs to, or null (the standard library, the item's
    own modules) */
const PY_MODULE_PACKAGE: ReadonlyMap<string, string> = new Map(
  [...PY_BASE, ...PY_EXTRAS].flatMap(p => (PY_IMPORTS[p] ?? [p.replace(/-/g, '_')]).map(m => [m.split('.')[0] as string, p] as const)),
);

/** the imports of a Python item's code (starter files, model answer, setup, test code) that need a package "packages" does not list */
function checkPyImports(a: Obj, files: Obj | null): string[] {
  const E: string[] = [];
  const listed = new Set(Array.isArray(a.packages) ? a.packages.filter(isStr) : []);
  const own = new Set(
    Object.keys(files ?? {})
      .filter(n => n.endsWith('.py'))
      .map(n => n.slice(0, -3)),
  );
  const seen = new Set<string>();
  const look = (where: string, src: unknown): void => {
    if (typeof src !== 'string') return;
    for (const mod of pyImports(src)) {
      const pkg = PY_MODULE_PACKAGE.get(mod);
      if (!pkg || listed.has(pkg) || own.has(mod) || seen.has(where + '\0' + mod)) continue;
      seen.add(where + '\0' + mod);
      E.push(`${where} imports ${mod}: list ${pkg} in "packages"`);
    }
  };
  for (const [n, v] of Object.entries(files ?? {})) if (n.endsWith('.py')) look(`files: ${n}`, v);
  if (isObj(a.solution)) for (const [n, v] of Object.entries(a.solution)) if (n.endsWith('.py')) look(`solution: ${n}`, v);
  look('setup', a.setup);
  if (Array.isArray(a.tests))
    a.tests.forEach((t, i) => {
      look(`tests[${i}].code`, isObj(t) ? t.code : null);
    });
  return E;
}

/** the problems of one test of a code@1 item */
function checkTest(t: unknown, i: number, lang: string, tables: Obj, labels: Set<string>): string[] {
  const w = `tests[${i}]`,
    E: string[] = [];
  if (!isObj(t)) return [`${w} must be an object {label, code} or {label, output} (sql: {label, rows} or {label, query})`];
  for (const k of Object.keys(t)) if (!TEST_KEYS.includes(k)) E.push(`${w}: unknown field ${qv(k)}`);
  if (!(typeof t.label === 'string' && KEY_RE.test(t.label))) E.push(`${w}.label must be a key of the activity's string tables`);
  else {
    if (labels.has(t.label)) E.push(`${w}.label ${t.label} is used by another test`);
    labels.add(t.label);
    const miss = Object.keys(tables)
      .filter(l => !(isObj(tables[l]) && has(tables[l], t.label as string)))
      .sort();
    if (miss.length) E.push(`${w}.label: the string ${t.label} is missing in strings.${miss.join(', strings.')}`);
  }
  if (t.weight != null && !(isNum(t.weight) && t.weight > 0 && t.weight <= 100)) E.push(`${w}.weight must be a number in (0, 100]`);
  if (t.hidden != null && typeof t.hidden !== 'boolean') E.push(`${w}.hidden must be true or false`);
  const small = (k: string, max: number): void => {
    const v = t[k];
    if (v != null && !(typeof v === 'string' && bytes(v) <= max)) E.push(`${w}.${k} must be a text of at most ${max} bytes`);
  };
  if (lang === 'sql') {
    const kinds = ['rows', 'query'].filter(k => t[k] != null);
    if (kinds.length !== 1) E.push(`${w}: a sql test has exactly one of rows (the result expected) or query (a check that returns true)`);
    for (const k of ['code', 'output', 'stdin', 'match']) if (t[k] != null) E.push(`${w}.${k}: not for a sql test`);
    if (t.rows != null) {
      const ok =
        Array.isArray(t.rows) &&
        t.rows.length <= CODE_LIM.rows &&
        t.rows.every(r => Array.isArray(r) && r.every(v => v === null || typeof v === 'string' || isNum(v)));
      if (!ok) E.push(`${w}.rows must be a list (at most ${CODE_LIM.rows}) of rows, each a list of texts, numbers or null`);
      if (t.columns != null && !(Array.isArray(t.columns) && t.columns.every(isStr))) E.push(`${w}.columns must be a list of column names`);
      if (t.ordered != null && typeof t.ordered !== 'boolean') E.push(`${w}.ordered must be true or false`);
    } else if (t.columns != null || t.ordered != null) E.push(`${w}: columns and ordered go with rows`);
    small('query', CODE_LIM.testCode);
    if (t.query != null && !isStr(t.query)) E.push(`${w}.query must not be empty`);
    return E;
  }
  for (const k of ['rows', 'columns', 'ordered', 'query']) if (t[k] != null) E.push(`${w}.${k}: only for a sql test`);
  if (onServer(lang)) {
    // our server runs the program as a whole: a test is what it prints for an input, and its exit code when asked
    if (t.code != null) E.push(`${w}.code: a ${lang} test is an output test (output, and exitCode when it matters)`);
    if (t.output == null && t.exitCode == null) E.push(`${w}: a ${lang} test has output (what the program prints) or exitCode`);
    if (t.exitCode != null && !(Number.isInteger(t.exitCode) && (t.exitCode as number) >= 0 && (t.exitCode as number) <= 255))
      E.push(`${w}.exitCode must be a whole number 0–255`);
    small('output', CODE_LIM.output);
    small('stdin', CODE_LIM.stdin);
    if (t.output == null && t.match != null) E.push(`${w}: match goes with output`);
    if (t.match != null && !(typeof t.match === 'string' && MATCHES.includes(t.match)))
      E.push(`${w}.match is one of ${MATCHES.join(', ')}`);
    if (t.match === 'regex' && typeof t.output === 'string') {
      let ok = true;
      try {
        new RegExp(t.output);
      } catch {
        ok = false;
        E.push(`${w}.output is not a valid regular expression`);
      }
      if (ok) {
        const why = riskyRegex(t.output);
        if (why) E.push(`${w}.output: ${why}`);
      }
    }
    return E;
  }
  if (t.exitCode != null) E.push(`${w}.exitCode: only for a test of a language our server runs`);
  const kinds = ['code', 'output'].filter(k => t[k] != null);
  if (kinds.length !== 1)
    E.push(
      `${w}: a test has exactly one of code (run after the learner's code; it passes when nothing fails) or output (what the program prints)`,
    );
  small('code', CODE_LIM.testCode);
  if (t.code != null && !isStr(t.code)) E.push(`${w}.code must not be empty`);
  small('output', CODE_LIM.output);
  small('stdin', CODE_LIM.stdin);
  if (t.output == null && (t.stdin != null || t.match != null)) E.push(`${w}: stdin and match go with output`);
  if (t.match != null && !(typeof t.match === 'string' && MATCHES.includes(t.match))) E.push(`${w}.match is one of ${MATCHES.join(', ')}`);
  if (t.match === 'regex' && typeof t.output === 'string') {
    let ok = true;
    try {
      new RegExp(t.output);
    } catch {
      ok = false;
      E.push(`${w}.output is not a valid regular expression`);
    }
    if (ok) {
      const why = riskyRegex(t.output);
      if (why) E.push(`${w}.output: ${why}`);
    }
  }
  return E;
}

/** checkCodeItem(item) → the problems of a code@1 item in its pack form */
export function checkCodeItem(a: Obj): string[] {
  const E: string[] = [];
  const lang = codeLanguage(a);
  if (!lang) {
    E.push(`language must be one of ${[...Object.keys(CODE_LANGS), ...Object.keys(CODE_SERVER_LANGS)].join(', ')}`);
    return E;
  }
  const exts = CODE_LANGS[lang] ?? CODE_SERVER_LANGS[lang] ?? [];
  const entry = codeEntry(a);
  const files = isObj(a.files) ? a.files : null;
  if (!files) E.push('files must be {name: text}: the starter files the learner edits (make_pack.py puts them inline)');
  else {
    const names = Object.keys(files);
    if (names.length < 1 || names.length > CODE_LIM.files) E.push(`files: 1–${CODE_LIM.files} files`);
    let total = 0;
    for (const n of names) {
      const v = files[n];
      if (!CODE_FILE_RE.test(n)) E.push(`files: ${qv(n)} is not a file name (a letter, then letters, digits, _ or -, then .ext)`);
      else if (!exts.includes(ext(n))) E.push(`files: ${n}: a ${lang} item takes ${exts.join(', ')} files`);
      if (typeof v !== 'string') E.push(`files: ${n} must be a text`);
      else {
        const b = bytes(v);
        total += b;
        if (b > CODE_LIM.fileBytes) E.push(`files: ${n} is over ${CODE_LIM.fileBytes / 1024} KB`);
      }
    }
    if (total > CODE_LIM.totalBytes) E.push(`files: together over ${CODE_LIM.totalBytes / 1024} KB`);
    if (!entry || !has(files, entry)) E.push(`entry must name one of the files (${names.join(', ')})`);
    else if (ext(entry) !== exts[0]) E.push(`entry ${entry} must be a ${exts[0]} file`);
    if (a.readonly != null) {
      if (!(Array.isArray(a.readonly) && a.readonly.every(n => typeof n === 'string' && has(files, n))))
        E.push('readonly must list files of the item (the learner reads them but cannot change them)');
      else if (a.readonly.includes(entry)) E.push('readonly: the entry is the file the learner writes');
    }
    if (a.solution != null) {
      if (!isObj(a.solution) || !Object.entries(a.solution).every(([n, v]) => has(files, n) && typeof v === 'string'))
        E.push('solution must be {name: text} for files of the item (the model answer the tests are checked against)');
    }
  }
  const tables = isObj(a.strings) ? a.strings : {};
  if (!Array.isArray(a.tests) || a.tests.length < 1 || a.tests.length > CODE_LIM.tests)
    E.push(`tests must be a list of 1–${CODE_LIM.tests} tests (they grade the learner's code)`);
  else {
    const labels = new Set<string>();
    a.tests.forEach((t, i) => E.push(...checkTest(t, i, lang, tables, labels)));
    if (a.tests.every(t => isObj(t) && t.hidden === true))
      E.push('tests: at least one test is visible (hidden: false), so the learner sees what is asked');
  }
  if (onServer(lang)) {
    // our server: online only, its own limits, one run per distinct input
    if (a.requiresNetwork !== true) E.push(`a ${lang} item runs on our server: set "requiresNetwork": true`);
    if (a.setup != null) E.push(`setup: not for a ${lang} item (our server runs the program as it is)`);
    if (a.timeMs != null)
      E.push(`timeMs: not for a ${lang} item (our server's limits apply: docs/INTERACTIVE_CODE.md "The server runner")`);
    if (Array.isArray(a.tests)) {
      const inputs = new Set(a.tests.map(t => (isObj(t) && typeof t.stdin === 'string' ? t.stdin : '')));
      if (inputs.size > SERVER_INPUTS_MAX)
        E.push(`tests: at most ${SERVER_INPUTS_MAX} different inputs (stdin) for a ${lang} item: each is one run on our server`);
    }
  }
  if (a.setup != null && !(typeof a.setup === 'string' && bytes(a.setup) <= CODE_LIM.testCode))
    E.push(`setup must be a text of at most ${CODE_LIM.testCode} bytes (code run before every test)`);
  if (lang === 'sql') {
    const q = isObj(a.sql) ? a.sql : null;
    if (!q) E.push('sql must be {engine: "sqlite", setup?: the tables and rows every run starts from}');
    else {
      if (!SQL_ENGINES.includes(String(q.engine))) E.push(`sql.engine must be one of ${SQL_ENGINES.join(', ')}`);
      if (q.setup != null && !(typeof q.setup === 'string' && bytes(q.setup) <= CODE_LIM.fileBytes))
        E.push(`sql.setup must be a text of at most ${CODE_LIM.fileBytes / 1024} KB`);
    }
    if (a.stdin != null) E.push('stdin: not for a sql item');
    if (a.setup != null) E.push('setup: a sql item puts it in sql.setup');
  } else if (a.sql != null) E.push('sql: only for a sql item');
  if (a.stdin != null && !(typeof a.stdin === 'string' && bytes(a.stdin) <= CODE_LIM.stdin))
    E.push(`stdin must be a text of at most ${CODE_LIM.stdin} bytes (what Run gives the program to read)`);
  if (
    a.timeMs != null &&
    !(Number.isInteger(a.timeMs) && (a.timeMs as number) >= CODE_LIM.time[0] && (a.timeMs as number) <= CODE_LIM.time[1])
  )
    E.push(
      `timeMs is a whole number ${CODE_LIM.time[0]}–${CODE_LIM.time[1]} (in ms: the time Run, and each Python test, may take; a JavaScript, TypeScript or SQL test run shares one budget)`,
    );
  if (a.packages != null) {
    const allowed: readonly string[] = [...PY_BASE, ...PY_EXTRAS];
    if (lang !== 'python') E.push('packages: only for a python item');
    else if (!(
      Array.isArray(a.packages) &&
      a.packages.length <= PY_PACKAGES_MAX &&
      a.packages.every(x => typeof x === 'string' && allowed.includes(x))
    ))
      E.push(`packages must be some of ${allowed.join(', ')}`);
    else if (a.packages.some(x => (PY_EXTRAS as readonly string[]).includes(x as string)) && a.requiresNetwork !== true)
      E.push('an extra package is downloaded the first time: set "requiresNetwork": true');
  }
  if (lang === 'python') E.push(...checkPyImports(a, files));
  for (const k of ['title', 'task']) {
    const v = a[k];
    if (v != null && !(typeof v === 'string' && KEY_RE.test(v))) E.push(`${k} must be a key of the activity's string tables`);
    else if (typeof v === 'string') {
      const miss = Object.keys(tables).filter(l => !(isObj(tables[l]) && has(tables[l], v)));
      if (miss.length) E.push(`${k}: the string ${v} is missing in strings.${miss.sort().join(', strings.')}`);
    }
  }
  if (a.task == null) E.push('task is required: the key of the text that says what to write');
  try {
    const job = JSON.stringify([a.files, a.setup, isObj(a.sql) ? a.sql.setup : null, a.stdin, a.tests]);
    if (bytes(job) > CODE_LIM.jobBytes)
      E.push(
        `the files, setup, sql.setup, stdin and tests together are over ${CODE_LIM.jobBytes / 1024} KB (a Python run travels in one 64 KB message)`,
      );
  } catch {
    E.push('the files, setup, sql.setup, stdin and tests must be plain JSON values');
  }
  return E;
}
