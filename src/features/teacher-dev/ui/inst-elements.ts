/**
 * The elements of the institutions area's screens of "training" (docs/adr/054): the lazy piece build/inst-training.js
 * (src/composition/inst-training-piece.ts) hands them to the area's frame, which defines them the first time a screen of
 * "training" opens. The screens' entries (path, roles, parent) are in ./inst.ts, which build/inst.js carries.
 */
import type { InstElements } from '../../../ui/screens/inst/registry.ts';
import { TrainingDiagnose } from './inst-diagnose.ts';
import { TrainingHome } from './inst-home.ts';
import { TrainingPractice } from './inst-practice.ts';
import { TrainingProfile } from './inst-profile.ts';
import { TrainingRehearsal } from './inst-rehearsal.ts';
import { TrainingRehearse } from './inst-rehearse.ts';
import { TrainingSim } from './inst-sim.ts';
import { TrainingSuggestions } from './inst-suggestions.ts';
import { TrainingObserve } from './inst-observe.ts';
import { TrainingObserveAsk } from './inst-observe-ask.ts';
import { TrainingObservation } from './inst-observation.ts';
import { TrainingGroups } from './inst-groups.ts';

export const TRAINING_ELEMENTS: InstElements = {
  'noema-inst-training-home': TrainingHome,
  'noema-inst-training-rehearse': TrainingRehearse,
  'noema-inst-training-rehearsal': TrainingRehearsal,
  'noema-inst-training-practice': TrainingPractice,
  'noema-inst-training-sim': TrainingSim,
  'noema-inst-training-diagnose': TrainingDiagnose,
  'noema-inst-training-profile': TrainingProfile,
  'noema-inst-training-suggestions': TrainingSuggestions,
  'noema-inst-training-observe': TrainingObserve,
  'noema-inst-training-observe-ask': TrainingObserveAsk,
  'noema-inst-training-observation': TrainingObservation,
  'noema-inst-training-groups': TrainingGroups,
};
