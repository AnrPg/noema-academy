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
