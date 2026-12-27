/**
 * Programmes, courses with their ECTS credits and course registration (plan U1-PROG, docs/adr/093), shared by the
 * operations' schemas, the ProgrammeStore port and its adapters, and the enrolment feature.
 *
 *  · A course (`co_…`) is an entry of a tenant's course catalogue: a code, a title, its ECTS credits and the courses a
 *    learner must have completed before (its prerequisites, all of them).
 *  · A programme (`pg_…`) is a programme of study: the ECTS credits it asks for in all, the most a learner takes in one
 *    term, and its courses (compulsory or elective). A learner is admitted to a programme (ProgrammeMember).
 *  · A section is a class of the tenant (the class spaces of phase 2) offered as a section of a course, for a term of the
 *    school's calendar (S1-HIER). Its seats are an intake of S1-ENR (docs/adr/077): its places, the running learner
 *    enrolments and open offers it counts, its waitlist. Registering is an enrolment (inst.enrolments) in that class:
 *    a CourseEnrolment is an enrolment whose class is a section.
 *  · The registration window, the capacity policy and how far a section may be overbooked are settings of the registry
 *    (docs/adr/016: `enrolment.window`, `enrolment.capacity_policy`, `enrolment.overbook_percent`), kept per tenant,
 *    programme and section and resolved by the registry's resolver.
 *  · A course is completed when the learner's enrolment in one of its sections ended `graduated`; its credits are then
 *    earned. U1-GRAD reads a learner's programmes, completed courses and credits through ProgrammeStore.progress.
 */
import type { SettingLevel } from './settings/descriptor.ts';

export const PROGRAMME_ID = Object.freeze({
  course: '^co_[A-Za-z0-9_-]{6,64}$',
  programme: '^pg_[A-Za-z0-9_-]{6,64}$',
});
/** a course's or a programme's code in its catalogue (PHY101, CS-2.1, MSc-DS) */
export const PROGRAMME_CODE_PATTERN = '^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,31}$';

export const PROGRAMME_LIMITS = Object.freeze({
  maxTitle: 200,
  /** a course's credits: 0.5 to 60 ECTS, in halves */
  minCourseEcts: 0.5,
  maxCourseEcts: 60,
  /** a programme's credits in all (a bachelor 180–240, a master 60–120, a doctorate up to 720 with its taught part) */
  maxProgrammeEcts: 720,
  /** the most a learner takes in one term (ECTS; 30 is a full-time semester) */
  maxTermEcts: 90,
  defaultTermEcts: 30,
  maxPrerequisites: 20,
  maxProgrammeCourses: 500,
  maxCourses: 5000,
  maxOverbookPercent: 100,
  /** a programme's semesters (a doctorate's twelve years at most) and elective groups */
  maxSemester: 24,
  maxGroups: 40,
  /** the learners in one page of the office's registrations (enrol.list_registrations; review 2 S2-R2-18) */
  registrationsPage: 100,
});

/** What the office looks at in a learner's registrations (enrol.list_registrations): over the term's ECTS limit, waiting
 * for a place, in a programme with no course this term, two sections at the same time. */
export const REGISTRATION_PROBLEMS = ['over', 'waiting', 'none', 'clash'] as const;
export type RegistrationProblem = (typeof REGISTRATION_PROBLEMS)[number];

/** two weekly timetables meet at the same time (weekday 1–7, "HH:MM" times) */
export function slotsClash(
  a: readonly { readonly weekday: number; readonly starts: string; readonly ends: string }[],
  b: readonly { readonly weekday: number; readonly starts: string; readonly ends: string }[],
): boolean {
  const m = (t: string): number => {
    const [h, mm] = t.split(':').map(Number);
    return (h ?? 0) * 60 + (mm ?? 0);
  };
  return a.some(x => b.some(y => x.weekday === y.weekday && m(x.starts) < m(y.ends) && m(y.starts) < m(x.ends)));
}

/** ECTS in halves: 0.5, 1, 1.5 … (a whole number of half credits) */
export const isEcts = (n: unknown, min: number, max: number): n is number =>
  typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max && Number.isInteger(n * 2);

export const COURSE_STATUSES = ['active', 'retired'] as const;
export type CourseStatus = (typeof COURSE_STATUSES)[number];

