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
import { createCurriculum } from '../../features/roadmaps/application/curriculum.ts';
import { detachedCurriculumDeps } from '../../features/roadmaps/application/curriculum-detached.ts';
import { contentChecks, runtimeCheckers, type EngineSource } from '../../features/content/application/index.ts';
import { RUNTIME_CHECKS } from '../../runtimes/checks.ts';

/** A module the files must have made (its type is the one api.ts declares for it). */
function need(scope: LegacyScope, name: string): unknown {
  const v = scope[name];
  if (v == null)
    throw new Error(`the connector's engine has no ${name} (a file of engine/ is missing from src/connector/engine/sources.ts)`);
  return v;
}

/** The modules of the files, by the names the app knows them by. provide.NoemaCore (the contracts and the engine library of the
    composition root) gets the content checks (NoemaCore.content, as in the app), with the typed runtimes' checkers. */
export function engineFrom(sources: readonly LegacySource[], provide: LegacyScope = {}): EngineApi {
  let s: LegacyScope = {};
  const core = (provide.NoemaCore ?? {}) as { engines?: EngineSource };
  if (!core.engines) throw new Error("the connector's engine needs NoemaCore.engines (the engine library) from its composition root");
  const content = contentChecks(core.engines, runtimeCheckers(RUNTIME_CHECKS));
  // the Roadmap builder (src/features/roadmaps/application), handed to the files that read NoemaCurriculum by name: here it
  // only computes (the connector never stores, builds or prepares a Roadmap; the learner's app does)
  const curriculum = createCurriculum(detachedCurriculumDeps({ now: () => Date.now(), random: Math.random }));
  s = runLegacy([...sources], { ...provide, NoemaCore: Object.freeze({ ...core, content }), NoemaCurriculum: curriculum });
  return {
    content,
    curJobs: need(s, 'NoemaCurJobs') as NoemaCurJobs,
    curriculum: need(s, 'NoemaCurriculum') as NoemaCurriculum,
    curShare: (s.NoemaCurShare as NoemaCurShare | undefined) ?? null,
    curImport: need(s, 'NoemaCurImport') as NoemaCurImport,
    sourcePlan: need(s, 'NoemaSourcePlan') as NoemaSourcePlan,
    llm: need(s, 'NoemaLLM') as NoemaLLM,
    imgLib: need(s, 'NoemaImgLib') as NoemaImgLib,
    lang: need(s, 'NoemaLang') as NoemaLang,
    // the catalogue of the engine library (src/engines/catalog.ts), on the NoemaCore the composition root provides
    engineCatalog: (s.NoemaCore as { engines?: { catalog?: NoemaEngineCatalog } } | undefined)?.engines?.catalog ?? null,
  };
}
