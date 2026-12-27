/**
 * The measures of a quality-assurance pack (plan U1-QA, docs/adr/106), worked out from the facts the application reads
 * (each with the caller's rights) for a programme, its terms and an as-of instant. Pure and deterministic: the same
 * facts give the same numbers. Every measure about learners says how many learners it stands on (`learners`), so the
 * pack can suppress it below the minimum group; a measure with nothing to stand on is null (the gap check names it).
 * Nothing here is about one teacher: the staff are counted together.
 */
import type { AttendanceStatus } from '../../../../contracts/lessons.ts';
import type { CourseRecord, Programme, ProgrammeMember } from '../../../../contracts/programmes.ts';
import type { Course } from '../../../../contracts/programmes.ts';
import type { EvaluationAnswer, Question } from '../../../../contracts/school-reports.ts';
import type { QaBin, QaMeasure, QaValue } from '../../../../contracts/qa-exports.ts';
import { binned, meanOf, mergeBins, shareOf } from '../k-anon.ts';

/** A measure's value and the number of learners it stands on (0: not about learners, or none). */
export interface Measured {
  readonly value: QaValue;
  readonly learners: number;
}
export type Measures = Partial<Record<QaMeasure, Measured>>;

const plain = (value: QaValue): Measured => ({ value, learners: 0 });
/** a measure about learners: a count may be 0 (nobody), a rate or a mean with nothing under it is null */
const about = (value: QaValue, learners: number): Measured => ({ value, learners });
/** ECTS to the nearest tenth (credits come in halves; a mean may not) */
const tenth = (x: number): number => Math.round(x * 10) / 10;
/** the median of whole numbers, rounded (null: none) */
export function median(xs: readonly number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? (s[mid] as number) : Math.round(((s[mid - 1] as number) + (s[mid] as number)) / 2);
}
const DAY_MS = 86_400_000;
/** whole months between two instants (a month: 30.4375 days, a Gregorian year's twelfth) */
export const monthsBetween = (from: number, to: number): number => Math.max(0, Math.round((to - from) / (DAY_MS * 30.4375)));

/** The programme as defined: its ECTS and its compulsory and elective courses (U1-PROG). */
export function structureMeasures(p: Programme, courses: readonly Course[]): Measures {
  const ects = new Map(courses.map(c => [c.id, c.ects]));
  const of = (kind: 'compulsory' | 'elective') => p.courses.filter(c => c.kind === kind);
  const sum = (kind: 'compulsory' | 'elective') => tenth(of(kind).reduce((s, c) => s + (ects.get(c.courseId) ?? 0), 0));
  return {
    ects_required: plain(p.ects),
    max_term_ects: plain(p.maxTermEcts),
    courses_compulsory: plain(of('compulsory').length),
    courses_elective: plain(of('elective').length),
    ects_compulsory: plain(sum('compulsory')),
    ects_elective: plain(sum('elective')),
  };
}

/**
 * Who is admitted (U1-PROG), as of `until` (exclusive): admitted and not left by then (active), admitted in the period
 * [from, until), and whose admission ended in it (left, for any reason: graduating, moving, dropping out).
 */
export function cohortMeasures(members: readonly ProgrammeMember[], from: number, until: number): Measures {
  const people = (pick: (m: ProgrammeMember) => boolean) => new Set(members.filter(pick).map(m => m.personId)).size;
  const active = people(m => m.from < until && (m.until === null || m.until >= until));
  const admitted = people(m => m.from >= from && m.from < until);
  const left = people(m => m.until !== null && m.until >= from && m.until < until);
  return {
    learners_active: about(active, active),
    learners_admitted: about(admitted, admitted),
    learners_left: about(left, left),
  };
}

/**
 * Registrations of the programme's learners in its courses' sections of the pack's terms (U1-PROG), as of `until`:
 * how many, the share of those ended by then that were completed, and the ECTS completed per learner registered.
 */
export function registrationMeasures(
  records: ReadonlyMap<string, readonly CourseRecord[]>,
  courseIds: ReadonlySet<string>,
  termIds: ReadonlySet<string>,
  until: number,
  sections: number,
): Measures {
  let registrations = 0;
  let ended = 0;
  let completed = 0;
  const registered = new Set<string>();
  const endedBy = new Set<string>();
  let ects = 0;
  for (const [personId, rs] of [...records].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))) {
    const done = new Set<string>();
    for (const r of rs) {
      if (!courseIds.has(r.courseId) || r.termId === null || !termIds.has(r.termId) || r.from >= until) continue;
      registrations++;
      registered.add(personId);
      if (r.until === null || r.until >= until) continue;
      ended++;
      endedBy.add(personId);
      if (!r.completed) continue;
      completed++;
      if (!done.has(r.courseId)) {
        done.add(r.courseId);
        ects += r.ects;
      }
    }
  }
  if (sections === 0)
    return {
      sections_offered: plain(null),
      course_registrations: about(null, 0),
      course_completion_rate: about(null, 0),
      ects_earned_per_learner: about(null, 0),
    };
  return {
    sections_offered: plain(sections),
    course_registrations: about(registrations, registered.size),
    course_completion_rate: about(shareOf(completed, ended), endedBy.size),
    ects_earned_per_learner: about(registered.size ? tenth(ects / registered.size) : null, registered.size),
  };
}

