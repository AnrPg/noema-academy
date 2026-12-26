/**
 * The training rules — one place for them (docs/adr/063, 099): patterns in the teacher's own classes (the class picture
 * of docs/adr/047, worked out as they may read it, with its k-anonymity), in their own work (their lesson plans, their
 * predictions, their reflections, the reteaching lessons of their classes, the distractors of their classes' exercises)
 * and in their own training, each turned into a suggestion: the pattern's code, the technique to learn (a catalogue
 * term) and the unit that teaches it (the catalogue axis the term belongs to), scenarios to practise it (chosen by their
 * terms, never by fixed ids), and how much evidence shows it. Two readers: tdev.get_training_suggestions lists them all,
 * and the teacher's advisor (advisor.ts) proposes one of them a week. A suggestion names no learner, no exercise and no
 * subject; it is never a score, rank or grade of the teacher.
 */
import { TRAINING_PATTERNS, type TrainingPattern } from '../../../contracts/tdev-reflection.ts';
import type { Scenario } from '../../../contracts/tdev.ts';
import type { DiagnosticProfile, Progress } from './profile.ts';

/** What one class of the teacher's picture shows (counts only). */
export interface ClassPattern {
  /** items where the class gets stuck (each over at least 5 learners) */
  readonly stuck: number;
  /** of them, those with one wrong answer most give */
  readonly commonWrong: number;
  /** groups of at least 5 learners who still give the same wrong answer */
  readonly reteach: number;
  /** learners who need help */
  readonly needHelp: number;
  /** the class (an evidence id of the advisor's record; never shown by get_training_suggestions) */
  readonly classId?: string;
}

/** What the teacher's own work shows (docs/adr/099; D §7.7): ids of the teacher's own records, never a learner's. */
export interface TeacherPatterns {
  /** wrong answers a reteaching lesson was planned for that at least K_MIN learners still give since: the lessons */
  readonly afterReteach: { readonly reteaches: readonly string[]; readonly classes: number };
  /** the teacher's lesson plans in the window, and those whose pedagogy has no retrieval and no spacing term */
  readonly plans: { readonly total: number; readonly withoutRetrieval: readonly string[] };
  /** wrong options of their classes' exercises that (almost) nobody picks (the quality analysis' `unused`, docs/adr/048) */
  readonly unusedDistractors: { readonly options: number; readonly classes: readonly string[] };
  /** plans whose only feedback is praise (no task, process or self-regulation feedback term) */
  readonly feedbackSelf: readonly string[];
  /** their predictions compared with the class (docs/adr/064): how many, and their mean bias (predicted − actual) */
  readonly predictions: { readonly compared: readonly string[]; readonly biasBp: number };
  /** their reflections in the window, and those on lessons that did not go as planned */
  readonly reflections: { readonly total: number; readonly offPlan: readonly string[] };
}

export const NO_TEACHER_PATTERNS: TeacherPatterns = Object.freeze({
  afterReteach: { reteaches: [], classes: 0 },
  plans: { total: 0, withoutRetrieval: [] },
  unusedDistractors: { options: 0, classes: [] },
  feedbackSelf: [],
  predictions: { compared: [], biasBp: 0 },
  reflections: { total: 0, offPlan: [] },
});

export const SUGGESTION_CODES = TRAINING_PATTERNS;
export type SuggestionCode = TrainingPattern;

/** The technique each pattern teaches: a catalogue term and its axis (the unit; checked against the catalogue's release). */
export const TECHNIQUES: Readonly<Record<string, string>> = Object.freeze({
  'error-analysis': 'learning-theory',
  'testing-effect-retrieval-practice': 'principle',
  scaffolding: 'learning-theory',
  'diagnostic-test': 'assessment-type',
  'cognitive-conflict': 'instructional-strategy',
  'feedback-model': 'principle',
  'assessment-for-learning': 'assessment-type',
  'exit-ticket': 'assessment-type',
});

/** a plan that practises retrieval or spacing has one of these terms */
export const RETRIEVAL_TERMS: readonly string[] = [
  'testing-effect-retrieval-practice',
  'retrieval-based-learning',
  'retrieval-warm-up',
  'retrieval-starter',
  'spacing-effect',
  'spaced-repetition',
  'low-stakes-quiz',
];
/** praise: feedback about the person (Hattie & Timperley's self level) */
export const SELF_FEEDBACK_TERMS: readonly string[] = ['specific-praise'];
/** feedback about the task, the process or self-regulation */
export const TASK_FEEDBACK_TERMS: readonly string[] = [
  'feedback-model',
  'metalinguistic-feedback',
  'delayed-feedback',
  'rewrite-after-feedback',
  'ai-feedback',
  'dynamic-assessment',
];