/**
 * The kinds of work a course has (its teaching and assessment components, docs/adr/103): what a catalogue can be filtered
 * by ("has a lab", "no final exam") and what a student sees before registering.
 */
export const COURSE_COMPONENTS = ['lecture', 'tutorial', 'lab', 'seminar', 'project', 'fieldwork', 'coursework', 'exam', 'thesis'] as const;
export type CourseComponent = (typeof COURSE_COMPONENTS)[number];

export interface Course {
  readonly id: string;
  readonly tenantId: string;
  readonly code: string;
  readonly title: string;
  readonly ects: number;
  /** the courses a learner must have completed first, every one of them (ids, in the order given) */
  readonly prerequisites: readonly string[];
  /** the unit (a department, a faculty) that keeps it; null: the institution's */
  readonly unitId: string | null;
  /** its kinds of work (lecture, lab, project, exam …), each once, in the catalogue's order */
  readonly components: readonly CourseComponent[];
  /** a retired course takes no new sections and no registrations; what was earned stays */
  readonly status: CourseStatus;
  readonly updatedBy: string;
  readonly updatedAt: number;
  readonly revision: number;
}

export const PROGRAMME_COURSE_KINDS = ['compulsory', 'elective'] as const;
export type ProgrammeCourseKind = (typeof PROGRAMME_COURSE_KINDS)[number];

export interface ProgrammeCourse {
  readonly courseId: string;
  readonly kind: ProgrammeCourseKind;
  /** the semester of the programme it is taken in (1 the first; absent: any) */
  readonly semester?: number;
  /** the elective group it belongs to (a key of Programme.groups; electives only) */
  readonly group?: string;
}

/** An elective group of a programme ("Electives A: at least 12 ECTS"): its key, its name and the credits it asks for. */
export interface ElectiveGroup {
  readonly key: string;
  readonly name: string;
  /** the credits a learner takes from it at least (absent: none asked) */
  readonly minEcts?: number;
  /** … and at most */
  readonly maxEcts?: number;
}
export const GROUP_KEY_PATTERN = '^[a-z0-9][a-z0-9_-]{0,31}$';

export interface Programme {
  readonly id: string;
  readonly tenantId: string;
  readonly code: string;
  readonly name: string;
  readonly unitId: string | null;
  /** the credits the programme asks for in all */
  readonly ects: number;
  /** the most credits a learner of it registers for in one term */
  readonly maxTermEcts: number;
  readonly courses: readonly ProgrammeCourse[];
  /** its elective groups, each key once */
  readonly groups: readonly ElectiveGroup[];
  readonly status: CourseStatus;
  readonly updatedBy: string;
  readonly updatedAt: number;
  readonly revision: number;
}

/** A learner admitted to a programme (from `from`; `until`: they left it). */
export interface ProgrammeMember {
  readonly tenantId: string;
  readonly programmeId: string;
  readonly personId: string;
  readonly from: number;
  readonly until: number | null;
  readonly admittedBy: string;
}

/** A class offered as a section of a course, for a term; its seats are the intake `intakeId` (S1-ENR). */
export interface CourseSection {
  readonly tenantId: string;
  readonly classId: string;
  readonly courseId: string;
  readonly intakeId: string;
  /** a period of kind term of the school's calendar (S1-HIER); null: no term */
  readonly termId: string | null;
  readonly offeredBy: string;
  readonly offeredAt: number;
  readonly revision: number;
}

/**
 * What a member of the tenant reads of a section to choose it (docs/adr/103): the class's title, its weekly slots and the
 * people who teach it. Read through a security-definer function (inst.section_offerings): a learner who is not in the
 * class yet reads only this of it.
 */
export interface SectionOffering {
  readonly classId: string;
  readonly title: string;
  readonly slots: readonly { readonly weekday: number; readonly starts: string; readonly ends: string }[];
  readonly teacherIds: readonly string[];
}

/* ── the settings of registration (docs/adr/016, the contracts catalogue §3: Β7) ─────────────────────────────────────── */