/** One learner's final grade in one section (basis points) and whether it passes its class's scale (null: no scale). */
export interface FinalOf {
  readonly learnerId: string;
  readonly final: number;
  readonly passes: boolean | null;
}

/**
 * S1-REP's results over the sections: final grades, the share passing, their mean and distribution (small bins merged).
 * The distribution counts learners, not grades: each learner once, at the mean of their finals over the pack's sections,
 * so the minimum group of a bin is a group of people (phase-5 review S1-22).
 */
export function resultsMeasures(finals: readonly FinalOf[]): Measures {
  const byLearner = new Map<string, number[]>();
  for (const f of finals) byLearner.set(f.learnerId, [...(byLearner.get(f.learnerId) ?? []), f.final]);
  const learners = byLearner.size;
  const judged = finals.filter(f => f.passes !== null);
  const bins: QaBin[] = mergeBins(binned([...byLearner.values()].map(xs => meanOf(xs) as number)));
  return {
    final_grades: about(finals.length ? finals.length : null, learners),
    pass_rate: about(shareOf(judged.filter(f => f.passes).length, judged.length), new Set(judged.map(f => f.learnerId)).size),
    grade_mean: about(meanOf(finals.map(f => f.final)), learners),
    grade_distribution: about(finals.length ? bins : null, learners),
  };
}

/** S1-REP's attendance over the sections: lessons held and the share present or late of the marks not excused. */
export function attendanceMeasures(
  lessons: number,
  marks: readonly { readonly learnerId: string; readonly status: AttendanceStatus }[],
): Measures {
  const counted = marks.filter(m => m.status !== 'excused');
  const present = counted.filter(m => m.status === 'present' || m.status === 'late').length;
  return {
    lessons_held: plain(lessons > 0 ? lessons : null),
    attendance_rate: about(shareOf(present, counted.length), new Set(counted.map(m => m.learnerId)).size),
  };
}

/** The staff who teach the sections, counted together, and the learners registered per teacher (×100). */
export function staffMeasures(staff: number, learners: number): Measures {
  return {
    teaching_staff: plain(staff > 0 ? staff : null),
    learners_per_teacher: about(staff > 0 ? Math.round((learners * 100) / staff) : null, staff > 0 ? learners : 0),
  };
}

/** An evaluation of a section: its questions and, once shown (closed, at least the minimum answered), its answers. */
export interface EvaluationFacts {
  readonly questions: readonly Question[];
  /** null: not shown (too few answers, or not the reader's) */
  readonly answers: readonly Pick<EvaluationAnswer, 'values'>[] | null;
}

/** S1-REP's anonymous evaluations of the sections: held, shown, the answers of the shown ones and their Likert mean (×100). */
export function evaluationMeasures(evaluations: readonly EvaluationFacts[]): Measures {
  const shown = evaluations.filter(e => e.answers !== null);
  const answers = shown.reduce((s, e) => s + (e.answers?.length ?? 0), 0);
  const points: number[] = [];
  for (const e of shown)
    for (const q of e.questions.filter(x => x.kind === 'likert'))
      for (const a of e.answers ?? []) {
        const v = a.values[q.id];
        if (typeof v === 'number') points.push(v);
      }
  return {
    evaluations_held: plain(evaluations.length > 0 ? evaluations.length : null),
    evaluations_shown: plain(evaluations.length > 0 ? shown.length : null),
    evaluation_answers: about(shown.length ? answers : null, answers),
    evaluation_likert_mean: about(points.length ? Math.round((points.reduce((s, p) => s + p, 0) * 100) / points.length) : null, answers),
  };
}

/** A transcript of the programme issued in the period with the audit met: who, and when. */
export interface GraduateFacts {
  readonly personId: string;
  readonly issuedAt: number;
}

/**
 * U1-GRAD's graduates: learners with a transcript of the programme issued in the period whose audit was met (each once,
 * their first), and the median months from their admission to it.
 */
export function graduateMeasures(transcripts: readonly GraduateFacts[], members: readonly ProgrammeMember[]): Measures {
  const first = new Map<string, number>();
  for (const t of transcripts) first.set(t.personId, Math.min(first.get(t.personId) ?? t.issuedAt, t.issuedAt));
  const months: number[] = [];
  for (const [personId, at] of first) {
    const admitted = members.filter(m => m.personId === personId && m.from <= at).map(m => m.from);
    if (admitted.length) months.push(monthsBetween(Math.min(...admitted), at));
  }
  return {
    graduates: about(first.size, first.size),
    time_to_degree_months: about(median(months), months.length),
  };
}

/** U1-GRAD's rule of the programme: whether a version was published by then, and how many. */
export function ruleMeasures(hasRule: boolean, versionsPublished: number): Measures {
  return {
    graduation_rule_published: plain(hasRule && versionsPublished > 0 ? 1 : 0),
    graduation_rule_versions: plain(versionsPublished),
  };
}
