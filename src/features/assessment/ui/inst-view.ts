/**
 * The view model of the exams screens (phase 4, UI-4): pure functions from what the server answers to what a screen draws —
 * the view chosen (?view=), exams by kind and by day with their clashes, the blueprint's grid and its gaps, accommodations
 * by learner and by kind, what an accommodation means for the learner, the marking's step, the item analysis' figures,
 * an appeal's history as steps and the diagnosis' rows. No DOM and no words here: unit-tested in inst-view.test.ts.
 */
import type {
  AssessCheckBlueprintOutput,
  AssessGetAppealHistoryOutput,
  AssessGetDiagnosisOutput,
  AssessGetEffectiveAccommodationsOutput,
  AssessGetItemAnalysisOutput,
  AssessGetMarkingQueueOutput,
  AssessListOutput,
} from '../../../contracts/generated/ops-sdk.ts';

export type Exam = AssessListOutput['exams'][number];
export type Sitting = AssessGetEffectiveAccommodationsOutput['sittings'][number];
export type Applied = Sitting['accommodations'][number];
export type ItemStat = NonNullable<AssessGetItemAnalysisOutput['items']>[number];
export type Setup = AssessGetMarkingQueueOutput['setup'];
export type Progress = AssessGetMarkingQueueOutput['progress'];
export type Report = NonNullable<AssessGetDiagnosisOutput['report']>;
export type OutcomeDiag = Report['outcomes'][number];

/** the views of each screen, the owner's choice first (docs: mockups/phase4/CHOICES.md) */
export const VIEWS = {
  list: ['list', 'days'],
  variants: ['pair', 'proof', 'preview'],
  accom: ['learners', 'kinds', 'learner'],
  sheet: ['table', 'one'],
  marking: ['queue', 'reconcile', 'lock'],
  appeal: ['decide', 'history'],
  analysis: ['table', 'cards', 'choices'],
  diagnosis: ['report', 'talk', 'progress'],
} as const;

/** the view the address names (?view=), else the screen's first */
export function pickView<T extends string>(query: Readonly<Record<string, string>>, allowed: readonly T[]): T {
  const v = query['view'];
  return (allowed as readonly string[]).includes(v ?? '') ? (v as T) : (allowed[0] as T);
}

/** the exams of a kind ('' every kind), cancelled ones last */
export function ofKind(exams: readonly Exam[], kind: string): Exam[] {
  return exams.filter(e => !kind || e.kind === kind).sort((a, b) => Number(a.status === 'cancelled') - Number(b.status === 'cancelled'));
}

export interface DayRow {
  readonly day: string;
  readonly exams: readonly Exam[];
  /** the classes with two exams or more that day */
  readonly clashes: readonly string[];
}

/** the days of a calendar view that have exams (called-off ones left out), with each day's clashes */
export function examDays(days: readonly { readonly day: string; readonly exams: readonly Exam[] }[]): DayRow[] {
  const out: DayRow[] = [];
  for (const d of days) {
    const exams = d.exams.filter(e => e.status !== 'cancelled').sort((a, b) => (a.starts ?? '').localeCompare(b.starts ?? ''));
    if (!exams.length) continue;
    const n = new Map<string, number>();
    for (const e of exams) if (e.classId) n.set(e.classId, (n.get(e.classId) ?? 0) + 1);
    out.push({ day: d.day, exams, clashes: [...n].filter(([, k]) => k > 1).map(([c]) => c) });
  }
  return out.sort((a, b) => a.day.localeCompare(b.day));
}

export type Cell = AssessCheckBlueprintOutput['cells'][number];
export interface GridRow {
  readonly outcomeId: string;
  readonly code: string;
  readonly text: string;
  /** one per level of the grid; null where the blueprint asks for nothing */
  readonly cells: readonly (Cell | null)[];
}

/** the blueprint as a grid: outcomes × levels, each cell needed / in the bank; the cells the bank is short of */
export function blueprintGrid(check: AssessCheckBlueprintOutput): { levels: readonly string[]; rows: GridRow[]; gaps: Cell[] } {
  const ids = [...new Set([...check.outcomes.map(o => o.id), ...check.cells.map(c => c.outcomeId)])];
  const rows = ids.map(id => {
    const o = check.outcomes.find(x => x.id === id);
    return {
      outcomeId: id,
      code: o?.code ?? '',
      text: o?.text ?? '',
      cells: check.levels.map(l => check.cells.find(c => c.outcomeId === id && c.level === l) ?? null),
    };
  });
  return { levels: check.levels, rows: rows.filter(r => r.cells.some(Boolean)), gaps: check.cells.filter(c => c.short > 0) };
}

/** a cell's share of the marks every variant carries, smallest value first: how many places take items of each points value */
export const marksMix = (cell: Cell): { points: number; count: number }[] =>
  [...cell.points].sort((a, b) => a.points - b.points).map(({ points, count }) => ({ points, count }));

/** results read while a blind marking's names are hidden: they carry no learner and no code (S2-R2-01) */
export const namesHidden = (results: readonly { code?: string; learnerId?: string }[]): boolean =>
  results.length > 0 && results.every(r => r.learnerId === undefined && r.code === undefined);

