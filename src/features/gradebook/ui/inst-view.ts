/**
 * The grades area's view model (docs/adr/045, 046, 051): pure helpers the screens share and the unit tests check —
 * where a dashboard tile's number comes from (its source → the screen of that operation with that input), the tile's
 * words and value, which entries of a gradebook still count, corrections' reason codes, a scale's bands written as text,
 * category keys and dates of a form. Nothing here computes a number the server did not return.
 */
import type { ReportGetDashboardOutput, GradeGetGradebookOutput } from '../../../contracts/generated/ops-sdk.ts';

export type Tile = ReportGetDashboardOutput['teaching'][number]['tiles'][number];
export type BookLearner = GradeGetGradebookOutput['learners'][number];
export type BookEntry = BookLearner['entries'][number];

/** basis points in a whole */
export const BP = 10_000;

/** A screen of this area with its parameters: where a tile's number is shown record by record. */
export interface ScreenRef {
  readonly screen: string;
  readonly params: Readonly<Record<string, string>>;
  readonly query?: Readonly<Record<string, string>>;
}

/** The screen that shows the records behind a tile (ADR 051: tapping a number opens its source); null: none in this area. */
export function sourceScreen(source: Tile['source']): ScreenRef | null {
  const { classId, learnerId } = source.input;
  switch (source.op) {
    case 'grade.get_gradebook':
      if (!classId) return null;
      return learnerId ? { screen: 'grades.learner', params: { classId, learnerId } } : { screen: 'grades.book', params: { classId } };
    case 'report.get_outcome_progress':
      if (!classId) return null;
      return learnerId
        ? { screen: 'grades.outcomes', params: { classId }, query: { learnerId } }
        : { screen: 'grades.outcomes', params: { classId } };
    case 'report.get_pending_work':
      return classId ? { screen: 'grades.board', params: {}, query: { classId } } : { screen: 'grades.board', params: {} };
    default:
      return null;
  }
}

/** The tiles that are a grade, written in the class's scale (ADR 045: one scale per class), not as a percent (S3-11). */
export const IN_SCALE: ReadonlySet<string> = new Set(['final', 'mean_final']);

/** The counts of work, which a learner and a guardian read in their own words ("waiting for a grade", not "to grade"). */
const WORK: ReadonlySet<string> = new Set(['to_grade', 'open', 'late', 'missing']);

/** The i18n key and parameters of a tile's label ("outcome:<key>" names the outcome); `mine`: a learner's or a guardian's tile. */
export function tileLabel(key: string, mine = false): { readonly key: string; readonly params: Readonly<Record<string, string>> } {
  if (key.startsWith('outcome:')) return { key: 'inst.grades.tile.outcome', params: { outcome: key.slice('outcome:'.length) } };
  return { key: (mine && WORK.has(key) ? 'inst.grades.tile.mine.' : 'inst.grades.tile.') + key, params: {} };
}

/** What a tile shows: hidden (fewer than five learners), nothing yet, a share of the whole (0–1, for a bar), or a count. */
export type TileShow =
  | { readonly kind: 'small_cell' | 'no_data' }
  | { readonly kind: 'ratio'; readonly ratio: number }
  | { readonly kind: 'count'; readonly n: number; readonly of?: number };

export function tileShow(t: Tile): TileShow {
  if (t.missing) return { kind: t.missing };
  if (t.value === undefined) return { kind: 'no_data' };
  if (t.unit === 'bp') return { kind: 'ratio', ratio: Math.max(0, Math.min(1, t.value / BP)) };
  return t.of === undefined ? { kind: 'count', n: t.value } : { kind: 'count', n: t.value, of: t.of };
}

/** The ids of entries a later entry replaced (corrections): they no longer count. */
export function replacedIds(entries: readonly BookEntry[]): ReadonlySet<string> {
  return new Set(entries.map(e => e.replaces).filter((x): x is string => typeof x === 'string'));
}

/** A learner's entries, newest first, each marked whether it still counts. */
export function entriesView(entries: readonly BookEntry[]): readonly { readonly entry: BookEntry; readonly standing: boolean }[] {
  const gone = replacedIds(entries);
  return [...entries]
    .sort((a, b) => b.takenAt.localeCompare(a.takenAt) || b.recordedAt.localeCompare(a.recordedAt))
    .map(entry => ({ entry, standing: !gone.has(entry.id) }));
}

/** The reasons a correction or a grade for a locked period gives (kept on the entry as "<code>" or "<code>: <note>"). */
export const REASONS = ['mistake', 'regrade', 'appeal', 'late_work', 'other'] as const;
export type ReasonCode = (typeof REASONS)[number];

export function reasonText(code: ReasonCode, note: string): string {
  const n = note.trim();
  return n ? `${code}: ${n}` : code;
}

/** A reason read back: its code when it starts with one, and the teacher's note. */
export function parseReason(reason: string): { readonly code: ReasonCode | null; readonly note: string } {
  const m = /^([a-z_]+)(?::\s*([\s\S]*))?$/.exec(reason.trim());
  const code = m ? (REASONS as readonly string[]).find(r => r === m[1]) : undefined;
  return code ? { code: code as ReasonCode, note: (m?.[2] ?? '').trim() } : { code: null, note: reason.trim() };
}

/** Bands written one per line or separated by ";" — "A 90", "B: 80", "F = 0" (percent) → [{ label, min (basis points) }]; null if any is not. */
export function parseBands(text: string): { label: string; min: number }[] | null {
  const parts = text
    .split(/[\n;]+/)
    .map(s => s.trim())
    .filter(Boolean);
  const out: { label: string; min: number }[] = [];
  for (const p of parts) {
    const m = /^(.+?)\s*[=:\s]\s*(\d{1,3}(?:[.,]\d+)?)\s*%?$/.exec(p);
    if (!m) return null;
    const pct = Number((m[2] ?? '').replace(',', '.'));
    if (!(pct >= 0 && pct <= 100)) return null;
    out.push({ label: (m[1] ?? '').trim(), min: Math.round(pct * 100) });
  }
  return out.length ? out : null;
}

/** A new category's key from its name (a–z, 0–9, _ and -), unique among `taken`; a name with no such letters gets "c<n>". */
export function categoryKey(name: string, taken: ReadonlySet<string>): string {
  const slug = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  const base = /[a-z0-9]/.test(slug) ? slug : 'c';
  if (base !== 'c' && !taken.has(base)) return base;
  for (let i = 1; ; i++) if (!taken.has(`${base}${i}`)) return `${base}${i}`;
}

/** A date field's value ("2027-02-01") as the start of that day on this device, in ISO 8601; null if empty or not a date. */
export function dayStart(value: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Outcome keys written by the teacher ("alg.1, geo.2") → a list without repeats. */
export function parseOutcomes(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[\s,;]+/)
        .map(s => s.trim())
        .filter(Boolean),
    ),
  ];
}
