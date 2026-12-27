/**
 * Course registration as a Specification (plan U1-PROG, docs/adr/093). Pure: the application gathers the facts (the
 * day in the tenant's time zone, the window resolved by the settings registry, the section and its course, what the
 * learner completed and runs, the seats), asks here, and does what the answer says.
 *
 * Each rule is a small specification that answers a reason or nothing; a registration is allowed when none answers. The
 * reasons carry a rule (`inst.enrol.problem.<rule>`, i18n/inst-enrol), the parameters its words need and an English
 * message. The seats are the last rule: a full section refuses (policy `hard`), puts the learner on its waitlist
 * (`waitlist`), or takes more learners up to a percentage first (`overbook_percent`).
 *
 * The seat count the application asks about is read under the section's row lock (ProgrammeStore.enrolInSection checks
 * it again there), so two learners for the last seat never both get it.
 */
import {
  PROGRAMME_LIMITS,
  type CapacityPolicy,
  type Course,
  type CourseSection,
  type RegistrationRule,
  type RegistrationWindow,
} from '../../../contracts/programmes.ts';

export interface Reason {
  readonly rule: RegistrationRule;
  readonly params: Readonly<Record<string, string | number | boolean>>;
  readonly message: string;
}

/** A course the learner runs now (a section's enrolment active or suspended). */
export interface RunningCourse {
  readonly courseId: string;
  readonly classId: string;
  readonly termId: string | null;
  readonly ects: number;
}

export interface Seats {
  /** the section's places (its intake's) */
  readonly places: number;
  /** running learner enrolments in it and offers still open */
  readonly taken: number;
  /**
   * the other learners on its waitlist (waitlisted or submitted): a freed seat is theirs, in line, before anyone who
   * registers now (phase-5 review S1-08)
   */
  readonly waiting: number;
}

export interface RegistrationFacts {
  /** today in the tenant's time zone (YYYY-MM-DD) */
  readonly today: string;
  /** the window in force for this section and learner (null: none set) */
  readonly window: RegistrationWindow | null;
  readonly section: CourseSection | null;
  readonly course: Course | null;
  /** every course of the catalogue the learner's prerequisites name (for their codes) */
  readonly courses: ReadonlyMap<string, Course>;
  /** the courses the learner completed */
  readonly completed: ReadonlySet<string>;
  readonly running: readonly RunningCourse[];
  /** the most ECTS the learner registers for in one term (their programme's; none: the default) */
  readonly termLimit: number;
  readonly seats: Seats;
  readonly policy: CapacityPolicy;
  readonly overbookPercent: number;
  /** the learner waits for a seat of this section already */
  readonly waiting: boolean;
}

export type Outcome = 'enrol' | 'waitlist' | 'refuse';

export interface Eligibility {
  readonly eligible: boolean;
  readonly outcome: Outcome;
  readonly reasons: readonly Reason[];
  /** the seats as the policy counts them */
  readonly capacity: number;
  readonly taken: number;
  readonly free: number;
  /** the learner's ECTS in the section's term, before and with this course */
  readonly termEcts: number;
  readonly termLimit: number;
}

type Spec = (f: RegistrationFacts) => Reason | null;
const reason = (rule: RegistrationRule, message: string, params: Record<string, string | number | boolean> = {}): Reason => ({
  rule,
  params,
  message,
});

/** The seats a section has under a policy: its places, or more when it may be overbooked. */
export const capacityOf = (places: number, policy: CapacityPolicy, overbookPercent: number): number =>
  policy === 'overbook_percent'
    ? places + Math.floor((places * Math.max(0, Math.min(PROGRAMME_LIMITS.maxOverbookPercent, overbookPercent))) / 100)
    : places;

/** Where a day stands against a window: before it opens, inside, after it closes (null: no window). */
export function windowProblem(today: string, w: RegistrationWindow | null): Reason | null {
  if (!w) return reason('window_unset', 'Registration for this section has no window yet: the office sets one.');
  if (today < w.opens)
    return reason('window_not_open', `Registration opens on ${w.opens}; come back then.`, { opens: w.opens, closes: w.closes });
  if (today > w.closes)
    return reason('window_closed', `Registration closed on ${w.closes}; ask the office if you still need this course.`, {
      opens: w.opens,
      closes: w.closes,
    });
  return null;
}

const offered: Spec = f =>
  !f.section || !f.course ? reason('not_a_section', 'This class is not offered as a section of a course.') : null;
const notRetired: Spec = f =>
  f.course?.status === 'retired'
    ? reason('course_retired', 'This course is retired: it takes no registrations.', { course: f.course.code })
    : null;