/** the learners who have an accommodation at an exam */
export const accommodated = (sittings: readonly Sitting[]): Sitting[] => sittings.filter(s => s.accommodations.length > 0);

/** the accommodations of an exam by kind, each with its learners */
export function byKind(sittings: readonly Sitting[]): { kind: Applied['kind']; learners: { learnerId: string; applied: Applied }[] }[] {
  const out = new Map<Applied['kind'], { learnerId: string; applied: Applied }[]>();
  for (const s of sittings)
    for (const a of s.accommodations) out.set(a.kind, [...(out.get(a.kind) ?? []), { learnerId: s.learnerId, applied: a }]);
  return [...out].map(([kind, learners]) => ({ kind, learners }));
}

/** what an accommodation means for the learner at one exam: minutes instead of the exam's, then each applied one */
export function forYou(
  s: Sitting,
  examMinutes: number,
): ({ key: 'minutes'; minutes: number; of: number } | { key: 'kind'; applied: Applied })[] {
  const lines: ({ key: 'minutes'; minutes: number; of: number } | { key: 'kind'; applied: Applied })[] = [];
  if (s.minutes !== examMinutes) lines.push({ key: 'minutes', minutes: s.minutes, of: examMinutes });
  for (const a of s.accommodations) if (a.decision === 'applied' && a.kind !== 'extra_time') lines.push({ key: 'kind', applied: a });
  return lines;
}

/** every answer marked and agreed: the marks can be locked */
export const lockable = (p: Progress): boolean => p.responses > 0 && p.unmarked === 0 && p.awaitingSecond === 0 && p.disagreements === 0;

/** where the marking is: 0 marking (lock next), 1 locked (reveal next), 2 revealed (release next), 3 released */
export function markingStep(s: Pick<Setup, 'status' | 'revealed'>): 0 | 1 | 2 | 3 {
  if (s.status === 'released') return 3;
  if (s.status === 'finalised') return s.revealed ? 2 : 1;
  return 0;
}

/** a figure the server sends in thousandths (p, point-biserial) as a share; undefined stays undefined */
export const thousandths = (x: number | undefined): number | undefined => (x === undefined ? undefined : x / 1000);

/** the items with a flag still open (to look at), and the rest */
export function needsAction(items: readonly ItemStat[]): { act: ItemStat[]; fine: ItemStat[] } {
  const open = (i: ItemStat) => i.flags.some(f => (i.review?.find(r => r.flag === f)?.status ?? 'open') === 'open');
  return { act: items.filter(open), fine: items.filter(i => !open(i)) };
}

/** an option's share of the learners who answered (0 when none) */
export const optionShare = (chosen: number, n: number): number => (n > 0 ? chosen / n : 0);

export type AppealStep =
  | { readonly key: 'filed'; readonly when: string; readonly by?: string }
  | {
      readonly key: 'mark';
      readonly when: string;
      readonly round: string;
      readonly points: number;
      readonly by?: string;
      readonly current: boolean;
    }
  | { readonly key: 'review'; readonly by?: string }
  | {
      readonly key: 'decided';
      readonly when: string;
      readonly by?: string;
      readonly before: number;
      readonly after?: number;
      readonly upheld: boolean;
    };

/** an appeal from filing to decision: the filing, every mark of its item in order, who reviews it, the decision */
export function appealSteps(h: AssessGetAppealHistoryOutput): AppealStep[] {
  const a = h.appeal;
  const steps: AppealStep[] = [{ key: 'filed', when: a.filedAt, ...(a.filedBy ? { by: a.filedBy } : {}) }];
  const marks = [...h.marks].sort((x, y) => x.markedAt.localeCompare(y.markedAt));
  for (const m of marks)
    steps.push({
      key: 'mark',
      when: m.markedAt,
      round: m.round,
      points: m.points,
      current: m.current,
      ...(m.markedBy ? { by: m.markedBy } : {}),
    });
  if (a.status === 'under_review') steps.push({ key: 'review', ...(a.reviewerId ? { by: a.reviewerId } : {}) });
  if (a.status === 'upheld' || a.status === 'rejected')
    steps.push({
      key: 'decided',
      when: a.decidedAt ?? a.filedAt,
      before: a.before,
      upheld: a.status === 'upheld',
      ...(a.after !== undefined ? { after: a.after } : {}),
      ...(a.decidedBy ? { by: a.decidedBy } : {}),
    });
  return steps;
}

/** the diagnosis per outcome with the outcome's code and words; outcomes with a next step first */
export function diagnosisRows(
  report: Pick<Report, 'outcomes'>,
  outcomes: readonly { readonly id: string; readonly code?: string; readonly text: string }[] = [],
): (OutcomeDiag & { readonly code: string; readonly text: string })[] {
  return report.outcomes
    .map(o => {
      const x = outcomes.find(y => y.id === o.outcomeId);
      return { ...o, code: x?.code ?? '', text: x?.text ?? '' };
    })
    .sort((a, b) => Number(!a.nextStep) - Number(!b.nextStep));
}

/** "a of b" of a performance, or null when there is none */
export const performance = (p: { readonly points: number; readonly max: number } | undefined): { n: number; of: number } | null =>
  p && p.max > 0 ? { n: p.points, of: p.max } : null;