export interface Suggestion {
  readonly code: SuggestionCode;
  /** scenarios to practise, those not completed yet first */
  readonly scenarios: readonly string[];
  /** the catalogue terms behind it */
  readonly terms: readonly string[];
  /** the technique to learn (a catalogue term) and its unit (its axis); null for the first steps, which are no pattern */
  readonly technique: string | null;
  readonly axis: string | null;
  /** how many of the teacher's classes show it, and how many cells of their pictures (0 for one from training) */
  readonly classes: number;
  readonly cells: number;
  /** how much evidence shows it (cells, plans, options, predictions, lessons or diagnoses) */
  readonly evidence: number;
  /** the teacher's own records it rests on (classes, plans, predictions, reflections, reteaching lessons, runs) */
  readonly evidenceIds: readonly string[];
}

/** below this mean (basis points) a criterion of diagnostic competence is worth practising */
export const WEAK_BP = 7000;
/** the fewest plans (and the share of them) without retrieval or spacing that make the pattern */
export const MIN_PLANS = 3;
/** the fewest compared predictions, and the mean bias (basis points) that is systematic */
export const MIN_PREDICTIONS = 3;
export const BIAS_BP = 1500;
/** the fewest unused distractors, plans with praise alone, and reflections that make their patterns */
export const MIN_UNUSED = 2;
export const MIN_SELF_FEEDBACK = 2;
export const MIN_REFLECTIONS = 3;

