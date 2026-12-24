/* code@1: the pure grading helpers (no DOM, no Worker): how what a program printed or a query returned is compared with what a test
   expects, and the limits the browser runner applies. Used by sandbox.ts (JavaScript, TypeScript, SQL) and python.ts (Python);
   unit tests in grade.test.ts. The limits mirror CODE_LIM of the domain (src/features/content/domain/activities/code.ts), which a
   runtime may not import. */
import type { CodeTable, RowsDiff } from './types.ts';
export type { RowsDiff } from './types.ts';

/** what the output of one run (stdout and stderr together) may hold, in characters (CODE_LIM.output) */
export const OUT_MAX = 16 * 1024;
/** the rows of one result set a SQL run keeps (CODE_LIM.rows); the rest are only counted */
export const ROWS_MAX = 500;
/** the characters one table cell keeps (a longer text is cut and ends with "…") */
export const CELL_MAX = 2000;
/** the characters all the tables of one SQL run keep together (the rest of the rows are only counted) */
export const TABLE_CHARS_MAX = 1_000_000;
/** the one clamp of an item's timeMs lives with the port (types.ts); here for the runners that take their limits from grade.ts */
export { TIME_MS, clampTime } from './types.ts';

/** a result set as the browser runner returns it (the port's CodeTable: the kept rows, rowCount, cut) */
export type SandboxTable = CodeTable;

/** text cut to n characters; whether it was cut */
export function capText(v: unknown, n = OUT_MAX): { text: string; cut: boolean } {
  const s = typeof v === 'string' ? v : '';
  return s.length > n ? { text: s.slice(0, n), cut: true } : { text: s, cut: false };
}

/** the kind of error and its message in an uncaught error's text, as the Worker's error event gives it ("Uncaught SyntaxError: …"
    in Chromium, "SyntaxError: …" elsewhere) */
export function errorKind(message: string): { type: string; message: string } {
  const m = /^(?:Uncaught\s+)?(?:\(in promise\)\s+)?([A-Za-z_$][\w$]*Error)\b:?\s*([\s\S]*)$/.exec(message);
  if (m?.[1]) return { type: m[1], message: m[2] ?? '' };
  return { type: 'Error', message: message.replace(/^Uncaught\s+/, '') };
}

/** compares what a program printed with what a test expects (match: exact · trim (the default) · lines · contains · regex) */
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

type Row = readonly unknown[];
/** one cell as rows tests compare it: a number rounded to 12 significant digits, and |x| < 1e-9 taken as 0 (an AVG of values that
    cancel); anything else as it is. Ordered and unordered tests, and rowsDiff, compare cells only through this. */
const cell = (v: unknown): unknown => (typeof v === 'number' ? (Math.abs(v) < 1e-9 ? 0 : Number(v.toPrecision(12))) : v);
const rowKey = (r: Row): string => JSON.stringify(r.map(cell));
const rowEq = (a: Row, b: Row): boolean => a.length === b.length && rowKey(a) === rowKey(b);
const colsDiffer = (want: readonly string[] | undefined, got: readonly string[]): boolean =>
  !!want && (want.length !== got.length || want.some((c, i) => c.toLowerCase() !== String(got[i]).toLowerCase()));
/** how many rows the statement really returned (not only the ones kept) */
const countOf = (t: SandboxTable): number => (typeof t.rowCount === 'number' ? t.rowCount : t.rows.length);

/** compares the result of the learner's last SQL statement with a test's rows (and columns, when it names them). A result whose rows
    were cut (more than ROWS_MAX, or too large to keep) never matches: the test's rows are never cut, so they cannot be the same. */
export function rowsMatch(
  got: SandboxTable | undefined,
  rows: readonly Row[],
  columns: readonly string[] | undefined,
  ordered: boolean,
): boolean {
  if (!got) return rows.length === 0;
  if (colsDiffer(columns, got.columns)) return false;
  if (got.cut === true || countOf(got) !== rows.length || got.rows.length !== rows.length) return false;
  if (ordered) return got.rows.every((r, i) => rowEq(r, rows[i] ?? []));
  const a = got.rows.map(rowKey).sort(),
    b = rows.map(rowKey).sort();
  return a.every((k, i) => k === b[i]);
}

/** the difference between a result and a rows test (call it when rowsMatch said no) */
export function rowsDiff(
  got: SandboxTable | undefined,
  rows: readonly Row[],
  columns: readonly string[] | undefined,
  ordered: boolean,
  max = 5,
): RowsDiff {
  const g = got ?? { columns: [], rows: [] };
  const base = {
    count: { want: rows.length, got: countOf(g) },
    ...(colsDiffer(columns, g.columns) && columns ? { columns: { want: columns, got: g.columns } } : {}),
    ...(g.cut === true ? { cut: true } : {}),
  };
  // the rows as a multiset, cells compared as rowsMatch compares them (cell)
  const left = new Map<string, number>();
  for (const r of g.rows) left.set(rowKey(r), (left.get(rowKey(r)) ?? 0) + 1);
  const missing: Row[] = [];
  for (const r of rows) {
    const k = rowKey(r),
      n = left.get(k) ?? 0;
    if (n > 0) left.set(k, n - 1);
    else if (missing.length < max) missing.push(r);
  }
  const want = new Map<string, number>();
  for (const r of rows) want.set(rowKey(r), (want.get(rowKey(r)) ?? 0) + 1);
  const extra: Row[] = [];
  for (const r of g.rows) {
    const k = rowKey(r),
      n = want.get(k) ?? 0;
    if (n > 0) want.set(k, n - 1);
    else if (extra.length < max) extra.push(r);
  }
  let order: number | undefined;
  if (ordered && !missing.length && !extra.length && g.rows.length === rows.length) {
    const i = g.rows.findIndex((r, j) => !rowEq(r, rows[j] ?? []));
    if (i >= 0) order = i;
  }
  return { ...base, missing, extra, ...(order !== undefined ? { order } : {}) };
}

/** the truth of a check query's single value (1, true, a non-zero number, 't' / 'true' / 'yes') */
export const truthy = (v: unknown): boolean =>
  typeof v === 'number' ? v !== 0 : typeof v === 'string' ? /^(1|t|true|yes)$/i.test(v.trim()) : v === true;
