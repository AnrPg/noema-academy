/**
 * A micro-credential's criteria weighed for one learner (plan C1-CRED, docs/adr/104), pure. An outcome's evidence is
 * what the school already records: the gradebook's entries tagged with the outcome (their mean against the class's
 * mastery threshold, as the gradebook shows progress per outcome) and the approved diagnoses after exams (LX-EXAM). The
 * best of them counts. A course's evidence is its completion (U1-PROG) and its final grade in its class's scale.
 */
import type { Criterion, CriterionResult, Evidence } from '../../../../contracts/credentials.ts';

type State = CriterionResult['state'];
const RANK: Readonly<Record<State, number>> = { no_evidence: 0, not_yet: 1, developing: 2, mastered: 3 };
/** a gradebook mean at or above this (basis points) is developing, as an exam's share of the points is (LX-EXAM) */
export const DEVELOPING_BP = 5_000;

export interface OutcomeFacts {
  /** per class: the learner's entries tagged with the outcome, their mean, the class's mastery threshold */
  readonly gradebook: readonly { readonly classId: string; readonly entries: number; readonly mean: number; readonly mastery: number }[];
  /** per exam: the approved diagnosis's state of the outcome */
  readonly exams: readonly { readonly examId: string; readonly state: State }[];
}

export interface CourseFacts {
  readonly completed: boolean;
  /** the final grade in basis points (null: none) and as the scale writes it */
  readonly score: number | null;
  readonly grade: string | null;
  readonly scale: string | null;
}

export interface LearnerFacts {
  readonly outcomes: Readonly<Record<string, OutcomeFacts>>;
  readonly courses: Readonly<Record<string, CourseFacts>>;
}

const gradebookState = (g: OutcomeFacts['gradebook'][number]): State =>
  g.entries === 0 ? 'no_evidence' : g.mean >= g.mastery ? 'mastered' : g.mean >= DEVELOPING_BP ? 'developing' : 'not_yet';

/**
 * Each criterion's result. `threshold`: a course criterion's minimum grade in basis points (null: no minimum, or the
 * scale does not know the grade — then only completion counts).
 */
export function weigh(
  criteria: readonly Criterion[],
  facts: LearnerFacts,
  threshold: (c: Extract<Criterion, { kind: 'course' }>) => number | null,
): CriterionResult[] {
  return criteria.map((criterion, index) => {
    if (criterion.kind === 'outcome') {
      const f = facts.outcomes[criterion.outcomeId] ?? { gradebook: [], exams: [] };
      const evidence: Evidence[] = [
        ...f.gradebook.map(g => ({
          source: 'gradebook' as const,
          classId: g.classId,
          entries: g.entries,
          mean: g.mean,
          mastery: g.mastery,
        })),
        ...f.exams.map(e => ({ source: 'exam' as const, examId: e.examId, state: e.state })),
      ];
      const states = [...f.gradebook.map(gradebookState), ...f.exams.map(e => e.state)];
      const state = states.reduce<State>((best, s) => (RANK[s] > RANK[best] ? s : best), 'no_evidence');
      const met = criterion.min === 'mastered' ? state === 'mastered' : RANK[state] >= RANK.developing;
      return { index, criterion, met, state, evidence };
    }
    const c = facts.courses[criterion.courseId] ?? { completed: false, score: null, grade: null, scale: null };
    const need = criterion.minGrade !== undefined ? threshold(criterion) : null;
    const met = c.completed && (need === null || (c.score !== null && c.score >= need));
    const state: State = met ? 'mastered' : c.completed ? 'developing' : 'no_evidence';
    return { index, criterion, met, state, evidence: [{ source: 'course', completed: c.completed, grade: c.grade, scale: c.scale }] };
  });
}

/** Met when every criterion is; "nearly" when all but one are. */
export function verdict(results: readonly CriterionResult[]): { met: boolean; nearly: boolean; metCount: number } {
  const metCount = results.filter(r => r.met).length;
  return {
    met: results.length > 0 && metCount === results.length,
    nearly: metCount === results.length - 1 && results.length > 1,
    metCount,
  };
}