export const REGISTRATION_SETTINGS = ['enrolment.window', 'enrolment.capacity_policy', 'enrolment.overbook_percent'] as const;
export type RegistrationSettingKey = (typeof REGISTRATION_SETTINGS)[number];
/** where each may be set (the registry's levels): the window per tenant, programme and section, the rest per tenant and section */
export const REGISTRATION_LEVELS: Readonly<Record<RegistrationSettingKey, readonly SettingLevel[]>> = Object.freeze({
  'enrolment.window': ['tenant', 'programme', 'section'],
  'enrolment.capacity_policy': ['tenant', 'section'],
  'enrolment.overbook_percent': ['tenant', 'section'],
});

/** The registration window: days, both included, in the tenant's time zone; dropping ends on dropUntil (else closes). */
export interface RegistrationWindow {
  readonly opens: string;
  readonly closes: string;
  readonly dropUntil?: string;
}

export const CAPACITY_POLICIES = ['hard', 'waitlist', 'overbook_percent'] as const;
export type CapacityPolicy = (typeof CAPACITY_POLICIES)[number];

/** A setting of registration as kept (an assignment of the registry, for the tenant, a programme or a section). */
export interface RegistrationSetting {
  readonly tenantId: string;
  readonly key: RegistrationSettingKey;
  readonly level: 'tenant' | 'programme' | 'section';
  /** the tenant's, programme's or section's (class) id */
  readonly target: string;
  /** null: the assignment is taken away */
  readonly value: unknown;
  readonly lock: boolean;
  readonly setBy: string;
  readonly setAt: number;
}

/* ── what a learner has done (the read port of U1-GRAD) ────────────────────────────────────────────────────────────── */

/** A course a learner registered for: running, completed, or ended otherwise (dropped, withdrawn …). */
export interface CourseRecord {
  readonly courseId: string;
  readonly code: string;
  readonly ects: number;
  readonly classId: string;
  readonly enrolmentId: string;
  readonly termId: string | null;
  /** the enrolment's state: active/suspended (running), graduated (completed), or how it ended */
  readonly state: string;
  /** it ended graduated (archived afterwards too: its history has the graduation) */
  readonly completed: boolean;
  readonly from: number;
  readonly until: number | null;
}

export interface ProgrammeProgress {
  readonly tenantId: string;
  readonly personId: string;
  /** the programmes the learner is or was admitted to */
  readonly programmes: readonly ProgrammeMember[];
  /** every course enrolment the asker may see, oldest first */
  readonly courses: readonly CourseRecord[];
  /** the courses completed (a section's enrolment ended graduated), each once */
  readonly completed: readonly string[];
  /** the ECTS of the completed courses, each course once */
  readonly ectsEarned: number;
}

/** The courses completed (an enrolment of one of its sections ended graduated, archived since or not), each once, and
 *  their ECTS. */
export function earned(records: readonly CourseRecord[]): { readonly completed: string[]; readonly ects: number } {
  const done = new Map<string, number>();
  for (const r of records) if (r.completed && !done.has(r.courseId)) done.set(r.courseId, r.ects);
  return { completed: [...done.keys()], ects: [...done.values()].reduce((n, e) => n + e, 0) };
}

/**
 * Why a registration is refused, or a part of it (ENROL_RULES of src/contracts/enrolment.ts, whose words are
 * `inst.enrol.problem.<rule>` in i18n/inst-enrol): the specification's reasons.
 */
export const REGISTRATION_RULES = [
  'not_a_section',
  'course_retired',
  'window_unset',
  'window_not_open',
  'window_closed',
  'drop_closed',
  'already_registered',
  'already_completed',
  'prerequisite_missing',
  'ects_over_limit',
  'section_full',
  'not_registered',
] as const;
export type RegistrationRule = (typeof REGISTRATION_RULES)[number];

/** The rules of the catalogue (input.constraint with params.rule, words in i18n/inst-enrol). */
export const CATALOGUE_RULES = [
  'code_taken',
  'course_unknown',
  'prerequisite_cycle',
  'prerequisite_self',
  'ects_invalid',
  'programme_unknown',
  'course_twice',
  'term_unknown',
  'setting_invalid',
  'group_unknown',
] as const;
export type CatalogueRule = (typeof CATALOGUE_RULES)[number];

/** the reason code kept (sealed) in the history of an enrolment its learner dropped without saying why */
export const DROP_REASON = 'section_dropped';
