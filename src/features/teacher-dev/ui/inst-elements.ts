/**
 * The elements of the institutions area's screens of "training" (docs/adr/054): the lazy piece build/inst-training.js
 * (src/composition/inst-training-piece.ts) hands them to the area's frame, which defines them the first time a screen of
 * "training" opens. The screens' entries (path, roles, parent) are in ./inst.ts, which build/inst.js carries.
 */
import type { InstElements } from '../../../ui/screens/inst/registry.ts';
import { TrainingClass, TrainingClassRun } from './inst-class.ts';
import { TrainingDiagnose } from './inst-diagnose.ts';
import { TrainingHome } from './inst-home.ts';
import { TrainingPractice } from './inst-practice.ts';
import { TrainingPracticum, TrainingPracticumRun } from './inst-practicum.ts';
import { TrainingPracticumLearner } from './inst-practicum-file.ts';
import { TrainingProfile } from './inst-profile.ts';
import { TrainingRehearsal } from './inst-rehearsal.ts';
import { TrainingRehearse } from './inst-rehearse.ts';
import { TrainingSim } from './inst-sim.ts';
import { TrainingSuggestions } from './inst-suggestions.ts';
import { TrainingAdvisor } from './inst-advisor.ts';
import { TrainingReflect } from './inst-reflect.ts';
import { TrainingInsights } from './inst-insights.ts';
import { TrainingProgress } from './inst-progress.ts';
import { TrainingBadges } from './inst-badges.ts';
import { TrainingTalk, TrainingTalkRun } from './inst-talk.ts';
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
  'noema-inst-training-advisor': TrainingAdvisor,
  'noema-inst-training-reflect': TrainingReflect,
  'noema-inst-training-insights': TrainingInsights,
  'noema-inst-training-progress': TrainingProgress,
  'noema-inst-training-badges': TrainingBadges,
  'noema-inst-training-class': TrainingClass,
  'noema-inst-training-class-run': TrainingClassRun,
  'noema-inst-training-practicum': TrainingPracticum,
  'noema-inst-training-practicum-run': TrainingPracticumRun,
  'noema-inst-training-practicum-learner': TrainingPracticumLearner,
  'noema-inst-training-talk': TrainingTalk,
  'noema-inst-training-talk-run': TrainingTalkRun,
  'noema-inst-training-observe': TrainingObserve,
  'noema-inst-training-observe-ask': TrainingObserveAsk,
  'noema-inst-training-observation': TrainingObservation,
  'noema-inst-training-groups': TrainingGroups,
};
