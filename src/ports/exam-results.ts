/**
 * The narrow port of an exam's final results (plan LX-EXAM, docs/adr/090): all the diagnosis after the score needs, and
 * nothing else — whether the exam's scores are final (S1-MARK's ScoreFinalised) and each learner's final responses (the
 * items of their variant with their outcomes, the points given, the option chosen; the levels of the rubric's criteria).
 * Read only: no method here can change a mark, a response or a sitting.
 *
 *  · FinalResultsSource is what the diagnosis reads. Its implementation (src/adapters/exam-results/
 *    final-results.ts, examFinalResults: one adapter over the TenancyTx, for memory and postgres alike) builds it over S1-ASM's ExamStore — sittings, variants, item versions, the plan's rubric,
 *    the marks of the sheet `exam` — plus a MarkingExtension.
 *  · MarkingExtension is where S1-MARK plugs in: the finalisation (its release by a person) and the final marked responses
 *    of written items. Without it nothing is final, so no diagnosis runs.
 */
import type { Finalisation, FinalSitting } from '../contracts/exam-diagnosis.ts';
import type { TenancyTx } from './tenancy.ts';

/** A learner's final marked response to a written item (S1-MARK). */
export interface WrittenResponse {
  readonly learnerId: string;
  readonly itemId: string;
  readonly version: number;
  /** the final points (after reconciliation, appeals and regrades); null: not marked */
  readonly points: number | null;
  /** a choice item: the option chosen, as an index into the version's options (not the variant's order); null: none */
  readonly choice: number | null;
  /** given with help a marker recorded (a reader, a prompt): supported performance */
  readonly supported: boolean;
}

/** S1-MARK's side: its release and its responses, read in the caller's unit of work (row-level security applies). */
export interface MarkingExtension {
  /** The exam's finalisation (null: its scores are not final). */
  finalisation(tx: TenancyTx, tenantId: string, examId: string): Promise<Finalisation | null>;
  /** The final responses of the exam's written items (every learner the person may read). */
  written(tx: TenancyTx, tenantId: string, examId: string): Promise<readonly WrittenResponse[]>;
  /**
   * Whether an upheld appeal changed this learner's marks after `since` (a regrade); readable by the learner and their
   * guardians, who cannot read the exam's finalisation (review S2-11).
   */
  regradedAfter(tx: TenancyTx, tenantId: string, examId: string, learnerId: string, since: number): Promise<boolean>;
}

/** What the diagnosis reads. */
export interface FinalResultsSource {
  /** The exam's finalisation (null: not final: no diagnosis may run). */
  finalisation(tx: TenancyTx, tenantId: string, examId: string): Promise<Finalisation | null>;
  /** Each learner's final results the person may read, by learner. */
  results(tx: TenancyTx, tenantId: string, examId: string): Promise<readonly FinalSitting[]>;
  /** Whether a regrade changed this learner's marks after `since` (MarkingExtension.regradedAfter; none without one). */
  regradedAfter(tx: TenancyTx, tenantId: string, examId: string, learnerId: string, since: number): Promise<boolean>;
}
