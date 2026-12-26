/**
 * A class at work (plan S1-CLS, docs/adr/081), context C4: its groups, its video links, its live lessons and its
 * attendance, shared by the operations' schemas, the LessonStore port and its adapters, and the classroom feature.
 *
 *  · Groups: a class's standing groups (tables, lab teams, reading groups). The teacher makes them by hand, or accepts a
 *    proposal the app makes from what the learners know (the class's gradebook), each proposed group with its reason. A
 *    learner is in at most one active group of a class; an assignment's groups may be copied from them (docs/adr/039).
 *  · Video links: a link to a meeting in an outside app (Zoom, Meet, Teams, Jitsi…) for the class or for one lesson; the
 *    app hosts, records and streams no video.
 *  · Live lessons: the teacher sends a question to every device in the room (up to MAX_LIVE_DEVICES learners) and sees
 *    the answers arrive. The state lives in the database, one row a session with a version that every change moves on:
 *    every device reads the same state, and asks again with the version it has (`since`) to learn whether anything moved.
 *  · Attendance: present, late or absent per lesson and learner; a learner checks in with the QR code on the board (it
 *    changes every QR_WINDOW_MS); a guardian's excuse turns an absence in its span into excused (worked out on reading,
 *    so an excuse given before or after the mark counts the same); a summary per learner and class.
 * Everything is behind the tenant's feature switch `lessons` (docs/adr/016): off, refused with switched_off, data kept.
 */
import { MAX_GROUP_SIZE } from './groups.ts';

export { MAX_GROUP_SIZE };
export const CLASS_GROUP_ID_PATTERN = '^cg_[A-Za-z0-9_-]{6,64}$';
export const VIDEO_LINK_ID_PATTERN = '^vl_[A-Za-z0-9_-]{6,64}$';
export const LIVE_SESSION_ID_PATTERN = '^lv_[A-Za-z0-9_-]{6,64}$';
export const LIVE_QUESTION_ID_PATTERN = '^lq_[A-Za-z0-9_-]{6,64}$';
export const LESSON_ID_PATTERN = '^al_[A-Za-z0-9_-]{6,64}$';
export const EXCUSE_ID_PATTERN = '^ax_[A-Za-z0-9_-]{6,64}$';
/** a live session's join code: six digits, one running session of the tenant at a time has it */
export const JOIN_CODE_PATTERN = '^[0-9]{6}$';
/** a check-in code on the board: eight hex digits, good for the window it was made in and the one before */
export const QR_CODE_PATTERN = '^[0-9a-f]{8}$';

export const LESSON_LIMITS = Object.freeze({
  /** active groups of a class */
  maxGroups: 60,
  maxGroupName: 100,
  maxUrl: 2000,
  maxLinkTitle: 120,
  /** a dated meeting is at most this long */
  maxMeetingMs: 12 * 3_600_000,
  maxPrompt: 500,
  minOptions: 2,
  maxOptions: 8,
  maxOption: 120,
  maxTextAnswer: 140,
  /** questions in one live session */
  maxQuestions: 200,
  maxLessonTitle: 120,
  maxNote: 200,
  maxExcuseNote: 300,
  /** an excuse spans at most this many days */
  maxExcuseDays: 31,
  /** QR check-in stays open at most this long */
  maxCheckInMinutes: 120,
  /** a learner who checks in later than this after the start is late (a lesson's own value may differ) */
  lateAfterMinutes: 10,
  /** lessons one summary reads */
  maxLessons: 400,
});

/** The devices (learners) one live session takes: the plan's room of up to 30. */
export const MAX_LIVE_DEVICES = 30;
/** A QR code changes every 30 s; the one before stays good, so a scan at the turn still counts. */
export const QR_WINDOW_MS = 30_000;
/** How soon a device should ask again for the live board: while a question is open, and otherwise. */
export const LIVE_POLL_MS = Object.freeze({ open: 1000, idle: 3000 });

