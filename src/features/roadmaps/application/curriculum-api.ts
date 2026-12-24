/* noema-academy — what the Roadmaps' services (jobs, sharing, import, From your sources) use of the Roadmap builder
   (NoemaCore.roadmaps.curriculum, window.NoemaCurriculum: the store of the learner's Roadmaps, the agents' answers applied to
   a record, the step editor and the generator). Its one source of truth is the builder's own type (curriculum.ts); this is
   the part of it the services call, so a test hands them a small fake. The composition root hands them a getter that reads
   the builder at call time. Its pure parts (ids, briefs, plans, the graph) the services take from the domain directly. */
import type { CurriculumApi as RoadmapBuilder } from './curriculum.ts';

export type { MaterialItem } from './editing.ts';

/** The members of the Roadmap builder the services use. */
export type CurriculumApi = Pick<
  RoadmapBuilder,
  | 'list'
  | 'get'
  | 'save'
  | 'remove'
  | 'onChange'
  | 'blank'
  | 'applyDag'
  | 'applyAudit'
  | 'applyExpansion'
  | 'expandLine'
  | 'applyPlans'
  | 'shownTitle'
  | 'shownNode'
  | 'kvGet'
  | 'domainOf'
  | 'nextUp'
> & {
  Edit: Pick<RoadmapBuilder['Edit'], 'cannotAssign' | 'assign' | 'addMaterial'>;
  Gen: Pick<RoadmapBuilder['Gen'], 'finish' | 'start' | 'kick'>;
};
