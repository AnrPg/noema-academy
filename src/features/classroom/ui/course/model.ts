/**
 * The view logic of the course screens (phase 4, docs/adr/078, 080, 081, 085), kept apart from their elements so it is
 * tested on its own (model.test.ts): days of the tenant as text, a week's lessons by day, the library's rows with their
 * status and what the person may do with each, a Roadmap's steps named for its syllabus, the bars of a live question,
 * the attendance sheet being marked, the parts a course copy brings.
 */
import type {
  ClassGetAttendanceOutput,
  ClassGetLiveBoardOutput,
  ClassGetTimetableOutput,
  LibraryGetItemOutput,
  LibraryListReviewsOutput,
  LibrarySearchOutput,
} from '../../../../contracts/generated/ops-sdk.ts';

/* ---------- days (a LocalDay of the tenant, YYYY-MM-DD: arithmetic never goes through a time zone, docs/adr/080) ---------- */

const DAY_MS = 86_400_000;
const toMs = (day: string): number => Date.parse(day + 'T00:00:00Z');
const fromMs = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

export const addDays = (day: string, n: number): string => fromMs(toMs(day) + n * DAY_MS);
/** 1 = Monday … 7 = Sunday (ISO, as the timetable's slots count them) */
export const weekdayOf = (day: string): number => ((new Date(toMs(day)).getUTCDay() + 6) % 7) + 1;
export const mondayOf = (day: string): string => addDays(day, 1 - weekdayOf(day));
export const weekOf = (day: string): readonly string[] => Array.from({ length: 7 }, (_, i) => addDays(mondayOf(day), i));

/** the day it is now in a time zone (the tenant's), as YYYY-MM-DD */
export function todayIn(timeZone: string | undefined, now: number = Date.now()): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  } catch {
    return fromMs(now);
  }
}

/** the local day and HH:MM of an instant in a time zone */
export function localParts(iso: string, timeZone: string): { readonly day: string; readonly time: string } {
  const ms = Date.parse(iso);
  try {
    const f = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(ms);
    const p = (t: string): string => f.find(x => x.type === t)?.value ?? '';
    return { day: `${p('year')}-${p('month')}-${p('day')}`, time: `${p('hour')}:${p('minute')}` };
  } catch {
    const s = new Date(ms).toISOString();
    return { day: s.slice(0, 10), time: s.slice(11, 16) };
  }
}

export type Meeting = ClassGetTimetableOutput['meetings'][number];

/** the lessons of each day of a span, in the order they start */
export function byDay(meetings: readonly Meeting[], days: readonly string[]): ReadonlyMap<string, readonly Meeting[]> {
  const out = new Map<string, Meeting[]>(days.map(d => [d, []]));
  for (const m of [...meetings].sort((a, b) => a.from.localeCompare(b.from))) out.get(m.day)?.push(m);
  return out;
}

/* ---------- the school library (docs/adr/078) ---------- */

type Item = LibrarySearchOutput['items'][number];
type Version = LibraryGetItemOutput['versions'][number];
type Review = LibraryListReviewsOutput['reviews'][number];

/** where a row stands on the list: its filter (All, Waiting, Published, Draft) follows from it */
export type RowStatus = 'draft' | 'submitted' | 'returned' | 'approved' | 'published';
export const ROW_FILTERS = ['all', 'submitted', 'published', 'draft'] as const;
export type RowFilter = (typeof ROW_FILTERS)[number];

export interface LibraryRow {
  readonly item: Item;
  readonly status: RowStatus;
  /** the version this row is about (the one on its way, else the published one) */
  readonly version: number;
  /** a returned version's note */
  readonly note?: string;
  /** the person made the version on its way (they send it, they never decide on it) */
  readonly mine: boolean;
  /** the person may approve or send back this version (it waits in their queue) */
  readonly decide: boolean;
  /** an approved version the person may publish */
  readonly publish: boolean;
}

/**
 * One row per item: the items published (library.search), the person's own with their versions (library.search mine,
 * library.get_item) and their queue (library.list_reviews); the version on its way decides the status, else the published.
 */