// ── groups ──────────────────────────────────────────────────────────────────────────────────────────────────────────
/** How the app proposes groups: levels mixed in each group, learners with the same gap together, or at random. */
export const GROUP_STRATEGIES = ['mixed', 'same_gap', 'random'] as const;
export type GroupStrategy = (typeof GROUP_STRATEGIES)[number];
/**
 * Why a proposed group is as it is (words: inst.class.group.reason.<code>, i18n/inst-class): mixed levels; mixed with
 * someone strong in the outcome asked about; the same gap (params.outcome); no gap (doing well everywhere); no grades
 * yet; at random.
 */
export const GROUP_REASONS = ['mixed', 'mixed_outcome', 'same_gap', 'no_gap', 'no_data', 'random'] as const;
export type GroupReasonCode = (typeof GROUP_REASONS)[number];

export interface GroupReason {
  readonly strategy: GroupStrategy;
  readonly code: GroupReasonCode;
  /** the outcome it is about (an outcome id of the gradebook), when there is one */
  readonly outcome?: string;
  /** the lowest and highest level in the group, in basis points of the gradebook's scores (mixed) */
  readonly low?: number;
  readonly high?: number;
}

export interface ClassGroup {
  readonly id: string;
  readonly tenantId: string;
  readonly classId: string;
  /** 1, 2, …: the app shows "Group <number>" in the reader's language when it has no name */
  readonly number: number;
  readonly name: string | null;
  /** the learners in it, each in no other active group of the class */
  readonly members: readonly string[];
  /** made by the teacher, or accepted from the app's proposal (then with its reason) */
  readonly origin: 'teacher' | 'proposal';
  readonly reason: GroupReason | null;
  readonly status: 'active' | 'dissolved';
  readonly formedBy: string;
  readonly formedAt: number;
  /** who changed it last (its maker at first) */
  readonly updatedBy: string;
  readonly updatedAt: number;
  readonly dissolvedAt: number | null;
  readonly revision: number;
}

// ── video links ─────────────────────────────────────────────────────────────────────────────────────────────────────
/** The meeting app a link opens, from its host (others: `other`); the screens show its name and icon. */
export const VIDEO_PROVIDERS = ['zoom', 'meet', 'teams', 'webex', 'jitsi', 'bigbluebutton', 'whereby', 'other'] as const;
export type VideoProvider = (typeof VIDEO_PROVIDERS)[number];

export interface VideoLink {
  readonly id: string;
  readonly tenantId: string;
  readonly classId: string;
  readonly url: string;
  readonly provider: VideoProvider;
  readonly title: string | null;
  /** a dated meeting (null: the class's standing link, one at a time) */
  readonly startsAt: number | null;
  readonly endsAt: number | null;
  readonly status: 'active' | 'removed';
  readonly addedBy: string;
  readonly addedAt: number;
  readonly removedAt: number | null;
}

// ── live lessons ────────────────────────────────────────────────────────────────────────────────────────────────────
/** A live session: open, then ended (nothing changes after). */
export const LIVE_STATUSES = ['open', 'ended'] as const;
export type LiveStatus = (typeof LIVE_STATUSES)[number];
/** One option of several; a number; a short text. */
export const LIVE_QUESTION_KINDS = ['choice', 'number', 'text'] as const;
export type LiveQuestionKind = (typeof LIVE_QUESTION_KINDS)[number];
/**
 * A question's state machine: open (answers arrive) → closed (no more answers; the teacher sees them) → revealed (every
 * device sees the counts, and the right answer if the teacher gave one). Pushing the next question closes an open one;
 * ending the session closes it too.
 */
export const LIVE_QUESTION_STATES = ['open', 'closed', 'revealed'] as const;
export type LiveQuestionState = (typeof LIVE_QUESTION_STATES)[number];

export interface LiveSession {
  readonly id: string;
  readonly tenantId: string;
  readonly classId: string;
  readonly joinCode: string;
  readonly status: LiveStatus;
  /** the video link the session offers learners at home (null: none) */
  readonly videoLinkId: string | null;
  readonly startedBy: string;
  readonly startedAt: number;
  readonly endedAt: number | null;
  /** grows with every change of the shared state (a question, an answer, a join, a reveal, the end) */
  readonly version: number;
}

