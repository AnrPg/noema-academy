/**
 * The checks of the language courses were written in Python (tools/validate_lang.py, langlib.py, lang_script.py) and keep
 * their exact words and verdicts here: these helpers read untyped JSON with Python's meaning — truthiness, `x or []`,
 * `str()` and `repr()` in messages, sorting by code point, lengths in code points, `\b` around words of any script.
 * Pure: no I/O.
 */

export type Obj = Readonly<Record<string, unknown>>;

export const isObj = (v: unknown): v is Obj => v !== null && typeof v === 'object' && !Array.isArray(v);
export const isStr = (v: unknown): v is string => typeof v === 'string';
/** Python's `isinstance(v, int)`: a whole number, or a boolean (a bool is an int in Python) */
export const isPyInt = (v: unknown): boolean => typeof v === 'boolean' || (typeof v === 'number' && Number.isInteger(v));
/** Python's `isinstance(v, (int, float)) and not isinstance(v, bool)` */
export const isPyNum = (v: unknown): v is number => typeof v === 'number';

/** Python's truth value of a JSON value: None, False, 0, '', [] and {} are false */
export function truthy(v: unknown): boolean {
  if (v === null || v === undefined || v === false || v === 0 || v === '') return false;
  if (Array.isArray(v)) return v.length > 0;
  if (isObj(v)) return Object.keys(v).length > 0;
  return true;
}

/** `o.get(k)` of a dict (undefined for anything that is not one) */
export const get = (o: unknown, k: string): unknown => (isObj(o) && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
/** `k in o` for a dict */
export const hasKey = (o: unknown, k: string): boolean => isObj(o) && Object.prototype.hasOwnProperty.call(o, k);
/** `o.get(k) or []` as a list (a value that is not a list iterates as nothing) */
export const arr = (v: unknown): readonly unknown[] => (Array.isArray(v) ? v : []);
/** `o.get(k) or {}` as a dict */
export const dict = (v: unknown): Obj => (isObj(v) ? v : {});
/** the dicts of a list (Python would stop at anything else) */
export const dicts = (v: unknown): Obj[] => arr(v).filter(isObj);
/** the keys of a dict, or the items of a list (Python iterates both) */
export const iter = (v: unknown): unknown[] => (Array.isArray(v) ? (v as unknown[]).slice() : isObj(v) ? Object.keys(v) : []);
/** Python's `str.strip()` is not empty */
export const filled = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

/** Python's repr() of a JSON value */
export function pyRepr(v: unknown): string {
  if (v === null || v === undefined) return 'None';
  if (v === true) return 'True';
  if (v === false) return 'False';
  if (typeof v === 'string') {
    const q = v.includes("'") && !v.includes('"') ? '"' : "'";
    let out = '';
    for (const ch of v) {
      if (ch === '\\') out += '\\\\';
      else if (ch === q) out += '\\' + q;
      else if (ch === '\n') out += '\\n';
      else if (ch === '\r') out += '\\r';
      else if (ch === '\t') out += '\\t';
      else out += ch;
    }
    return q + out + q;
  }
  if (typeof v === 'number') return String(v);
  if (Array.isArray(v)) return `[${v.map(pyRepr).join(', ')}]`;
  if (isObj(v))
    return `{${Object.entries(v)
      .map(([k, x]) => `${pyRepr(k)}: ${pyRepr(x)}`)
      .join(', ')}}`;
  return typeof v === 'bigint' || typeof v === 'symbol' ? v.toString() : 'None';
}

/** Python's str() of a JSON value (an f-string's `{v}`) */
export const pyStr = (v: unknown): string => (typeof v === 'string' ? v : pyRepr(v));

/** Python's == between JSON values (True == 1, lists and dicts by content) */
export function pyEq(a: unknown, b: unknown): boolean {
  const num = (x: unknown): x is number | boolean => typeof x === 'number' || typeof x === 'boolean';
  if (num(a) && num(b)) return Number(a) === Number(b);
  if ((a === null || a === undefined) && (b === null || b === undefined)) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => pyEq(x, b[i]));
  if (isObj(a) && isObj(b)) {
    const ka = Object.keys(a);
    return ka.length === Object.keys(b).length && ka.every(k => hasKey(b, k) && pyEq(a[k], b[k]));
  }
  return a === b;
}
/** `v in xs` (a list or tuple) */
export const pyIn = (v: unknown, xs: readonly unknown[]): boolean => xs.some(x => pyEq(v, x));

/** Python's order of strings: by code point */
export function cmpCp(a: string, b: string): number {
  const A = Array.from(a),
    B = Array.from(b);
  for (let i = 0; i < Math.min(A.length, B.length); i++) {
    const x = A[i]?.codePointAt(0) ?? 0,
      y = B[i]?.codePointAt(0) ?? 0;
    if (x !== y) return x - y;
  }
  return A.length - B.length;
}
/** sorted() of strings */
export const sorted = (xs: Iterable<string>): string[] => [...xs].sort(cmpCp);
/** len() of a string: code points */
export const plen = (s: string): number => Array.from(s).length;
/** the code points of a string */
export const chars = (s: string): string[] => Array.from(s);

/** the characters of Python's \w: letters, digits and numbers of any script, and _ */
const W = String.raw`[\p{L}\p{N}_]`;
/** re.escape for a RegExp source */
export const reEscape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');
/** `\b<word>\b` as Python reads it in a text of any script (JavaScript's \b knows only ASCII letters) */
export const wordRe = (word: string, flags = ''): RegExp => new RegExp(`(?<!${W})${reEscape(word)}(?!${W})`, 'u' + flags);

