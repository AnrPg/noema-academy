/**
 * Accommodations at an exam (plan S1-ASM, docs/adr/087), a Decorator on the exam's delivery: the accommodations of the
 * student record (S1-ENR) that hold on the exam's day in the setting `exams` are applied to the learner's sitting. One that
 * changes nothing the exam measures is applied without anyone doing anything; one that does (a reader in a reading test,
 * a scribe in a spelling test) waits for a person, who applies it — the result is then flagged not comparable — or
 * declines it. Extra time and rest breaks lengthen the learner's minutes; a separate room gives them a room of their own.
 * Pure.
 */
import type { Accommodation, Construct } from '../../../contracts/enrolment.ts';
import type { AppliedAccommodation } from '../../../contracts/exams.ts';
import { accommodationsOn, measurementFlags } from '../../enrolment/domain/record.ts';

export interface Decision {
  readonly decision: 'apply' | 'decline';
  readonly by: string;
  readonly at: number;
}

export interface Effective {
  readonly applied: AppliedAccommodation[];
  readonly minutes: number;
  readonly accommodated: boolean;
  readonly comparable: boolean;
  readonly pending: boolean;
  /** an applied accommodation asks for a room of their own */
  readonly separateRoom: boolean;
}

/**
 * The minutes a learner has: the exam's, with the largest extra time applied, and rest breaks for every hour begun of the
 * extended time (the hours the learner actually sits, S2-18).
 */
export function minutesWith(base: number, applied: readonly AppliedAccommodation[]): number {
  const on = applied.filter(a => a.decision === 'applied');
  const extra = Math.max(0, ...on.map(a => (a.kind === 'extra_time' ? (a.extraTimePercent ?? 0) : 0)));
  const breaks = Math.max(0, ...on.map(a => (a.kind === 'rest_breaks' ? (a.breakMinutesPerHour ?? 0) : 0)));
  const extended = Math.ceil((base * (100 + extra)) / 100);
  return extended + breaks * Math.ceil(extended / 60);
}

/**
 * What applies to a learner at an exam on `day` that measures `measures`: each accommodation that holds, with its
 * decision — a person's decision now, else the one taken before (while what it changes is the same), else applied when it
 * changes nothing measured and pending when it does.
 */
export function applyTo(
  base: number,
  day: string,
  measures: readonly Construct[],
  record: readonly Accommodation[],
  before: readonly AppliedAccommodation[],
  decisions: ReadonlyMap<string, Decision>,
): Effective {
  const holding = accommodationsOn(record, day, 'exams');
  const applied = measurementFlags(holding, measures).map(({ accommodation: a, constructs }): AppliedAccommodation => {
    const now = decisions.get(a.id);
    const was = before.find(b => b.accommodationId === a.id);
    const same = was !== undefined && was.constructs.join(',') === constructs.join(',') && was.kind === a.kind;
    const decision: AppliedAccommodation['decision'] = now
      ? now.decision === 'apply'
        ? 'applied'
        : 'declined'
      : same && was.decision !== 'pending'
        ? was.decision
        : constructs.length
          ? 'pending'
          : 'applied';
    return {
      accommodationId: a.id,
      kind: a.kind,
      ...(a.extraTimePercent !== undefined ? { extraTimePercent: a.extraTimePercent } : {}),
      ...(a.textScalePercent !== undefined ? { textScalePercent: a.textScalePercent } : {}),
      ...(a.breakMinutesPerHour !== undefined ? { breakMinutesPerHour: a.breakMinutesPerHour } : {}),
      constructs,
      decision,
      decidedBy: now ? now.by : same ? was.decidedBy : null,
      decidedAt: now ? now.at : same ? was.decidedAt : null,
    };
  });
  const on = applied.filter(a => a.decision === 'applied');
  return {
    applied,
    minutes: minutesWith(base, applied),
    accommodated: on.length > 0,
    comparable: !on.some(a => a.constructs.length > 0),
    pending: applied.some(a => a.decision === 'pending'),
    separateRoom: on.some(a => a.kind === 'separate_room'),
  };
}
