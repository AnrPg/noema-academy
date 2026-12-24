/**
 * The institutions area's screens of "training" (docs/adr/054, phase 3): teacher training (docs/adr/062, 063). They have no nav entry of their own:
 * they open from the Teaching page's tiles (./teaching.ts) and name a Teaching screen (e.g. 'teach.home') as their
 * parent, so the nav's Teaching entry stays current. Paths start with 'teaching/training'; ids with 'training.'; tags with
 * 'noema-inst-training-'. src/composition/inst-screens.ts already lists this module; the elements are ./inst-elements.ts.
 */
import type { InstScreenDef } from '../../../ui/screens/inst/registry.ts';

export const TRAINING_SCREENS: readonly InstScreenDef[] = [];
