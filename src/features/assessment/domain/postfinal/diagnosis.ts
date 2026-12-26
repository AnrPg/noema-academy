/**
 * The diagnosis after the score is final (plan LX-EXAM, docs/adr/090): pure. A learner's final results at an exam (the
 * items of their variant, the points given, the option chosen, the levels of the rubric's criteria) read per learning
 * outcome, with the evidence's condition as the learner model reads it (ADR 025, LX-DIAG's L2):
 *
 *   independent  a response given alone at a comparable sitting      counts towards the state (mastered … not yet)
 *   supported    a response given with help, or at a sitting whose    shown apart, never counted towards the state
 *                accommodation changes what is measured
 *
 * Misconceptions come from the distractors chosen, as LX-DIAG weighs them: the same wrong model (a tagged misconception)
 * chosen in items of different isomorph families is one piece of evidence per family — one weak, two moderate, three or
 * more strong; a weak one alone never decides a next step. Criteria at the top of their rubric are strengths, at or below
 * half of their points next steps. The same results and map always give the same diagnosis.
 */
import {
  DIAGNOSIS_LIMITS as L,
  type CriterionDiagnosis,
  type DiagnosisMap,
  type DiagnosisState,
  type FinalSitting,
  type LearnerDiagnosis,
  type MisconceptionFinding,
  type NextStepKind,
  type OutcomeDiagnosis,
  type OutcomeResult,
  type SupportLevel,
} from '../../../../contracts/exam-diagnosis.ts';
import { covers, type ShareContract } from '../../../../contracts/share.ts';
import { stampOf } from '../../../assignments/domain/learner-log.ts';

const r2 = (x: number): number => Math.round(x * 100) / 100;
const by =
  <T>(key: (x: T) => string) =>
  (a: T, b: T): number =>
    key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0;

interface Acc {
  points: number;
  max: number;
  pieces: number;
}
interface Mis {
  subtype: string | null;
  families: Set<string>;
  positions: Set<number>;
}

export const stateOf = (r: OutcomeResult | null): DiagnosisState => {
  if (!r || r.max <= 0) return 'no_evidence';
  const share = r.points / r.max;
  return share >= L.mastered ? 'mastered' : share >= L.developing ? 'developing' : 'not_yet';
};
export const supportOf = (families: number): SupportLevel => (families >= 3 ? 'strong' : families === 2 ? 'moderate' : 'weak');

/** The next step of an outcome: a misconception seen twice or more first, then by its state. */
export function nextStepOf(
  state: DiagnosisState,
  misconceptions: readonly MisconceptionFinding[],
  supported: boolean,
): NextStepKind | null {
  if (misconceptions.some(m => m.support !== 'weak')) return 'replace_misconception';
  switch (state) {
    case 'not_yet':
      return 'teach_again';
    case 'developing':
      return 'practise';
    case 'no_evidence':
      return supported ? 'check_again' : null;
    default:
      return null;
  }
}