export function trainingSuggestions(
  classes: readonly ClassPattern[],
  progress: Progress,
  profile: DiagnosticProfile,
  scenarios: readonly Scenario[],
  teacher: TeacherPatterns = NO_TEACHER_PATTERNS,
  /** the teacher's completed runs (evidence ids of the diagnostic patterns) */
  diagnoses: readonly string[] = [],
): Suggestion[] {
  const done = new Set(progress.scenarios.filter(s => s.completed > 0).map(s => s.scenarioId));
  const pick = (...wants: ((s: Scenario) => boolean)[]): string[] => {
    const ids = [...new Set(wants.flatMap(want => scenarios.filter(want).map(s => s.id)))];
    return [...ids.filter(i => !done.has(i)), ...ids.filter(i => done.has(i))];
  };
  const withTerms = (terms: readonly string[]) => (s: Scenario) => s.terms.some(t => terms.includes(t));
  const diagnosis = (s: Scenario) => s.engine === 'diagnosis@1';
  const out: Suggestion[] = [];
  const add = (
    code: SuggestionCode,
    technique: string | null,
    terms: readonly string[],
    ids: string[],
    n: number,
    cells: number,
    evidence: number,
    evidenceIds: readonly string[],
  ) => {
    if (ids.length)
      out.push({
        code,
        scenarios: ids,
        terms,
        technique,
        axis: technique !== null ? (TECHNIQUES[technique] ?? null) : null,
        classes: n,
        cells,
        evidence,
        evidenceIds: [...new Set(evidenceIds)].sort(),
      });
  };
  const classIds = (cs: readonly ClassPattern[]) => cs.flatMap(c => (c.classId !== undefined ? [c.classId] : []));
  const mis = classes.filter(c => c.reteach > 0 || c.commonWrong > 0);
  if (mis.length) {
    // a cell with a common wrong answer is the one taught again: counted once
    const cells = mis.reduce((a, c) => a + Math.max(c.reteach, c.commonWrong), 0);
    add(
      'misconceptions_in_class',
      'error-analysis',
      ['error-analysis', 'diagnostic-test'],
      pick(diagnosis),
      mis.length,
      cells,
      cells,
      classIds(mis),
    );
  }
  const stuck = classes.filter(c => c.stuck >= 2);
  if (stuck.length) {
    const terms = ['retrieval-warm-up', 'testing-effect-retrieval-practice', 'feedback-model'];
    const cells = stuck.reduce((a, c) => a + c.stuck, 0);
    add('stuck_items', 'testing-effect-retrieval-practice', terms, pick(withTerms(terms)), stuck.length, cells, cells, classIds(stuck));
  }
  const help = classes.filter(c => c.needHelp > 0);
  if (help.length) {
    // learners who struggle call for support, feedback and a formative check, not whole-class questioning (review S2-17);
    // practised where scaffolding is: graded help for one learner, faded, then checked (round 2 S2-R2-05)
    const terms = ['scaffolding', 'feedback-model', 'exit-ticket'];
    const learners = help.reduce((a, c) => a + c.needHelp, 0);
    add('learners_need_help', 'scaffolding', terms, pick(withTerms(['scaffolding'])), help.length, 0, learners, classIds(help));
  }
  for (const c of profile.criteria)
    if (c.mean !== null && c.mean < WEAK_BP)
      add(
        `diagnostic_${c.criterion}` as SuggestionCode,
        'diagnostic-test',
        ['error-analysis', 'diagnostic-test'],
        pick(diagnosis),
        0,
        0,
        profile.diagnoses,
        diagnoses,
      );
  if (progress.completed === 0) {
    const first = (['dialogue@1', 'diagnosis@1'] as const).flatMap(e => {
      const s = [...scenarios].filter(x => x.engine === e).sort((a, b) => a.minutes - b.minutes || (a.id < b.id ? -1 : 1))[0];
      return s ? [s.id] : [];
    });
    add('first_steps', null, [], first, 0, 0, 0, []);
  }

  // the design doc's patterns (D §7.7, docs/adr/099)
  const t = teacher;
  if (t.afterReteach.reteaches.length) {
    // taught again the same way and still there: a cognitive conflict, and a diagnosis of a virtual learner who holds it
    const terms = ['cognitive-conflict', 'diagnostic-test', 'error-analysis'];
    add(
      'misconception_after_reteach',
      'cognitive-conflict',
      terms,
      pick(diagnosis, withTerms(['cognitive-conflict'])),
      t.afterReteach.classes,
      t.afterReteach.reteaches.length,
      t.afterReteach.reteaches.length,
      t.afterReteach.reteaches,
    );
  }
  const without = t.plans.withoutRetrieval.length;
  if (t.plans.total >= MIN_PLANS && without * 3 >= t.plans.total * 2)
    add(
      'plans_without_retrieval',
      'testing-effect-retrieval-practice',
      ['testing-effect-retrieval-practice', 'spacing-effect', 'retrieval-warm-up'],
      pick(withTerms(RETRIEVAL_TERMS)),
      0,
      0,
      without,
      t.plans.withoutRetrieval,
    );
  if (t.unusedDistractors.options >= MIN_UNUSED)
    // question design and the assessment of assessment: a diagnosis asks which exercises tell two ideas apart
    add(
      'unused_distractors',
      'diagnostic-test',
      ['diagnostic-test', 'multiple-choice'],
      pick(withTerms(['diagnostic-test', 'multiple-choice'])),
      t.unusedDistractors.classes.length,
      t.unusedDistractors.options,
      t.unusedDistractors.options,
      t.unusedDistractors.classes,
    );
  if (t.feedbackSelf.length >= MIN_SELF_FEEDBACK)
    // feedback at the self level only: Hattie & Timperley's model (task, process, self-regulation)
    add(
      'feedback_self_level',
      'feedback-model',
      ['feedback-model'],
      pick(withTerms(['feedback-model'])),
      0,
      0,
      t.feedbackSelf.length,
      t.feedbackSelf,
    );
  if (t.predictions.compared.length >= MIN_PREDICTIONS && Math.abs(t.predictions.biasBp) >= BIAS_BP) {
    const terms = ['assessment-for-learning', 'exit-ticket', 'concept-checking-questions'];
    add(
      'predictions_off',
      'assessment-for-learning',
      terms,
      pick(withTerms(terms)),
      0,
      0,
      t.predictions.compared.length,
      t.predictions.compared,
    );
  }
  if (t.reflections.total >= MIN_REFLECTIONS && t.reflections.offPlan.length * 2 >= t.reflections.total) {
    // lessons that keep leaving their plan: check understanding during the lesson, not after it
    const terms = ['exit-ticket', 'concept-checking-questions'];
    add('lessons_off_plan', 'exit-ticket', terms, pick(withTerms(terms)), 0, 0, t.reflections.offPlan.length, t.reflections.offPlan);
  }
  return out;
}
