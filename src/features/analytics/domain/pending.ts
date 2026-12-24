/**
 * The pending-work board's rules (plan A1-BOARD, docs/adr/046): where each learner's work stands at a time, and the
 * board each reader gets from the facts the read model returns. Pure: no time is read here, the caller passes it.
 *
 *  · to_grade: handed in, and its version has no grade yet (a group's one submission is one item, for its members);
 *  · open: not handed in, and not due yet (or an asked-again version with no due time);
 *  · late: not handed in, past due, and the late policy still takes it;
 *  · missing: not handed in, past due, and the late policy takes it no more.
 * Graded work is no longer pending.
 */
import { lateness } from '../../assignments/domain/assignment.ts';
import { DAY_MS } from '../../../contracts/assignments.ts';
import { MAX_BOARD_ITEMS, PENDING_WINDOW_DAYS, type PendingKind, type WorkFact } from '../../../contracts/pending.ts';

/** The board's window (S2-13): work due before this time is no longer late or missing on it. */
export const pendingSince = (now: number): number => now - PENDING_WINDOW_DAYS * DAY_MS;

/**
 * Where the work stands at `now`, the teacher's excuse left aside (R2-S2-09: the board shows excused work as such),
 * or null when it is not pending: graded, or due longer ago than the board's window (PENDING_WINDOW_DAYS) and not
 * handed in. Work waiting for a grade stays until it is graded, however old.
 */
export function standingOf(w: WorkFact, now: number): PendingKind | null {
  if (w.status === 'submitted') return w.gradedVersion !== null && w.gradedVersion >= w.version ? null : 'to_grade';
  if (w.dueAt !== null && w.dueAt < pendingSince(now)) return null;
  if (w.dueAt === null || now <= w.dueAt) return 'open';
  return lateness(w.latePolicy, w.dueAt, now).accepted ? 'late' : 'missing';
}

/** Excused by the teacher (S2-13), so not pending, though it would be: handed-in work still waits for its grade. */
export const isExcused = (w: WorkFact, kind: PendingKind | null): boolean => w.excused && kind !== null && kind !== 'to_grade';

/**
 * Where the work stands at `now`, or null when it is not pending: graded, excused by the teacher (S2-13), or due
 * longer ago than the board's window (PENDING_WINDOW_DAYS) and not handed in. Work waiting for a grade stays until
 * it is graded, however old.
 */
export function kindOf(w: WorkFact, now: number): PendingKind | null {
  const kind = standingOf(w, now);
  return isExcused(w, kind) ? null : kind;
}

/** the counts of each kind of pending work, and of the work the teacher excused (R2-S2-09), counted apart */
export type Counts = Readonly<Record<PendingKind | 'excused', number>>;

export interface PendingItem {
  /** where it stands; for excused work, where it would stand without the excuse */
  readonly kind: PendingKind;
  /** the teacher excused the learner from it: it is listed, counted only as excused (R2-S2-09) */
  readonly excused: boolean;
  readonly fact: WorkFact;
  /** the learners it stands for: its learner, or a group's members (to_grade) */
  readonly learners: readonly string[];
}

export interface ClassBoard {
  readonly classId: string;
  readonly counts: Counts;
  /** the items to act on, each kind at most MAX_BOARD_ITEMS: to grade (the oldest hand-in first), late and missing
   *  (the earliest due first); open work is only counted */
  readonly items: readonly PendingItem[];
}

const zero = (): Record<PendingKind | 'excused', number> => ({ to_grade: 0, open: 0, late: 0, missing: 0, excused: 0 });

/**
 * A teacher's or a manager's board: per class, the counts and the items to act on. A group's one submission waiting
 * for a grade is one item naming its members. Excused work is listed and counted as excused, so the teacher sees who
 * was excused (R2-S2-09).
 */
export function classBoards(facts: readonly WorkFact[], now: number, limit = MAX_BOARD_ITEMS): ClassBoard[] {
  const byClass = new Map<string, { counts: Record<PendingKind | 'excused', number>; items: Map<string, PendingItem> }>();
  for (const w of facts) {
    const kind = standingOf(w, now);
    if (kind === null) continue;
    const excused = isExcused(w, kind);
    let c = byClass.get(w.classId);
    if (!c) byClass.set(w.classId, (c = { counts: zero(), items: new Map() }));
    // a submission waiting for a grade is one item, whoever of its group it was read for
    const key = kind === 'to_grade' && w.submissionId !== null ? `s:${w.submissionId}` : `w:${w.assignmentId}|${w.learnerId}`;
    const was = c.items.get(key);
    if (was) {
      c.items.set(key, { ...was, learners: [...was.learners, w.learnerId] });
      continue;
    }
    c.counts[excused ? 'excused' : kind]++;
    if (kind !== 'open' || excused) c.items.set(key, { kind, excused, fact: w, learners: [w.learnerId] });
  }
  return [...byClass.entries()]
    .sort(([p], [q]) => (p < q ? -1 : p > q ? 1 : 0))
    .map(([classId, c]) => ({ classId, counts: c.counts, items: ordered([...c.items.values()], limit) }));
}

/** A learner's own board (or a guardian's of their ward): every item, open work included, with its counts. */
export function learnerBoard(facts: readonly WorkFact[], now: number, limit = MAX_BOARD_ITEMS): { counts: Counts; items: PendingItem[] } {
  const counts = zero();
  const items: PendingItem[] = [];
  for (const w of facts) {
    const kind = standingOf(w, now);
    if (kind === null) continue;
    const excused = isExcused(w, kind);
    counts[excused ? 'excused' : kind]++;
    items.push({ kind, excused, fact: w, learners: [w.learnerId] });
  }
  return { counts, items: ordered(items, limit) };
}

const ORDER: readonly PendingKind[] = ['to_grade', 'missing', 'late', 'open'];

/** by kind (to grade, missing, late, open; excused work last), then the oldest first; each kind at most `limit`,
 *  and the excused work at most `limit` */
function ordered(items: PendingItem[], limit: number): PendingItem[] {
  const when = (i: PendingItem) => (i.kind === 'to_grade' ? (i.fact.submittedAt ?? 0) : (i.fact.dueAt ?? Number.MAX_SAFE_INTEGER));
  const rank = (k: PendingKind) => ORDER.indexOf(k);
  const sorted = [...items].sort(
    (p, q) =>
      Number(p.excused) - Number(q.excused) ||
      rank(p.kind) - rank(q.kind) ||
      when(p) - when(q) ||
      (p.fact.assignmentId < q.fact.assignmentId ? -1 : p.fact.assignmentId > q.fact.assignmentId ? 1 : 0) ||
      (p.fact.learnerId < q.fact.learnerId ? -1 : p.fact.learnerId > q.fact.learnerId ? 1 : 0),
  );
  const seen = zero();
  return sorted.filter(i => ++seen[i.excused ? 'excused' : i.kind] <= limit);
}