/** What a learner's results say, per outcome and criterion (the diagnosis without its bookkeeping). */
export function diagnoseSitting(
  s: FinalSitting,
  map: Pick<DiagnosisMap, 'distractors' | 'criteria'> | null,
): Pick<LearnerDiagnosis, 'comparable' | 'outcomes' | 'criteria'> {
  const tags = new Map((map?.distractors ?? []).map(t => [`${t.itemId}|${String(t.version)}|${String(t.option)}`, t]));
  const links = new Map((map?.criteria ?? []).map(c => [c.criterion, c.outcomes]));
  const ind = new Map<string, Acc>();
  const sup = new Map<string, Acc>();
  const mis = new Map<string, Map<string, Mis>>();
  const add = (into: Map<string, Acc>, outcome: string, points: number, max: number): void => {
    const a = into.get(outcome) ?? { points: 0, max: 0, pieces: 0 };
    a.points += points;
    a.max += max;
    a.pieces += 1;
    into.set(outcome, a);
  };
  const outcomes = new Set<string>();
  for (const r of [...s.items].sort((a, b) => a.position - b.position)) {
    const supported = r.supported || !s.comparable;
    for (const o of new Set(r.outcomes)) {
      outcomes.add(o);
      if (r.points !== null) add(supported ? sup : ind, o, r.points, r.maxPoints);
    }
    if (r.kind !== 'choice' || r.choice === null) continue;
    const t = tags.get(`${r.itemId}|${String(r.version)}|${String(r.choice)}`);
    if (!t) continue;
    for (const o of new Set(r.outcomes)) {
      const per = mis.get(o) ?? new Map<string, Mis>();
      const m = per.get(t.misconception) ?? { subtype: null, families: new Set<string>(), positions: new Set<number>() };
      if (m.subtype === null && t.subtype !== null) m.subtype = t.subtype;
      m.families.add(r.family ?? `item:${r.itemId}`);
      m.positions.add(r.position);
      per.set(t.misconception, m);
      mis.set(o, per);
    }
  }
  const criteria: CriterionDiagnosis[] = [];
  for (const c of [...s.criteria].sort(by(x => x.criterion))) {
    const os = [...new Set(links.get(c.criterion) ?? [])].sort();
    for (const o of os) {
      outcomes.add(o);
      add(s.comparable ? ind : sup, o, c.points, c.maxPoints);
    }
    criteria.push(
      Object.freeze({
        criterion: c.criterion,
        title: c.title,
        level: c.level,
        levelLabel: c.levelLabel,
        points: c.points,
        maxPoints: c.maxPoints,
        outcomes: os,
        supported: !s.comparable,
        strength: c.maxPoints > 0 && c.points >= c.maxPoints,
        nextStep: c.points <= c.maxPoints * L.criterionLow,
      }),
    );
  }
  const result = (a: Acc | undefined): OutcomeResult | null => (a ? { points: r2(a.points), max: r2(a.max), pieces: a.pieces } : null);
  const out: OutcomeDiagnosis[] = [...outcomes].sort().map(o => {
    const independent = result(ind.get(o));
    const supported = result(sup.get(o));
    const misconceptions: MisconceptionFinding[] = [...(mis.get(o) ?? new Map<string, Mis>())]
      .map(([misconception, m]) => ({
        misconception,
        subtype: m.subtype,
        families: m.families.size,
        support: supportOf(m.families.size),
        positions: [...m.positions].sort((a, b) => a - b),
      }))
      .sort((a, b) => b.families - a.families || (a.misconception < b.misconception ? -1 : 1));
    const state = stateOf(independent);
    return Object.freeze({
      outcomeId: o,
      independent,
      supported,
      state,
      misconceptions,
      nextStep: nextStepOf(state, misconceptions, supported !== null),
    });
  });
  return { comparable: s.comparable, outcomes: out, criteria };
}

/* ── the report's views ────────────────────────────────────────────────────────────────────────────────────────────── */

export interface TwoColumns {
  /** mastered outcomes and criteria at their top level */
  readonly strengths: readonly ({ readonly outcomeId: string } | { readonly criterion: string })[];
  /** outcomes with a next step and criteria at their low levels */
  readonly nextSteps: readonly ({ readonly outcomeId: string; readonly step: NextStepKind } | { readonly criterion: string })[];
}

/** The report in two columns (view A). */
export function twoColumns(d: Pick<LearnerDiagnosis, 'outcomes' | 'criteria'>): TwoColumns {
  return {
    strengths: [
      ...d.outcomes.filter(o => o.state === 'mastered').map(o => ({ outcomeId: o.outcomeId })),
      ...d.criteria.filter(c => c.strength).map(c => ({ criterion: c.criterion })),
    ],
    nextSteps: [
      ...d.outcomes.filter(o => o.nextStep !== null).map(o => ({ outcomeId: o.outcomeId, step: o.nextStep as NextStepKind })),
      ...d.criteria.filter(c => c.nextStep).map(c => ({ criterion: c.criterion })),
    ],
  };
}