export function libraryRows(
  published: readonly Item[],
  mine: readonly { readonly item: Item; readonly versions: readonly Version[] }[],
  queue: readonly Review[],
  person: string,
): readonly LibraryRow[] {
  const rows = new Map<string, LibraryRow>();
  for (const item of published)
    rows.set(item.id, { item, status: 'published', version: item.publishedVersion ?? 1, mine: false, decide: false, publish: false });
  for (const { item, versions } of mine) {
    const open = versions.find(v => v.status === 'draft' || v.status === 'submitted' || v.status === 'approved');
    const latest = [...versions].sort((a, b) => b.version - a.version)[0];
    const v = open ?? (latest?.status === 'returned' ? latest : undefined);
    if (v)
      rows.set(item.id, {
        item,
        status: v.status as RowStatus,
        version: v.version,
        ...(v.decisionNote ? { note: v.decisionNote } : {}),
        mine: v.madeBy === person,
        decide: false,
        publish: v.status === 'approved',
      });
    else if (!rows.has(item.id) && item.publishedVersion)
      rows.set(item.id, { item, status: 'published', version: item.publishedVersion, mine: true, decide: false, publish: false });
  }
  for (const { item, version: v } of queue) {
    const was = rows.get(item.id);
    rows.set(item.id, {
      item,
      status: v.status === 'approved' ? 'approved' : 'submitted',
      version: v.version,
      mine: v.madeBy === person,
      decide: v.status === 'submitted' && v.madeBy !== person,
      publish: v.status === 'approved' || !!was?.publish,
    });
  }
  return [...rows.values()].sort((a, b) => b.item.updatedAt.localeCompare(a.item.updatedAt) || a.item.id.localeCompare(b.item.id));
}

export const rowFits = (r: LibraryRow, f: RowFilter): boolean =>
  f === 'all' ||
  (f === 'submitted' && (r.status === 'submitted' || r.status === 'approved')) ||
  (f === 'published' && r.status === 'published') ||
  (f === 'draft' && (r.status === 'draft' || r.status === 'returned'));

/* ---------- a Roadmap's steps for its syllabus (plan.attach_roadmap) ---------- */

/**
 * The steps of a Roadmap from the lines a teacher typed (one step a line, in order): each keeps the id it had when a
 * step of that title was there before (so its day and release stay), else a new id from its title.
 */
export function stepsFromLines(
  text: string,
  before: readonly { readonly stepId: string; readonly title: string }[] = [],
): readonly { readonly id: string; readonly title: string }[] {
  const taken = new Set<string>();
  const old = new Map(before.map(s => [s.title.trim().toLowerCase(), s.stepId]));
  const out: { id: string; title: string }[] = [];
  for (const raw of text.split('\n')) {
    const title = raw.trim().slice(0, 200);
    if (!title) continue;
    let id = old.get(title.toLowerCase()) ?? '';
    if (!id || taken.has(id)) {
      const base =
        's-' +
        (title
          .toLowerCase()
          .normalize('NFKD')
          .replace(/\p{M}+/gu, '')
          .replace(/[^\p{L}\p{N}]+/gu, '-')
          .replace(/^-+|-+$/g, '')
          .slice(0, 40) || 'step');
      id = base;
      for (let n = 2; taken.has(id); n++) id = `${base}-${String(n)}`;
    }
    taken.add(id);
    out.push({ id, title });
  }
  return out;
}

/* ---------- a live question's bars (docs/adr/081) ---------- */

export interface Bar {
  readonly label: string;
  readonly count: number;
  /** its share of the answers, 0–100 */
  readonly pct: number;
  readonly right?: boolean;
}

/** the bars of the question on the board: one per option of a choice (in order), else one per answer given */
export function barsOf(b: Pick<ClassGetLiveBoardOutput, 'question' | 'counts'>): readonly Bar[] {
  const q = b.question;
  const counts = b.counts ?? [];
  const total = counts.reduce((s, c) => s + c.count, 0);
  const pct = (n: number): number => (total ? Math.round((n * 100) / total) : 0);
  if (q?.kind === 'choice')
    return (q.options ?? []).map((label, i) => {
      const c = counts.find(x => x.answer === String(i));
      return { label, count: c?.count ?? 0, pct: pct(c?.count ?? 0), ...(c?.right !== undefined ? { right: c.right } : {}) };
    });
  return [...counts]
    .sort((a, b) => b.count - a.count)
    .map(c => ({ label: c.answer ?? '', count: c.count, pct: pct(c.count), ...(c.right !== undefined ? { right: c.right } : {}) }));
}

/* ---------- the attendance sheet (docs/adr/081) ---------- */

export type Mark = 'present' | 'late' | 'absent';
type MarkRow = ClassGetAttendanceOutput['marks'][number];

/** the sheet as marked so far: each learner's mark (everyone starts present), from the lesson's saved marks */
export function sheetOf(learners: readonly string[], marks: readonly MarkRow[], lessonId: string | null): Map<string, Mark> {
  const out = new Map<string, Mark>(learners.map(l => [l, 'present']));
  if (lessonId) for (const m of marks) if (m.lessonId === lessonId && m.mark && out.has(m.learnerId)) out.set(m.learnerId, m.mark);
  return out;
}

/** a lesson's status of a learner on the summary (excused wins over absent; nothing: not marked) */
export const statusIn = (marks: readonly MarkRow[], learnerId: string, lessonId: string): MarkRow['status'] =>
  marks.find(m => m.learnerId === learnerId && m.lessonId === lessonId)?.status ?? 'unmarked';
