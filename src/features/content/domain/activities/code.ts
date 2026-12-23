/* noema-lite — code@1, the coding activity (docs/INTERACTIVE_CODE.md, docs/adr/052-code-activities.md): the learner writes real code
   in a language, runs it, and hidden tests grade it. One pure check of an item in its pack form (make_pack.py puts the files inline),
   shared by the app, the connector and the tools. No user-visible text: these are messages for the author. */
import { has, isNum, isObj, isStr, qv, type Obj } from '../util.ts';
import { KEY_RE, PY_BASE, PY_EXTRAS, PY_PACKAGES_MAX } from './rules.ts';

export const CODE = 'code@1';
/** the languages of code@1 and the file extensions each takes (the entry's first) */
export const CODE_LANGS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  python: ['.py', '.txt', '.csv', '.json'],
  javascript: ['.js', '.txt', '.csv', '.json'],
  typescript: ['.ts', '.js', '.txt', '.csv', '.json'],
  sql: ['.sql'],
});
/** the engines a sql item may name (DuckDB and PGlite come with the code workshop, docs/INTERACTIVE_CODE.md §1) */
export const SQL_ENGINES: readonly string[] = ['sqlite'];
export const CODE_FILE_RE = /^[A-Za-z][A-Za-z0-9_-]{0,40}\.[a-z]{1,5}$/;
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
const TEST_KEYS = ['label', 'weight', 'hidden', 'code', 'stdin', 'output', 'match', 'rows', 'columns', 'ordered', 'query'];

const bytes = (t: string): number => new TextEncoder().encode(t).length;
const ext = (n: string): string => n.slice(n.lastIndexOf('.'));

/** the language of an item, or null */
export const codeLanguage = (a: unknown): string | null =>
  isObj(a) && typeof a.language === 'string' && has(CODE_LANGS, a.language) ? a.language : null;

/** the entry file's name: the last part of entry (activities/<id>/main.py → main.py) */
export const codeEntry = (a: Obj): string => (typeof a.entry === 'string' ? a.entry.slice(a.entry.lastIndexOf('/') + 1) : '');

/** why an output test's regular expression could take too long on the learner's output, or null when it is safe. The pattern
    runs on the page against up to CODE_LIM.outputChars of output; a repeated group that repeats inside ("star height" above
    one, such as (a+)+, (\w*)* or (\d+,)*) can take exponential time, and so can a back-reference. The rule is the usual safe-regex
    one: it refuses some patterns that would be fast, never lets through a nested repetition. */
export function riskyRegex(src: string): string | null {
  if (src.length > CODE_LIM.regex) return `a regular expression of at most ${CODE_LIM.regex} characters`;
  const groups: boolean[] = []; // per open group: does it repeat something inside?
  let inner = false; // the last closed group repeated something inside
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    const quant = c === '*' || c === '+' || (c === '{' && /^\{\d+,\d*\}/.test(src.slice(i, i + 24)));
    if (quant && inner) return 'a repeated group that repeats inside, such as (a+)+, can freeze the page: rewrite it without the nesting';
    inner = false;
    if (c === '\\') {
      if (/[1-9k]/.test(src[i + 1] ?? '')) return 'no back-references (\\1, \\k<name>) in an output test';
      i++;
    } else if (c === '[') {
      for (i++; i < src.length && src[i] !== ']'; i++) if (src[i] === '\\') i++;
    } else if (c === '(') groups.push(false);
    else if (c === ')') inner = groups.pop() === true;
    else if (quant && groups.length) groups[groups.length - 1] = true;
    if (c === ')' && inner && groups.length) groups[groups.length - 1] = true;
  }
  return null;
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
    E.push(`language must be one of ${Object.keys(CODE_LANGS).join(', ')}`);
    return E;
  }
  const exts = CODE_LANGS[lang] ?? [];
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
