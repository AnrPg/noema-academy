/**
 * ItemResponseSource (plan S1-GRD, docs/adr/091): the item-level responses of an exam that IRT normalisation reads — the
 * category each learner reached on each item (0 to the item's max). A narrow port, read in the caller's unit of work so
 * row-level security applies: only an exam's staff read its marks.
 *
 * What exists now (S1-ASM): the oral and practical sheets — each criterion of the exam's rubric is an item, its levels
 * the categories by their points (`examSheetResponses`, src/features/gradebook/application/item-responses.ts). The written
 * answers' item scores come with S1-MARK: its integrator gives `handleGradesOperations` a source that adds them (for
 * example `combinedResponses(examSheetResponses, markedResponses)`), with each item's points as its max.
 */
import type { ItemResponse } from '../contracts/grades.ts';
import type { TenancyTx } from './tenancy.ts';

export interface ItemResponseSource {
  /** The exam's responses the person may read; null: no such exam for them. */
  responses(tx: TenancyTx, tenantId: string, examId: string): Promise<readonly ItemResponse[] | null>;
}