export interface OutcomeSummary {
  readonly outcomeId: string;
  readonly states: Readonly<Record<DiagnosisState, number>>;
  readonly nextSteps: Readonly<Partial<Record<NextStepKind, number>>>;
  /** each misconception seen, with the learners whose evidence supports it at least moderately, and all who chose it */
  readonly misconceptions: readonly {
    readonly misconception: string;
    readonly learners: readonly string[];
    readonly supported: readonly string[];
  }[];
}

/** Each outcome across the learners (view B, and C for one). */
export function outcomeSummaries(ds: readonly Pick<LearnerDiagnosis, 'learnerId' | 'outcomes'>[]): OutcomeSummary[] {
  const ids = [...new Set(ds.flatMap(d => d.outcomes.map(o => o.outcomeId)))].sort();
  return ids.map(outcomeId => {
    const states: Record<DiagnosisState, number> = { mastered: 0, developing: 0, not_yet: 0, no_evidence: 0 };
    const steps: Partial<Record<NextStepKind, number>> = {};
    const mis = new Map<string, { learners: Set<string>; supported: Set<string> }>();
    for (const d of ds) {
      const o = d.outcomes.find(x => x.outcomeId === outcomeId);
      if (!o) continue;
      states[o.state]++;
      if (o.nextStep !== null) steps[o.nextStep] = (steps[o.nextStep] ?? 0) + 1;
      for (const m of o.misconceptions) {
        const e = mis.get(m.misconception) ?? { learners: new Set<string>(), supported: new Set<string>() };
        e.learners.add(d.learnerId);
        if (m.support !== 'weak') e.supported.add(d.learnerId);
        mis.set(m.misconception, e);
      }
    }
    return {
      outcomeId,
      states,
      nextSteps: steps,
      misconceptions: [...mis]
        .map(([misconception, e]) => ({ misconception, learners: [...e.learners].sort(), supported: [...e.supported].sort() }))
        .sort((a, b) => b.learners.length - a.learners.length || (a.misconception < b.misconception ? -1 : 1)),
    };
  });
}

/* ── the learner model: the events their learning log takes ────────────────────────────────────────────────────────── */

/** What the learner's device appends to their log (as a graded assignment's, docs/adr/041). */
export interface DiagnosisLogEvent {
  readonly type: 'tutor.exercise_graded';
  readonly id: string;
  readonly subject: string;
  readonly item: string;
  readonly hlc: string;
  readonly data: { readonly ok: boolean; readonly score: number };
}

/**
 * The events of an approved diagnosis that count for the learner's own model: one per outcome with independent evidence
 * and a subject of the learning log, graded (right from half of the points), only when an accepted share contract of the
 * learner (in the exam's class, or any class) names tutor.exercise_graded and covers the subject at the finalisation's time.
 * Supported performance is never sent as graded evidence.
 */
export function diagnosisLogEvents(
  d: LearnerDiagnosis,
  subjects: ReadonlyMap<string, string>,
  contracts: readonly ShareContract[],
): DiagnosisLogEvent[] {
  if (d.status !== 'approved') return [];
  const out: DiagnosisLogEvent[] = [];
  for (const o of d.outcomes) {
    const subject = subjects.get(o.outcomeId);
    if (!subject || !o.independent || o.independent.max <= 0) continue;
    const score = Math.round(Math.min(1, Math.max(0, o.independent.points / o.independent.max)) * 1000) / 1000;
    const e: DiagnosisLogEvent = {
      type: 'tutor.exercise_graded',
      id: `exam-${d.examId}-${o.outcomeId}-${String(d.round)}`.replace(/[^A-Za-z0-9._:-]/g, '_').slice(0, 120),
      subject,
      item: `exam:${d.examId}:${o.outcomeId}`,
      hlc: stampOf(d.finalisedAt),
      data: { ok: score >= 0.5, score },
    };
    const allowed = contracts.some(
      c => c.status === 'accepted' && c.personId === d.learnerId && (c.classId === null || c.classId === d.classId) && covers(c, e),
    );
    if (allowed) out.push(e);
  }
  return out;
}
