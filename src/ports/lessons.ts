/**
 * LessonStore (plan S1-CLS, docs/adr/086): a class's groups, video links, live sessions with their questions, devices and
 * answers, and its attendance (lessons, marks, excuses). It runs inside a tenancy unit of work (src/ports/tenancy.ts), as
 * the person named there; row-level security (TABLE_POLICIES in src/contracts/authz.ts) and the triggers of
 * cloud/sql/institutions/047_lessons.sql decide: a class's teachers and the tenant's managers run it, its members read
 * what is theirs, a guardian reads their child's attendance and excuses it, and whoever may `learner.view` in the class's
 * unit or above (inst.person_oversees_class) reads it all. A write the rules refuse throws; a rule of LESSON_RULES throws
 * a NoemaError input.constraint with that rule. Every change of a live session's shared state moves its version on.
 * Memory: src/adapters/memory/lessons.ts; Postgres: src/adapters/postgres/lessons.ts. Contract:
 * src/ports/contract/lessons.contract.ts.
 */
import type {
  AbsenceExcuse,
  AttendanceLesson,
  AttendanceRecord,
  ClassGroup,
  LiveAnswer,
  LiveParticipant,
  LiveQuestion,
  LiveQuestionState,
  LiveSession,
  VideoLink,
} from '../contracts/lessons.ts';

/** How many devices gave one answer to a question (a text question: one row, answer '', the count of answers). */
export interface LiveTally {
  readonly answer: string;
  readonly count: number;
}

export interface LessonStore {
  // ── groups ──
  /** Add groups at once; refused (group_overlap) when a learner would be in two active groups of the class. */
  addGroups(groups: readonly ClassGroup[]): Promise<void>;
  group(id: string): Promise<ClassGroup | null>;
  /** The class's groups the person may read, by number (with dissolved: those too). */
  groups(classId: string, dissolved: boolean): Promise<readonly ClassGroup[]>;
  /** Save a changed group if it is still at `revision` (false otherwise); the same overlap rule. */
  saveGroup(g: ClassGroup, revision: number): Promise<boolean>;

  // ── video links ──
  /** Refused (unique) while the class has another active standing link. */
  addVideoLink(v: VideoLink): Promise<void>;
  videoLink(id: string): Promise<VideoLink | null>;
  /** The class's active links (with removed: those too), standing first, then by start. */
  videoLinks(classId: string, removed: boolean): Promise<readonly VideoLink[]>;
  /** Remove an active link; false when it is not active. */
  removeVideoLink(id: string, at: number): Promise<boolean>;

  // ── live lessons ──
  /** Refused (live_running) while the class has an open session; a join code clash is `unique`. */
  startLive(s: LiveSession): Promise<void>;
  live(id: string): Promise<LiveSession | null>;
  /** The class's open session, if any. */
  openLive(classId: string): Promise<LiveSession | null>;
  /** The tenant's open session with this join code, if the person may see it. */
  liveByCode(tenantId: string, code: string): Promise<LiveSession | null>;
  /** End an open session (its open question closes); false when it has ended. */
  endLive(id: string, at: number): Promise<boolean>;
  /** A new question; refused (question_closed… live_ended) on an ended session, and while another question is open. */
  addQuestion(q: LiveQuestion): Promise<void>;
  question(id: string): Promise<LiveQuestion | null>;
  questions(sessionId: string): Promise<readonly LiveQuestion[]>;
  /** Move a question on (open → closed → revealed, never back); false when it is not in a state that may move there. */
  setQuestionState(id: string, state: LiveQuestionState, at: number): Promise<boolean>;
  /** A device joins (false: it had joined); refused when the session ended (live_ended) or is full (live_full). */
  join(p: LiveParticipant): Promise<boolean>;
  participants(sessionId: string): Promise<readonly LiveParticipant[]>;
  /** Answer, or change the answer, while the question is open (question_closed) and only after joining (live_not_joined). */
  answer(a: LiveAnswer): Promise<void>;
  /** The answers the person may read: all of them for a teacher, a manager or an overseer; a learner their own. */
  answers(sessionId: string): Promise<readonly LiveAnswer[]>;
  /** How many devices gave each answer: for those who run the class, and for every member once it is revealed. */
  tally(questionId: string): Promise<readonly LiveTally[]>;

  // ── attendance ──
  /** Open a lesson's sheet; refused (unique) when the class has a lesson at that time. */
  openLesson(l: AttendanceLesson): Promise<void>;
  lesson(id: string): Promise<AttendanceLesson | null>;
  lessonAt(classId: string, startsAt: number): Promise<AttendanceLesson | null>;
  /** The class's lessons from `from` (inclusive) to `to` (exclusive), oldest first. */
  lessons(classId: string, from: number, to: number): Promise<readonly AttendanceLesson[]>;
  saveLesson(l: AttendanceLesson, revision: number): Promise<boolean>;
  /** Mark a learner (a mark replaces their earlier one for the lesson); lessonAt is copied from the lesson. */
  mark(r: Omit<AttendanceRecord, 'lessonAt'>): Promise<void>;
  /** The marks the person may read in the class from `from` to `to` (of one learner, or all). */
  records(classId: string, from: number, to: number, learnerId: string | null): Promise<readonly AttendanceRecord[]>;
  addExcuses(xs: readonly AbsenceExcuse[]): Promise<void>;
  /** The excuses the person may read in the class that overlap [from, to) (of one learner, or all). */
  excuses(classId: string, from: number, to: number, learnerId: string | null): Promise<readonly AbsenceExcuse[]>;
}
