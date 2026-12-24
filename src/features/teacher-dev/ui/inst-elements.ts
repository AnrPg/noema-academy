/**
 * The elements of the institutions area's screens of "training" (docs/adr/054): the lazy piece build/inst-training.js
 * (src/composition/inst-training-piece.ts) hands them to the area's frame, which defines them the first time a screen of
 * "training" opens. The screens' entries (path, roles, parent) are in ./inst.ts, which build/inst.js carries.
 */
import type { InstElements } from '../../../ui/screens/inst/registry.ts';

export const TRAINING_ELEMENTS: InstElements = {};