const inWindow: Spec = f => windowProblem(f.today, f.window);
const notTwice: Spec = f => {
  if (!f.course) return null;
  const here = f.running.find(r => r.courseId === f.course?.id);
  if (here)
    return reason(
      'already_registered',
      here.classId === f.section?.classId
        ? 'You are registered in this section already.'
        : 'You are registered in another section of this course.',
      { course: f.course.code, classId: here.classId },
    );
  if (f.waiting)
    return reason('already_registered', 'You are on this section’s waitlist already.', { course: f.course.code, waitlist: true });
  return null;
};
const notDone: Spec = f =>
  f.course && f.completed.has(f.course.id)
    ? reason('already_completed', 'You completed this course already.', { course: f.course.code })
    : null;
const prerequisites: Spec = f => {
  const missing = (f.course?.prerequisites ?? []).filter(id => !f.completed.has(id));
  if (!missing.length) return null;
  const codes = missing.map(id => f.courses.get(id)?.code ?? id);
  return reason(
    'prerequisite_missing',
    `Complete ${codes.join(', ')} first: this course builds on ${missing.length > 1 ? 'them' : 'it'}.`,
    {
      courses: codes.join(', '),
      count: codes.length,
    },
  );
};
/** the learner's ECTS in the section's term (the courses running in sections of the same term) */
export const termEcts = (running: readonly RunningCourse[], termId: string | null): number =>
  running.filter(r => r.termId === termId).reduce((n, r) => n + r.ects, 0);
const load: Spec = f => {
  if (!f.course || !f.section) return null;
  const now = termEcts(f.running, f.section.termId);
  const after = now + f.course.ects;
  return after > f.termLimit
    ? reason('ects_over_limit', `This course would take you to ${String(after)} ECTS this term; the most is ${String(f.termLimit)}.`, {
        ects: after,
        limit: f.termLimit,
        current: now,
      })
    : null;
};

/** The rules in the order they are told (the seats come last: they alone may answer the waitlist). */
const SPECS: readonly Spec[] = [offered, notRetired, inWindow, notTwice, notDone, prerequisites, load];

/** Whether the learner may register in the section now, and what happens if they do. */
export function eligibility(f: RegistrationFacts): Eligibility {
  const reasons = SPECS.map(s => s(f)).filter((r): r is Reason => r !== null);
  const capacity = capacityOf(f.seats.places, f.policy, f.overbookPercent);
  // a seat someone waits for is not free for a newcomer (S1-08): the office offers it to the first in line
  const free = Math.max(0, capacity - f.seats.taken - f.seats.waiting);
  const term = f.section ? termEcts(f.running, f.section.termId) : 0;
  let outcome: Outcome = reasons.length ? 'refuse' : 'enrol';
  if (!reasons.length && free <= 0) {
    if (f.policy === 'waitlist') outcome = 'waitlist';
    else {
      reasons.push(
        reason('section_full', 'This section is full: choose another section, or ask the office.', {
          capacity,
          taken: f.seats.taken,
          ...(f.seats.waiting ? { waiting: f.seats.waiting } : {}),
        }),
      );
      outcome = 'refuse';
    }
  }
  return {
    eligible: outcome !== 'refuse',
    outcome,
    reasons,
    capacity,
    taken: f.seats.taken,
    free,
    termEcts: term + (f.course?.ects ?? 0),
    termLimit: f.termLimit,
  };
}

/**
 * Whether a learner may drop a section's enrolment today: it runs, and the drop period (the window's dropUntil, else
 * its close) has not passed. After it, the learner is withdrawn by the office (enrol.withdraw), which stays on the record.
 */
export function dropProblem(today: string, w: RegistrationWindow | null, running: boolean): Reason | null {
  if (!running) return reason('not_registered', 'This registration has ended already: there is nothing to drop.');
  const until = w ? (w.dropUntil ?? w.closes) : null;
  if (until === null || today > until)
    return reason(
      'drop_closed',
      until === null
        ? 'This section has no drop period: ask the office to withdraw you instead.'
        : `The drop period ended on ${until}: ask the office to withdraw you instead.`,
      until === null ? {} : { dropUntil: until },
    );
  return null;
}

/** A window as the setting holds it, checked: days in order, the drop period not before the window opens. */
export function cleanWindow(v: unknown): RegistrationWindow | null | 'invalid' {
  if (v === null) return null;
  if (!v || typeof v !== 'object' || Array.isArray(v)) return 'invalid';
  const o = v as Record<string, unknown>;
  const isDay = (x: unknown): x is string =>
    typeof x === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(x) &&
    !Number.isNaN(Date.parse(`${x}T00:00:00Z`)) &&
    new Date(`${x}T00:00:00Z`).toISOString().startsWith(x);
  if (!isDay(o['opens']) || !isDay(o['closes']) || o['opens'] > o['closes']) return 'invalid';
  if (Object.keys(o).some(k => !['opens', 'closes', 'dropUntil'].includes(k))) return 'invalid';
  if (o['dropUntil'] !== undefined && (!isDay(o['dropUntil']) || o['dropUntil'] < o['opens'])) return 'invalid';
  return { opens: o['opens'], closes: o['closes'], ...(o['dropUntil'] !== undefined ? { dropUntil: o['dropUntil'] } : {}) };
}
