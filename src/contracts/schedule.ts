/**
 * A class's schedule (plan D1-SYL, docs/adr/080), shared by the operations' schemas (catalog/schedule.ts), the
 * ScheduleStore port and its adapters, and the planning feature.
 *
 *  · The syllabus: a Roadmap attached to a class (C4-SPACE, class.attach_roadmap) becomes the class's plan of study with
 *    its steps in order (the teacher's app names them: the server never reads a Roadmap's content), each with the day it
 *    is taught (a LocalDay of the tenant, or none yet).
 *  · The publication schedule: a Roadmap of the syllabus, or one of its steps, opens to the class's learners at an exact
 *    wall-clock time of the tenant's time zone — a day (LocalDay) and a time (HH:MM) — kept with the instant it stands
 *    for (`opensAt`). The instant is worked out once, DST-safe: a time the clock skips that day (spring forward) opens
 *    when the clock jumps over it, shifted by the gap; a time it passes twice (fall back) opens the first time.
 *  · The timetable: the weekly slots of a class (a weekday, a start and an end in the tenant's time zone, its teacher and
 *    its room), valid from a day until a day. Its meetings are the lessons it gives: one per slot on every school day of
 *    the class's calendar (S1-HIER: holidays, days outside a term and days that are not school days are skipped). A
 *    meeting with a room holds a reservation of that room (S1-HIER), so a room is never double-booked; a teacher and a
 *    class are never in two meetings at once (exclusion constraints in the database).
 */
import { CLASS_ID_PATTERN, ROADMAP_ID_PATTERN } from './classroom.ts';

export { CLASS_ID_PATTERN, ROADMAP_ID_PATTERN };
/** A Roadmap step's id, as the Roadmap names it (its map's node id). */
export const STEP_ID_PATTERN = '^[A-Za-z0-9_.:-]{1,80}$';
export const SLOT_ID_PATTERN = '^ts_[A-Za-z0-9_-]{6,64}$';
export const MEETING_ID_PATTERN = '^mt_[A-Za-z0-9_-]{6,64}$';
/** a wall-clock time of the day, HH:MM (00:00–23:59) */
export const CLOCK_PATTERN = '^([01]\\d|2[0-3]):[0-5]\\d$';

export const SCHEDULE_LIMITS = Object.freeze({
  maxSteps: 500,
  maxStepTitle: 200,
  maxSlots: 40,
  /** the longest a timetable runs, in days (a school year and its edges) */
  maxTimetableDays: 400,
  /** the most meetings one timetable gives */
  maxMeetings: 3000,
  /** the widest window a timetable or a release schedule is read in, in days */
  maxReadDays: 62,
  /** the most steps given to one lesson when steps are spread over the lessons */
  maxPerMeeting: 10,
  /** the furthest a spread looks for school days, in days */
  maxSpreadDays: 400,
});

export interface SyllabusStep {
  readonly stepId: string;
  readonly title: string;
  /** the day it is taught, in the tenant's time zone (null: not dated yet) */
  readonly on: string | null;
}

/** A Roadmap of a class as its syllabus: its steps in order, each with its day. */
export interface Syllabus {
  readonly tenantId: string;
  readonly classId: string;
  readonly roadmapId: string;
  readonly steps: readonly SyllabusStep[];
  readonly updatedBy: string;
  readonly updatedAt: number;
  /** grows by one on every save (0: none yet) */
  readonly revision: number;
}

/** When a Roadmap of the syllabus (stepId null) or one of its steps opens to the class's learners. */
export interface ContentRelease {
  readonly tenantId: string;
  readonly classId: string;
  readonly roadmapId: string;
  /** null: the whole Roadmap */
  readonly stepId: string | null;
  /** the day and the wall-clock time in `timeZone` (the tenant's when it was scheduled) */
  readonly on: string;
  readonly at: string;
  readonly timeZone: string;
  /** the instant those stand for (epoch ms): the content is open from it on */
  readonly opensAt: number;
  readonly scheduledBy: string;
  readonly scheduledAt: number;
}

/** A weekly slot of a class's timetable. */
export interface TimetableSlot {
  readonly id: string;
  /** ISO weekday: 1 Monday … 7 Sunday */
  readonly weekday: number;
  /** HH:MM in the tenant's time zone, starts < ends (a lesson ends the day it starts) */
  readonly starts: string;
  readonly ends: string;
  readonly teacherId: string;
  /** the room (S1-HIER resource) it is held in (null: none) */
  readonly resourceId: string | null;
}

export interface Timetable {
  readonly tenantId: string;
  readonly classId: string;
  readonly timeZone: string;
  /** the first and the last day it gives lessons on, both included */
  readonly from: string;
  readonly until: string;
  readonly slots: readonly TimetableSlot[];
  readonly setBy: string;
  readonly setAt: number;
  readonly revision: number;
}

export const MEETING_STATUSES = ['active', 'cancelled'] as const;
export type MeetingStatus = (typeof MEETING_STATUSES)[number];

/** A lesson of a class's timetable on a day. */
export interface Meeting {
  readonly id: string;
  readonly tenantId: string;
  readonly classId: string;
  readonly slotId: string;
  /** the day, in the tenant's time zone */
  readonly day: string;
  /** epoch ms, [startsAt, endsAt) */
  readonly startsAt: number;
  readonly endsAt: number;
  readonly teacherId: string;
  readonly resourceId: string | null;
  /** the room's reservation (S1-HIER) while the meeting holds the room */
  readonly reservationId: string | null;
  readonly status: MeetingStatus;
  readonly cancelledBy: string | null;
  readonly cancelledAt: number | null;
}

/**
 * Why a change of a class's schedule is refused (input.constraint, params.rule): each has its words in i18n/inst-plan
 * (inst.plan.schedule.problem.<rule>).
 */
export const SCHEDULE_RULES = [
  'not_attached',
  'steps',
  'step_unknown',
  'no_days',
  'release_time',
  'timetable_dates',
  'slot_times',
  'slot_overlap',
  'not_school_day',
  'teacher_not_staff',
  'teacher_clash',
  'room_clash',
  'too_many_meetings',
  'range',
  'one_view',
  'erasing',
] as const;
export type ScheduleRule = (typeof SCHEDULE_RULES)[number];
