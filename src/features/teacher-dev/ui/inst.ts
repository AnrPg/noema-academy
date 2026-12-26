/**
 * The institutions area's screens of "training" (docs/adr/054, phase 3): teacher training (docs/adr/062, 063), the
 * teacher's own and private. They have no nav entry of their own: they open from the Teaching section's sub-tab Training
 * (docs/adr/073) and the Teaching page's tile (./teaching.ts); the training home names the Teaching page ('teach.home')
 * as its parent, so the Teaching section stays selected.
 * Paths start with 'teaching/training'; ids with 'training.'; tags with 'noema-inst-training-'.
 * src/composition/inst-screens.ts already lists this module; the elements are ./inst-elements.ts.
 *
 * Who trains: owners, admins and teachers (the server refuses a learner, a guardian and staff, docs/adr/062).
 */
import type { InstScreenDef } from '../../../ui/screens/inst/registry.ts';

const TRAIN = ['owner', 'admin', 'teacher'] as const;

/** a screen of the area: training.<name> at #/inst/teaching/training[/<path>], element noema-inst-training-<name> */
const screen = (name: string, path: string, title: string, parent: string): InstScreenDef => ({
  id: 'training.' + name,
  area: 'training',
  path: path ? 'teaching/training/' + path : 'teaching/training',
  tag: 'noema-inst-training-' + name,
  title: 'inst.tdev.' + title,
  roles: TRAIN,
  parent,
});

export const TRAINING_SCREENS: readonly InstScreenDef[] = [
  screen('home', '', 'home.title', 'teach.home'),
  screen('rehearse', 'rehearse', 'rh.title', 'training.home'),
  screen('rehearsal', 'rehearsal/:rehearsalId', 'rh.one', 'training.rehearse'),
  screen('practice', 'practice', 'practice.title', 'training.home'),
  screen('sim', 'sim/:simulationId', 'sim.title', 'training.practice'),
  screen('diagnose', 'diagnose/:simulationId', 'diag.title', 'training.practice'),
  screen('profile', 'profile', 'profile.title', 'training.home'),
  screen('suggestions', 'suggestions', 'sug.title', 'training.home'),
  screen('advisor', 'advisor', 'advisor.title', 'training.home'),
  { ...screen('reflect', 'reflect', 't6home.reflect.title', 'training.home'), today: true },
  screen('insights', 'insights', 't6home.insights.title', 'training.home'),
  screen('progress', 'progress', 'progress.title', 'training.home'),
  screen('badges', 'badges', 'badge.title', 'training.home'),
  screen('class', 'class', 't6sim.class.title', 'training.home'),
  screen('class-run', 'class/:simulationId', 't6sim.class.title', 'training.class'),
  screen('practicum', 'practicum', 't6sim.prac.title', 'training.home'),
  screen('practicum-run', 'practicum/:simulationId', 't6sim.prac.title', 'training.practicum'),
  screen('practicum-learner', 'practicum/:simulationId/:learnerId', 't6sim.file.title', 'training.practicum'),
  screen('talk', 'talk', 't6sim.talk.title', 'training.home'),
  screen('talk-run', 'talk/:simulationId', 't6sim.talk.title', 'training.talk'),
  screen('observe', 'observe', 'obs.title', 'training.home'),
  screen('observe-ask', 'observe/ask', 't6peer.ask.title', 'training.observe'),
  screen('observation', 'observe/:observationId', 't6peer.one.title', 'training.observe'),
  screen('groups', 'groups', 'group.title', 'training.home'),
];