/** str.casefold() (ß → ss, ς → σ …): upper case, then lower */
export const casefold = (s: string): string => s.toUpperCase().toLowerCase();

/** "where: message" lists, as the Python validator's class V collects them */
export class Issues {
  readonly errors: string[] = [];
  readonly warns: string[] = [];
  E(where: string, msg: string): void {
    this.errors.push(`${where}: ${msg}`);
  }
  W(where: string, msg: string): void {
    this.warns.push(`${where}: ${msg}`);
  }
}

/* ---------- Python's re, str.lower() and str.strip() ---------- */
/** the characters of Python's \w (a class body): letters and numbers of any script, and _ */
const W_BODY = String.raw`\p{L}\p{N}_`;
/** the characters of Python's \s (str.isspace): JavaScript's \s lacks \x1c–\x1f and \x85, and has \ufeff */
const S_BODY = String.raw`\t-\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000`;
const PY_W = `[${W_BODY}]`;
/** Python's \b: between a \w and a non-\w character of any script */
const PY_B = `(?:(?<=${PY_W})(?!${PY_W})|(?<!${PY_W})(?=${PY_W}))`;

/**
 * A Python regular expression (the subset the language tools use) as a JavaScript RegExp with the same meaning: \w \W \d
 * \s \S \b of any script, `.` that stops only at \n, `^` / `$` as Python reads them (with an inline `(?m)` at the start),
 * `(?P<name>…)`, and the escapes Python allows in a class (\' \"). Always a `u` RegExp; `flags` adds i / g.
 */
export function pyRe(src: string, flags = ''): RegExp {
  let i = 0,
    multi = false,
    out = '',
    inClass = false;
  if (src.startsWith('(?m)')) {
    multi = true;
    i = 4;
  }
  for (; i < src.length; i++) {
    const c = src.charAt(i);
    if (c === '\\') {
      const n = src.charAt(++i);
      if (inClass) {
        if (n === 'w') out += W_BODY;
        else if (n === 'd') out += String.raw`\p{Nd}`;
        else if (n === 's') out += S_BODY;
        else if (n === "'" || n === '"') out += n;
        else if (n === 'W' || n === 'D' || n === 'S' || n === 'b') throw new Error(`pyRe: \\${n} in a class is not supported: ${src}`);
        else out += '\\' + n;
      } else if (n === 'w') out += PY_W;
      else if (n === 'W') out += `[^${W_BODY}]`;
      else if (n === 'd') out += String.raw`\p{Nd}`;
      else if (n === 'D') out += String.raw`\P{Nd}`;
      else if (n === 's') out += `[${S_BODY}]`;
      else if (n === 'S') out += `[^${S_BODY}]`;
      else if (n === 'b') out += PY_B;
      else if (n === "'" || n === '"') out += n;
      else if (n === 'B' || n === 'A' || n === 'Z') throw new Error(`pyRe: \\${n} is not supported: ${src}`);
      else out += '\\' + n;
      continue;
    }
    if (inClass) {
      if (c === ']') inClass = false;
      out += c;
      continue;
    }
    if (c === '[') {
      inClass = true;
      out += c;
      if (src.charAt(i + 1) === '^') out += src.charAt(++i);
      if (src.charAt(i + 1) === ']') throw new Error(`pyRe: a class starting with ] is not supported: ${src}`);
    } else if (c === '(' && src.startsWith('(?P<', i)) {
      out += '(?<';
      i += 3;
    } else if (c === '.') out += '[^\\n]';
    else if (c === '^') out += multi ? '(?<![^\\n])' : '^';
    else if (c === '$') out += multi ? '(?![^\\n])' : '(?=\\n?(?![\\s\\S]))';
    else out += c;
  }
  return new RegExp(out, 'u' + flags);
}
/** re.escape for a pattern given to pyRe or a `u` RegExp (only the characters that are syntax there) */
export const pyEscape = (s: string): string => s.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
/** Python's str.lower(): each code point on its own (no final-sigma rule: Σ → σ everywhere) */
export const pyLower = (s: string): string =>
  Array.from(s)
    .map(c => c.toLowerCase())
    .join('');
const PY_SPACE = new RegExp(`^[${S_BODY}]+|[${S_BODY}]+$`, 'gu');
/** Python's str.strip() */
export const pyStrip = (s: string): string => s.replace(PY_SPACE, '');
/** every match of a RegExp (re.finditer): the RegExp is copied with the g flag */
export function* finditer(rx: RegExp, s: string): Generator<RegExpExecArray> {
  const g = new RegExp(rx.source, rx.flags.includes('g') ? rx.flags : rx.flags + 'g');
  for (let m = g.exec(s); m; m = g.exec(s)) {
    yield m;
    if (m[0] === '') g.lastIndex += 1;
  }
}
/** re.findall of a RegExp without groups */
export const findall = (rx: RegExp, s: string): string[] => Array.from(finditer(rx, s), m => m[0]);
/** the text of the n code points before index i of s (Python's s[max(0, i - n):i]; i in UTF-16 units) */
export function cpBefore(s: string, i: number, n: number): string {
  let a = i;
  for (let k = 0; k < n && a > 0; k++) {
    const lo = s.charCodeAt(a - 1);
    a -= lo >= 0xdc00 && lo <= 0xdfff && a >= 2 && s.charCodeAt(a - 2) >= 0xd800 && s.charCodeAt(a - 2) <= 0xdbff ? 2 : 1;
  }
  return s.slice(a, i);
}
/** the first n code points of s (Python's s[:n]) */
export const cpHead = (s: string, n: number): string => Array.from(s).slice(0, n).join('');
/** Python's f'{n:,}' */
export const pyThousands = (n: number): string => String(Math.trunc(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
