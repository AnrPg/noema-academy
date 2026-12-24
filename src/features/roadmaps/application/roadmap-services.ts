/* noema-academy — the Roadmaps' services together, as the roots hand them out (NoemaCore.roadmaps.jobs / share / import /
   sourcePlan; window.NoemaCurJobs / NoemaCurShare / NoemaCurImport / NoemaSourcePlan for the older callers). The connector
   has no app around it: its sharing is the rules of a step alone (shareBasics). */
import { createImport } from './import.ts';
import { createJobs, type JobsDeps } from './jobs.ts';
import { createShare, shareCore } from './share.ts';
import { createSourcePlan } from './source-plan.ts';
import { shareOwnerOps } from './share-owner.ts';
import type { Translate } from '../domain/texts.ts';

export function createRoadmapServices(deps: JobsDeps) {
  return Object.freeze({
    jobs: Object.freeze(createJobs(deps)),
    share: Object.freeze(createShare(deps, { shareOwnerOps })),
    import: Object.freeze(createImport(deps)),
    sourcePlan: Object.freeze(createSourcePlan(deps)),
  });
}
export type RoadmapServices = ReturnType<typeof createRoadmapServices>;

/** Sharing where there is no app (the connector): the rules of a step and of the shared map. */
export function shareBasics(now: () => number, t?: Translate) {
  const core = shareCore(now, t);
  const { BUCKET, LEASE, taken, isMember, strip, merge, remoteOf } = core;
  return Object.freeze({ core, BUCKET, LEASE, taken, isMember, strip, merge, remoteOf });
}
