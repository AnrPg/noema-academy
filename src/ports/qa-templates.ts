/**
 * QaTemplateCatalog (plan U1-QA, docs/adr/106): the quality-assurance templates the app knows. Each is a plugin of kind
 * `export` (src/plugins: its manifest provides `qa-template:<id>` and asks for `read:report`), registered at start and
 * loaded when first needed; a template is checked when loaded (checkQaTemplate of src/contracts/qa-exports.ts) and one
 * that fails its check, or does not load, is not offered. The catalogue: src/plugins/qa/catalog.ts, with the first-party
 * templates (ESG 2015, HAHE's) and any more given to it.
 */
import type { QaTemplate, QaTemplateProblem } from '../contracts/qa-exports.ts';

/** A template that could not be offered, and why (its registration or its check). */
export interface QaTemplateFailure {
  readonly id: string;
  readonly code: 'invalid-manifest' | 'duplicate' | 'load-failed' | 'invalid-template' | 'missing-capability' | 'unknown-plugin';
  readonly problems: readonly QaTemplateProblem[];
}

export interface QaTemplateCatalog {
  /** Every valid template, by id. */
  list(): Promise<readonly QaTemplate[]>;
  /** One template (null: none, or not valid). */
  get(id: string): Promise<QaTemplate | null>;
  /** The templates that were refused when registered or loaded. */
  failures(): Promise<readonly QaTemplateFailure[]>;
}
