/**
 * Attendance (plan S1-CLS, docs/adr/081), pure.
 *
 *  · A mark: present, late (with the minutes) or absent, per lesson and learner; the last mark counts.
 *  · QR check-in: the board shows a code that changes every QR_WINDOW_MS, made from the lesson's secret and the window
 *    (HMAC-SHA-256, its first 8 hex digits): a photo of an old code is good for a minute at most. The code of the window
 *    before stays good, so a scan at the turn still counts. A check-in after the lesson's late threshold marks late.
 *  · An excuse: a guardian's (or the school's) note for a learner's absences from one moment to another; an absence in
 *    its span reads as excused — worked out on reading, so an excuse given before or after the mark counts the same, and
 *    the mark itself never changes.
 *  · A summary per learner (and for the class): lessons, present, late, absent, excused, and the share present (late
 *    counts as present; excused lessons are left out of the share).
 */
import {
  LESSON_LIMITS as L,
  QR_WINDOW_MS,
  type AbsenceExcuse,
  type AttendanceLesson,
  type AttendanceMark,
  type AttendanceRecord,
  type AttendanceStatus,
} from '../../../contracts/lessons.ts';

/** HMAC-SHA-256 of a message under a hex key, as hex (the composition gives WebCrypto's). */
export type HmacHex = (keyHex: string, message: string) => Promise<string>;

export const qrWindow = (at: number): number => Math.floor(at / QR_WINDOW_MS);

/** The code the board shows in a window. */
export async function qrCode(hmac: HmacHex, lesson: Pick<AttendanceLesson, 'id' | 'qrSecret'>, window: number): Promise<string> {
  return (await hmac(lesson.qrSecret, `${lesson.id}:${String(window)}`)).slice(0, 8);
}

/** Whether a code scanned at `at` is the one of this window or of the one before. */
export async function qrAccepts(
  hmac: HmacHex,
  lesson: Pick<AttendanceLesson, 'id' | 'qrSecret'>,
  code: string,
  at: number,
): Promise<boolean> {
  const w = qrWindow(at);
  const [now, before] = await Promise.all([qrCode(hmac, lesson, w), qrCode(hmac, lesson, w - 1)]);
  return code === now || code === before;
}

/** What a check-in at `at` marks: present, or late with the minutes after the start. */
export function checkInMark(
  lesson: Pick<AttendanceLesson, 'startsAt' | 'lateAfterMinutes'>,
  at: number,
): { mark: AttendanceMark; minutesLate: number | null } {
  const minutes = Math.floor((at - lesson.startsAt) / 60_000);
  return minutes >= lesson.lateAfterMinutes
    ? { mark: 'late', minutesLate: Math.min(minutes, 600) }
    : { mark: 'present', minutesLate: null };
}

/** Whether the lesson's QR check-in is open at `at`. */
export const checkInOpen = (lesson: Pick<AttendanceLesson, 'checkInUntil'>, at: number): boolean =>
  lesson.checkInUntil !== null && at <= lesson.checkInUntil;

/** The excuse that covers a moment, if any (the earliest given). */
export const excuseFor = (excuses: readonly AbsenceExcuse[], learnerId: string, at: number): AbsenceExcuse | undefined =>
  excuses
    .filter(x => x.learnerId === learnerId && x.from <= at && at < x.to)
    .sort((a, b) => a.givenAt - b.givenAt || a.id.localeCompare(b.id))[0];

/** What a mark reads as: an absence an excuse covers is excused. */
export function statusOf(
  r: Pick<AttendanceRecord, 'mark' | 'learnerId' | 'lessonAt'>,
  excuses: readonly AbsenceExcuse[],
): AttendanceStatus {
  return r.mark === 'absent' && excuseFor(excuses, r.learnerId, r.lessonAt) ? 'excused' : r.mark;
}

export interface AttendanceSummary {
  readonly lessons: number;
  readonly present: number;
  readonly late: number;
  readonly absent: number;
  readonly excused: number;
  /** present or late, of the lessons not excused, in basis points (null: none counts) */
  readonly rate: number | null;
}

export function summarise(statuses: readonly AttendanceStatus[]): AttendanceSummary {
  const n = (s: AttendanceStatus) => statuses.filter(x => x === s).length;
  const present = n('present');
  const late = n('late');
  const absent = n('absent');
  const counted = present + late + absent;
  return {
    lessons: statuses.length,
    present,
    late,
    absent,
    excused: n('excused'),
    rate: counted ? Math.round(((present + late) * 10_000) / counted) : null,
  };
}

/** Why an excuse's span is wrong (null: it is good). */
export const excuseSpanProblem = (from: number, to: number): 'excuse_span' | null =>
  to > from && to - from <= L.maxExcuseDays * 86_400_000 ? null : 'excuse_span';
