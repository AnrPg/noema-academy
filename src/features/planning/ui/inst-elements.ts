/**
 * The elements of the institutions area's screens of "teach" (docs/adr/054): the lazy piece build/inst-teach.js
 * (src/composition/inst-teach-piece.ts) hands them to the area's frame, which defines them the first time a screen of
 * "teach" opens. The screens' entries (path, roles, nav) are in ./inst.ts, which build/inst.js carries.
 */
import type { InstElements } from '../../../ui/screens/inst/registry.ts';
import { TeachDraft } from './inst-draft.ts';
import { TeachOutcomes } from './inst-outcomes.ts';
import { TeachPedagogy } from './inst-pedagogy.ts';
import { TeachPlan } from './inst-plan.ts';
import { TeachPlans } from './inst-plans.ts';
import { TeachPolicy } from './inst-policy.ts';
import { TeachPredict } from './inst-predict.ts';
import { TeachHome } from './inst-teaching.ts';

export const TEACH_ELEMENTS: InstElements = {
  'noema-inst-teach-home': TeachHome,
  'noema-inst-teach-plans': TeachPlans,
  'noema-inst-teach-plan': TeachPlan,
  'noema-inst-teach-pedagogy': TeachPedagogy,
  'noema-inst-teach-draft': TeachDraft,
  'noema-inst-teach-predict': TeachPredict,
  'noema-inst-teach-policy': TeachPolicy,
  'noema-inst-teach-outcomes': TeachOutcomes,
};
