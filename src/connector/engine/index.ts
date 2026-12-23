/* The engine the connector runs: the app's script files, loaded once per instance in a scope of their own. */
import type {
  EngineApi,
  NoemaCurJobs,
  NoemaCurriculum,
  NoemaCurShare,
  NoemaCurImport,
  NoemaEngineCatalog,
  NoemaImgLib,
  NoemaLang,
  NoemaLLM,
  NoemaSourcePlan,
} from './api.ts';
import { runLegacy, type LegacyScope, type LegacySource } from './legacy.ts';
import { contentChecks, runtimeCheckers, type EngineSource } from '../../features/content/application/index.ts';
import { RUNTIME_CHECKS } from '../../runtimes/checks.ts';
import type { CurriculumApi } from '../../features/roadmaps/application/curriculum-api.ts';
import { createImport } from '../../features/roadmaps/application/import.ts';
import { createJobs } from '../../features/roadmaps/application/jobs.ts';
import { shareBasics } from '../../features/roadmaps/application/roadmap-services.ts';
import { createSourcePlan } from '../../features/roadmaps/application/source-plan.ts';
import { connectorWorld } from './world.ts';

/** A module the files must have made (its type is the one api.ts declares for it). */
function need(scope: LegacyScope, name: string): unknown {
  const v = scope[name];
  if (v == null)
    throw new Error(`the connector's engine has no ${name} (a file of engine/ is missing from src/connector/engine/sources.ts)`);
  return v;
}

/** The modules of the files, by the names the app knows them by. provide.NoemaCore (the contracts and the engine library of the
    composition root) gets the content checks (NoemaCore.content, as in the app), with the typed runtimes' checkers. The
    Roadmaps' services (src/features/roadmaps/application) are put into the scope under their older names (NoemaCurJobs,
    NoemaCurShare, NoemaCurImport, NoemaSourcePlan), which the files read at the call (engine/curriculum.js). */
export function engineFrom(sources: readonly LegacySource[], provide: LegacyScope = {}): EngineApi {
  let s: LegacyScope = {};
  const core = (provide.NoemaCore ?? {}) as { engines?: EngineSource };
  if (!core.engines) throw new Error("the connector's engine needs NoemaCore.engines (the engine library) from its composition root");
  const content = contentChecks(core.engines, runtimeCheckers(RUNTIME_CHECKS));
  const deps = {
    curriculum: () => need(s, 'NoemaCurriculum') as CurriculumApi,
    world: connectorWorld(() => s, content),
    now: () => Date.now(),
  };
  const jobs = createJobs(deps),
    share = shareBasics(deps.now),
    curImport = createImport(deps),
    sourcePlan = createSourcePlan(deps);
  s = runLegacy([...sources], {
    ...provide,
    NoemaCore: Object.freeze({ ...core, content }),
    NoemaCurJobs: jobs,
    NoemaCurShare: share,
    NoemaCurImport: curImport,
    NoemaSourcePlan: sourcePlan,
  });
  // the services' types are the Roadmap's (src/features/roadmaps/domain/model.ts); api.ts names what the tools use of them
  return {
    content,
    curJobs: jobs as unknown as NoemaCurJobs,
    curriculum: need(s, 'NoemaCurriculum') as NoemaCurriculum,
    curShare: share as unknown as NoemaCurShare,
    curImport: curImport as unknown as NoemaCurImport,
    sourcePlan: sourcePlan as unknown as NoemaSourcePlan,
    llm: need(s, 'NoemaLLM') as NoemaLLM,
    imgLib: need(s, 'NoemaImgLib') as NoemaImgLib,
    lang: need(s, 'NoemaLang') as NoemaLang,
    // the catalogue of the engine library (src/engines/catalog.ts), on the NoemaCore the composition root provides
    engineCatalog: (s.NoemaCore as { engines?: { catalog?: NoemaEngineCatalog } } | undefined)?.engines?.catalog ?? null,
  };
}
