/**
 * The elements of the institutions area's screens of "qa" (docs/adr/106, 103): the lazy piece build/inst-qa.js
 * (src/composition/inst-qa-piece.ts) hands them to the area's frame. Their entries (path, roles, nav) are in ./qa-inst.ts.
 */
import type { InstElements } from '../../../ui/screens/inst/registry.ts';
import { QaRun } from './qa-run.ts';
import { QaTemplates } from './qa-templates.ts';

export const QA_ELEMENTS: InstElements = {
  'noema-inst-qa-run': QaRun,
  'noema-inst-qa-templates': QaTemplates,
};
