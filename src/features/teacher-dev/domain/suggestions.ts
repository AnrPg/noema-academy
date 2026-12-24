/**
 * Private training suggestions (docs/adr/063): rules over patterns in the teacher's own classes (the class picture of
 * docs/adr/047, worked out as they may read it, with its k-anonymity) and over their own training. Worked out when the
 * teacher asks, for them alone; never stored, never sent, never audited beyond the call. A suggestion names a pattern by
 * its code, how many of the teacher's classes and cells show it, and scenarios and catalogue terms to practise — never a
 * learner, never a class's id.
 */
import { DIAGNOSTIC_CRITERIA, type Scenario } from '../../../contracts/tdev.ts';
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
}

export const SUGGESTION_CODES = [
  'misconceptions_in_class',
  'stuck_items',
  'learners_need_help',
  ...DIAGNOSTIC_CRITERIA.map(c => `diagnostic_${c}` as const),
  'first_steps',
] as const;
export type SuggestionCode = (typeof SUGGESTION_CODES)[number];

export interface Suggestion {
  readonly code: SuggestionCode;
  /** scenarios to practise, those not completed yet first */
  readonly scenarios: readonly string[];
  /** the catalogue terms behind it */
  readonly terms: readonly string[];
  /** how many of the teacher's classes show it, and how many cells of their pictures (0 for one from training) */
  readonly classes: number;
  readonly cells: number;
}

/** below this mean (basis points) a criterion of diagnostic competence is worth practising */
export const WEAK_BP = 7000;

export function trainingSuggestions(
  classes: readonly ClassPattern[],
  progress: Progress,
  profile: DiagnosticProfile,
  scenarios: readonly Scenario[],
): Suggestion[] {
  const done = new Set(progress.scenarios.filter(s => s.completed > 0).map(s => s.scenarioId));
  const pick = (want: (s: Scenario) => boolean): string[] => {
    const ids = scenarios.filter(want).map(s => s.id);
    return [...ids.filter(i => !done.has(i)), ...ids.filter(i => done.has(i))];
  };
  const withTerms = (terms: readonly string[]) => (s: Scenario) => s.terms.some(t => terms.includes(t));
  const diagnosis = (s: Scenario) => s.engine === 'diagnosis@1';
  const out: Suggestion[] = [];
  const add = (code: SuggestionCode, terms: readonly string[], ids: string[], n: number, cells: number) => {
    if (ids.length) out.push({ code, scenarios: ids, terms, classes: n, cells });
  };
  const mis = classes.filter(c => c.reteach > 0 || c.commonWrong > 0);
  if (mis.length)
    add(
      'misconceptions_in_class',
      ['error-analysis', 'diagnostic-test'],
      pick(diagnosis),
      mis.length,
      // a cell with a common wrong answer is the one taught again: counted once
      mis.reduce((a, c) => a + Math.max(c.reteach, c.commonWrong), 0),
    );
  const stuck = classes.filter(c => c.stuck >= 2);
  if (stuck.length) {
    const terms = ['retrieval-warm-up', 'testing-effect-retrieval-practice', 'feedback-model'];
    add(
      'stuck_items',
      terms,
      pick(withTerms(terms)),
      stuck.length,
      stuck.reduce((a, c) => a + c.stuck, 0),
    );
  }
  const help = classes.filter(c => c.needHelp > 0);
  if (help.length) {
    // learners who struggle call for support, feedback and a formative check, not whole-class questioning (review S2-17);
    // practised where scaffolding is: graded help for one learner, faded, then checked (round 2 S2-R2-05)
    const terms = ['scaffolding', 'feedback-model', 'exit-ticket'];
    add('learners_need_help', terms, pick(withTerms(['scaffolding'])), help.length, 0);
  }
  for (const c of profile.criteria)
    if (c.mean !== null && c.mean < WEAK_BP)
      add(`diagnostic_${c.criterion}` as SuggestionCode, ['error-analysis', 'diagnostic-test'], pick(diagnosis), 0, 0);
  if (progress.completed === 0) {
    const first = (['dialogue@1', 'diagnosis@1'] as const).flatMap(e => {
      const s = [...scenarios].filter(x => x.engine === e).sort((a, b) => a.minutes - b.minutes || (a.id < b.id ? -1 : 1))[0];
      return s ? [s.id] : [];
    });
    add('first_steps', [], first, 0, 0);
  }
  return out;
}