export interface LiveQuestion {
  readonly id: string;
  readonly tenantId: string;
  readonly classId: string;
  readonly sessionId: string;
  /** 1, 2, … in the session */
  readonly number: number;
  readonly kind: LiveQuestionKind;
  readonly prompt: string;
  /** choice: the options, in order */
  readonly options: readonly string[];
  /** the right answer if the teacher gave one: an option's index (choice) or a number (number); never for text */
  readonly correct: string | null;
  /** number: how far from `correct` still counts as right */
  readonly tolerance: number | null;
  readonly state: LiveQuestionState;
  readonly askedBy: string;
  readonly askedAt: number;
  readonly closedAt: number | null;
}

export interface LiveParticipant {
  readonly sessionId: string;
  readonly tenantId: string;
  readonly classId: string;
  readonly learnerId: string;
  readonly joinedAt: number;
}

export interface LiveAnswer {
  readonly questionId: string;
  readonly sessionId: string;
  readonly tenantId: string;
  readonly classId: string;
  readonly learnerId: string;
  /** choice: the option's index; number: the number as typed (a decimal point); text: the words */
  readonly answer: string;
  readonly answeredAt: number;
}

// ── attendance ──────────────────────────────────────────────────────────────────────────────────────────────────────
/** What a teacher (or a check-in) marks. */
export const ATTENDANCE_MARKS = ['present', 'late', 'absent'] as const;
export type AttendanceMark = (typeof ATTENDANCE_MARKS)[number];
/** What a mark reads as: an absence in an excuse's span is excused. */
export const ATTENDANCE_STATUSES = ['present', 'late', 'absent', 'excused'] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];
export const EXCUSE_KINDS = ['illness', 'appointment', 'family', 'other'] as const;
export type ExcuseKind = (typeof EXCUSE_KINDS)[number];

/** A lesson's attendance sheet: the class, when it starts, and its QR check-in. */
export interface AttendanceLesson {
  readonly id: string;
  readonly tenantId: string;
  readonly classId: string;
  readonly startsAt: number;
  readonly title: string | null;
  /** a check-in this many minutes after the start or later is late */
  readonly lateAfterMinutes: number;
  /** QR check-in is open until then (null: closed) */
  readonly checkInUntil: number | null;
  /** the key the QR codes are made with (never leaves the server) */
  readonly qrSecret: string;
  readonly openedBy: string;
  readonly openedAt: number;
  readonly revision: number;
}

export interface AttendanceRecord {
  readonly lessonId: string;
  readonly tenantId: string;
  readonly classId: string;
  readonly learnerId: string;
  /** the lesson's start, copied (a guardian reads their child's marks without the class's lessons) */
  readonly lessonAt: number;
  readonly mark: AttendanceMark;
  readonly minutesLate: number | null;
  readonly note: string | null;
  /** marked by a person (the teacher) or by the learner's own QR check-in */
  readonly source: 'teacher' | 'qr';
  readonly markedBy: string;
  readonly markedAt: number;
}

/** A guardian's (or the school's) excuse for a learner's absences from `from` to `to` in one class. */
export interface AbsenceExcuse {
  readonly id: string;
  readonly tenantId: string;
  readonly classId: string;
  readonly learnerId: string;
  readonly from: number;
  readonly to: number;
  readonly kind: ExcuseKind;
  readonly note: string | null;
  readonly givenBy: string;
  readonly givenAt: number;
}

/**
 * Why a change of a class's groups, links, live lessons or attendance is refused (input.constraint, params.rule): each
 * has its words in i18n/inst-class (inst.class.problem.<rule>).
 */
export const LESSON_RULES = [
  'erasing',
  'not_learner',
  'group_size',
  'group_overlap',
  'too_many_groups',
  'group_dissolved',
  'group_reason',
  'video_url',
  'video_span',
  'video_standing',
  'live_running',
  'live_ended',
  'live_full',
  'live_not_joined',
  'join_code',
  'question_options',
  'question_correct',
  'too_many_questions',
  'no_open_question',
  'question_closed',
  'answer_kind',
  'lesson_time',
  'check_in_closed',
  'check_in_minutes',
  'qr_code',
  'excuse_span',
  'excuse_learner',
  'mark_learner',
] as const;
export type LessonRule = (typeof LESSON_RULES)[number];
