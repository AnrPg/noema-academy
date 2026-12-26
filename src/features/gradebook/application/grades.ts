/**
 * The gradebook's school part on the operation bus (plan S1-GRD, docs/adr/091): the school's rules for grades (thresholds
 * of early warnings, who normalises), early warnings as suggestions to staff, progress reports, normalisation.
 * The portfolio lives in src/features/analytics (domain/portfolio.ts, application/portfolio.ts).
 */
import type { ItemResponseSource } from '../../../ports/item-responses.ts';
import type { OperationBus } from '../../platform/application/operation-bus.ts';
import type { GradesDeps } from './access.ts';
import { examSheetResponses } from './item-responses.ts';
import { handleNormalisationOperations } from './normalisation.ts';
import { handleProgressReportOperations } from './reports.ts';
import { handleWarningOperations } from './warnings.ts';

export interface GradesOperationDeps extends GradesDeps {
  /**
   * Where IRT reads an exam's item responses. Default: the marks sheets of an exam's rubric (A1-ASG). The exam marks
   * of S1-MARK come in by `combinedResponses(examSheetResponses, <S1-MARK's source>)` (./item-responses.ts).
   */
  readonly itemResponses?: ItemResponseSource;
}

export function handleGradesOperations(bus: OperationBus, d: GradesOperationDeps): void {
  const base: GradesDeps = { transact: d.transact, now: d.now, newId: d.newId };
  handleWarningOperations(bus, base);
  handleProgressReportOperations(bus, base);
  handleNormalisationOperations(bus, { ...base, itemResponses: d.itemResponses ?? examSheetResponses });
}
