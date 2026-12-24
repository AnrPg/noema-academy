/* The Roadmap logic where the composition root publishes it: NoemaCore.roadmaps (the container's ROADMAP_CURRICULUM and
   ROADMAP_SERVICES: curriculum · share · jobs · import · sourcePlan) and the Roadmap dialogs, NoemaShell.roadmaps. The typed
   areas of build/ui.js reach them here, each through its own narrow view of what it calls (T); window.NoemaCurriculum,
   NoemaCurShare, NoemaCurJobs, NoemaCurImport, NoemaSourcePlan and NoemaCurMap are aliases of the same objects, kept only for
   the older scripts (engine/*.js) until grep finds no caller (browser.ts GLOBAL_ALIASES). Read at the call, never at import. */

export type RoadmapLogicName = 'curriculum' | 'share' | 'jobs' | 'import' | 'sourcePlan';

/** NoemaCore.roadmaps[name] of this page, as the caller's view T (undefined: the bridge is not there). */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- the caller names its own narrow view of the service
export function roadmapLogic<T>(win: object, name: RoadmapLogicName): T | undefined {
  const core = (win as { NoemaCore?: { roadmaps?: Readonly<Record<string, unknown>> } }).NoemaCore;
  return core?.roadmaps?.[name] as T | undefined;
}

/** The Roadmap dialogs (NoemaShell.roadmaps) of this page, as the caller's view T. */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- the caller names its own narrow view of the dialogs
export function roadmapDialogs<T>(win: object): T | undefined {
  return (win as { NoemaShell?: { roadmaps?: unknown } }).NoemaShell?.roadmaps as T | undefined;
}

/** Loads the lazy piece of NoemaCore.roadmaps.import and .sourcePlan (build/roadmap-services.js) where the page has it, so
    their operations that answer at once can be called (the import dialog's parse); resolves at once without the bridge. */
export function roadmapToolsReady(win: object): Promise<void> {
  const core = (win as { NoemaCore?: { roadmaps?: { ready?: () => Promise<void> } } }).NoemaCore;
  return core?.roadmaps?.ready?.() ?? Promise.resolve();
}
