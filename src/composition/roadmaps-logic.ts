/* The Roadmap logic where the composition root publishes it: NoemaCore.roadmaps (roadmapsSurface of roadmaps.ts: the
   container's ROADMAP_CURRICULUM and ROADMAP_SERVICES — curriculum · share · jobs · import · sourcePlan — the domain and the
   levels) and the Roadmap dialogs, NoemaShell.roadmaps. The typed areas of build/ui.js reach them here, by the services' own
   types (review L2-4: a renamed method fails the typecheck, not the learner), never through window.NoemaCurriculum,
   NoemaCurShare, NoemaCurJobs, NoemaCurImport, NoemaSourcePlan or NoemaCurMap: those are aliases of the same objects, kept
   only for the older scripts (engine/*.js) until grep finds no caller (browser.ts GLOBAL_ALIASES). Read at the call, never
   at import; the types are imported as types only, so build/ui.js carries none of the logic. */
import type { RoadmapDialogs } from '../features/roadmaps/ui/dialogs/index.ts';
import type { RoadmapsSurface } from './roadmaps.ts';

/** The page as these accessors read it: window.NoemaCore (build/app.js, browser.ts) and window.NoemaShell (build/ui.js). */
interface RoadmapsPage {
  readonly NoemaCore?: { readonly roadmaps?: RoadmapsSurface };
  readonly NoemaShell?: { readonly roadmaps?: RoadmapDialogs };
}
/* the one place the page's globals are read as the root's types: NoemaCore is frozen and defined once by build/app.js
   (browser.ts start), NoemaShell.roadmaps by build/ui.js (ui-root.ts) */
const page = (win: object): RoadmapsPage => win;

/** NoemaCore.roadmaps of this page (undefined: build/app.js is not there, e.g. a test's page). */
export const roadmapsCore = (win: object): RoadmapsSurface | undefined => page(win).NoemaCore?.roadmaps;

export type RoadmapBuilder = RoadmapsSurface['curriculum'];
export type RoadmapShare = RoadmapsSurface['share'];
export type RoadmapJobs = RoadmapsSurface['jobs'];
export type RoadmapImport = RoadmapsSurface['import'];
export type RoadmapSourcePlan = RoadmapsSurface['sourcePlan'];
export type { RoadmapDialogs };

/** The Roadmap builder, its generator (.Gen) and its map editor (.Edit). */
export const roadmapBuilder = (win: object): RoadmapBuilder | undefined => roadmapsCore(win)?.curriculum;
/** Sharing (the eager half; the owner's operations load build/roadmap-services.js themselves). */
export const roadmapShare = (win: object): RoadmapShare | undefined => roadmapsCore(win)?.share;
/** The Claude app's jobs and inbox. */
export const roadmapJobs = (win: object): RoadmapJobs | undefined => roadmapsCore(win)?.jobs;
/** 📥 Importing a map (its operations that answer at once need roadmapToolsReady first). */
export const roadmapImport = (win: object): RoadmapImport | undefined => roadmapsCore(win)?.import;
/** 📚 From your sources (the same). */
export const roadmapSourcePlan = (win: object): RoadmapSourcePlan | undefined => roadmapsCore(win)?.sourcePlan;

/** The Roadmap dialogs (NoemaShell.roadmaps) of this page. */
export const roadmapDialogs = (win: object): RoadmapDialogs | undefined => page(win).NoemaShell?.roadmaps;

/** Loads the lazy piece of NoemaCore.roadmaps.import and .sourcePlan (build/roadmap-services.js) where the page has it, so
    their operations that answer at once can be called (the import dialog's parse); resolves at once without the bridge. */
export function roadmapToolsReady(win: object): Promise<void> {
  return roadmapsCore(win)?.ready() ?? Promise.resolve();
}
