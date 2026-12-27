/**
 * Assignments (plan A1-ASG, docs/adr/035), context C7: shared by the operations' schemas, the AssignmentStore port and
 * its adapters, and the assignments feature.
 *
 *  · An assignment belongs to one class of one tenant. A teacher of the class (or a manager of the tenant) makes it from
 *    a study pack (a chapter, a section, chosen exercises) or from items of a bank; it is a draft until it is published.
 *  · It goes to the whole class or to some of its learners. A learner reads it once it is published and addressed to
 *    them, while they are in the class.
 *  · Per learner, a teacher may set a variant (other items, extra days) and grant an extension (a later due time). A
 *    variant names only what changes, never why (no accommodation's reason is stored).
 *  · Its late policy decides what a submission after the (learner's) due time gets: accepted, accepted with a penalty
 *    per day, or refused.
 *  · Claude may draft one from a lesson over MCP (assign.draft_from_lesson, docs/adr/041): it stays a draft, waits in
 *    the oversight queue, and only a person who runs the class publishes it, which approves it.
 *  · Its teacher may estimate how long it takes and say whether it is homework or a test (S1-ASG, docs/adr/086): the
 *    homework load across a learner's classes is worked out from these and the due times (src/contracts/workload.ts).
 */

export const ASSIGNMENT_ID_PATTERN = '^as_[A-Za-z0-9_-]{6,64}$';
/** a study pack's id (a subject id of the library or of the person's account) */
export const PACK_ID_PATTERN = '^[A-Za-z0-9_.:-]{1,120}$';
/** an exercise of a pack, or an item of a bank */
export const ITEM_ID_PATTERN = '^[A-Za-z0-9_.:#/-]{1,200}$';
export const MAX_ASSIGNMENT_TITLE = 200;
export const MAX_INSTRUCTIONS = 10_000;
export const MAX_ITEMS = 200;
export const MAX_RECIPIENTS = 500;
export const MAX_EXTRA_DAYS = 60;
export const MAX_POINTS = 1000;
export const DAY_MS = 86_400_000;

const wallFormat = new Map<string, Intl.DateTimeFormat>();
/** The zone's wall clock at an instant, read as if it were UTC (ms; the instant's own milliseconds kept). */
function wallAt(at: number, timeZone: string): number {
  let f = wallFormat.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    wallFormat.set(timeZone, f);
  }
  const p = Object.fromEntries(f.formatToParts(new Date(at)).map(x => [x.type, Number(x.value)]));
  const ms = ((at % 1000) + 1000) % 1000;
  return Date.UTC(p['year'] ?? 1970, (p['month'] ?? 1) - 1, p['day'] ?? 1, p['hour'] ?? 0, p['minute'] ?? 0, p['second'] ?? 0) + ms;
}

/**
 * The instant `days` calendar days after `at` at the same wall-clock time in the zone (the tenant's), as a variant's
 * extra days move a due time (S2-21): across a daylight-saving change the time of day stays, the hours between do not.
 * A wall time the clock passes twice is its first passing; one the clock skips is read with the offset before the jump
 * (as instantOf of the planning domain and inst.local_days of 013_assignments.sql).
 */
export function laterOnCalendar(at: number, days: number, timeZone: string): number {
  if (days === 0) return at;
  const wall = wallAt(at, timeZone) + days * DAY_MS;
  const offset = (t: number): number => wallAt(t, timeZone) - t;
  const fits = [...new Set([offset(wall - DAY_MS), offset(wall), offset(wall + DAY_MS)])]
    .map(o => wall - o)
    .filter(t => wallAt(t, timeZone) === wall)
    .sort((a, b) => a - b);
  return fits[0] ?? wall - offset(wall - DAY_MS);
}
/** the longest a piece of work may be estimated to take, in minutes (S1-ASG) */
export const MAX_ESTIMATE_MINUTES = 600;

/** What a piece of work counts as in the homework load (S1-ASG, docs/adr/086): homework, or a test. */
export const WORK_KINDS = ['homework', 'test'] as const;
export type WorkKind = (typeof WORK_KINDS)[number];

/** Where its work comes from. */
export type AssignmentSource =
  | {
      readonly kind: 'pack';
      readonly packId: string;
      /** a chapter of the pack (1-based), a section of it, chosen exercises; none: the whole pack */
      readonly chapter: number | null;
      readonly section: string | null;
      readonly items: readonly string[];
    }
  | { readonly kind: 'bank'; readonly items: readonly string[] };

/** What a submission after the due time gets (Strategy: src/features/assignments/domain/assignment.ts lateness). */
export type LatePolicy =
  | { readonly kind: 'accept' }
  /** accepted; the grade loses `perDay` percent for each day (or part of one) late, at most `max` percent */
  | { readonly kind: 'penalty'; readonly perDay: number; readonly max: number }
  | { readonly kind: 'closed' };
export const LATE_POLICY_KINDS = ['accept', 'penalty', 'closed'] as const;
export const DEFAULT_LATE_POLICY: LatePolicy = Object.freeze({ kind: 'accept' });

/** State machine: draft → published (→ closed, derived from the time and the late policy). */
export const ASSIGNMENT_STATUSES = ['draft', 'published'] as const;
export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number];

export interface Assignment {
  readonly id: string;
  readonly tenantId: string;
  readonly classId: string;
  readonly title: string;
  readonly instructions: string;
  readonly source: AssignmentSource;
  /** null: every learner of the class; otherwise these learners of it */
  readonly learners: readonly string[] | null;
  readonly dueAt: number;
  readonly latePolicy: LatePolicy;
  /** what a full grade is worth (null: no points, feedback only) */
  readonly points: number | null;
  readonly status: AssignmentStatus;
  readonly createdBy: string;
  readonly createdAt: number;
  readonly publishedAt: number | null;
  /** drafted by an agent (docs/adr/041); null: made by a person */
  readonly aiDraft: AiDraft | null;
  /** how long the teacher expects it to take, in minutes (null: not estimated; S1-ASG) */
  readonly estimatedMinutes: number | null;
  /** homework or a test, for the homework load (S1-ASG) */
  readonly workKind: WorkKind;
}

/**
 * The ref an agent's draft of an assignment carries and its review item names (docs/adr/041): made by the server from the
 * assignment's own id, never from the call's correlation id (phase-3 review S1-02).
 */
export const draftRefOfAssignment = (assignmentId: string): string => `assignment:${assignmentId}`;

/** An agent's draft: its ref, and the person who approved it by publishing it. */
export interface AiDraft {
  /** draftRefOfAssignment(id), which its oversight review item names */
  readonly ref: string;
  readonly approvedBy: string | null;
  /** epoch ms */
  readonly approvedAt: number | null;
}

/** A learner's own version: other items, extra days. Only what changes; never a reason. */
export interface AssignmentVariant {
  readonly tenantId: string;
  readonly classId: string;
  readonly assignmentId: string;
  readonly learnerId: string;
  /** replaces the assignment's items for this learner (null: the same items) */
  readonly items: readonly string[] | null;
  readonly extraDays: number;
  /** excused: the assignment is not required of this learner (S2-13); it leaves their pending work */
  readonly excused?: boolean;
  readonly setBy: string;
  readonly setAt: number;
}

/** A later due time for one learner (the newest replaces an earlier one). */
export interface Extension {
  readonly tenantId: string;
  readonly classId: string;
  readonly assignmentId: string;
  readonly learnerId: string;
  readonly dueAt: number;
  readonly grantedBy: string;
  readonly grantedAt: number;
}
