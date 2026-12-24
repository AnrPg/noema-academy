/* The engine the connector runs: the app's script files, loaded once per instance in a scope of their own, and the language
   courses' runtime (TypeScript, src/features/languages/domain) the composition root hands over. */
import type { EngineApi, NoemaEngineCatalog, NoemaImgLib, NoemaLang, NoemaLLM } from './api.ts';
import { runLegacy, type LegacyScope, type LegacySource } from './legacy.ts';
import { createCurriculum } from '../../features/roadmaps/application/curriculum.ts';
import { detachedCurriculumDeps } from '../../features/roadmaps/application/curriculum-detached.ts';
import { contentChecks, runtimeCheckers, type EngineSource } from '../../features/content/application/index.ts';
import { RUNTIME_CHECKS } from '../../runtimes/checks.ts';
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
    Roadmap builder and its services (src/features/roadmaps/application) are typed code imported here. `lang`: the language
    courses' runtime (NoemaLang of src/composition/langcore-api.ts), used through the connector's own view of it (api.ts NoemaLang:
    the course data as the JSON the connector reads from storage; the runtime checks its shapes itself). */
export function engineFrom(sources: readonly LegacySource[], provide: LegacyScope, lang: object): EngineApi {
  let s: LegacyScope = {};
  const core = (provide.NoemaCore ?? {}) as { engines?: EngineSource };
  if (!core.engines) throw new Error("the connector's engine needs NoemaCore.engines (the engine library) from its composition root");
  const content = contentChecks(core.engines, runtimeCheckers(RUNTIME_CHECKS));
  // the Roadmap builder (src/features/roadmaps/application): here it only computes (the connector never stores, builds or
  // prepares a Roadmap; the learner's app does), and the Roadmaps' services over it
  const curriculum = createCurriculum(detachedCurriculumDeps({ now: () => Date.now(), random: Math.random }));
  const deps = {
    curriculum: () => curriculum,
    world: connectorWorld(() => s, content),
    now: () => Date.now(),
  };
  const jobs = createJobs(deps),
    share = shareBasics(deps.now),
    curImport = createImport(deps),
    sourcePlan = createSourcePlan(deps);
  s = runLegacy([...sources], { ...provide, NoemaCore: Object.freeze({ ...core, content }) });
  // the services' types are the Roadmap's (src/features/roadmaps/domain/model.ts); api.ts names what the tools use of them
  return {
    content,
    curJobs: jobs,
    curriculum,
    curShare: share,
    curImport,
    sourcePlan,
    llm: need(s, 'NoemaLLM') as NoemaLLM,
    imgLib: need(s, 'NoemaImgLib') as NoemaImgLib,
    lang: lang as NoemaLang,
    // the catalogue of the engine library (src/engines/catalog.ts), on the NoemaCore the composition root provides
    engineCatalog: (s.NoemaCore as { engines?: { catalog?: NoemaEngineCatalog } } | undefined)?.engines?.catalog ?? null,
  };
}
