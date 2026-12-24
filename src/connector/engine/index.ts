/* The engine the connector runs: the app's script files, loaded once per instance in a scope of their own, and the language
   courses' runtime (TypeScript, src/features/languages/domain) the composition root hands over. */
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

/** A module the files must have made (its type is the one api.ts declares for it). */
function need(scope: LegacyScope, name: string): unknown {
  const v = scope[name];
  if (v == null)
    throw new Error(`the connector's engine has no ${name} (a file of engine/ is missing from src/connector/engine/sources.ts)`);
  return v;
}

/** The modules of the files, by the names the app knows them by. provide.NoemaCore (the contracts and the engine library of the
    composition root) gets the content checks (NoemaCore.content, as in the app), with the typed runtimes' checkers. `lang`: the
    language courses' runtime (NoemaLang of src/composition/langcore-api.ts), used through the connector's own view of it
    (api.ts NoemaLang: the course data as the JSON the connector reads from storage; the runtime checks its shapes itself). */
export function engineFrom(sources: readonly LegacySource[], provide: LegacyScope, lang: object): EngineApi {
  let s: LegacyScope = {};
  const core = (provide.NoemaCore ?? {}) as { engines?: EngineSource };
  if (!core.engines) throw new Error("the connector's engine needs NoemaCore.engines (the engine library) from its composition root");
  const content = contentChecks(core.engines, runtimeCheckers(RUNTIME_CHECKS));
  s = runLegacy([...sources], { ...provide, NoemaCore: Object.freeze({ ...core, content }) });
  return {
    content,
    curJobs: need(s, 'NoemaCurJobs') as NoemaCurJobs,
    curriculum: need(s, 'NoemaCurriculum') as NoemaCurriculum,
    curShare: (s.NoemaCurShare as NoemaCurShare | undefined) ?? null,
    curImport: need(s, 'NoemaCurImport') as NoemaCurImport,
    sourcePlan: need(s, 'NoemaSourcePlan') as NoemaSourcePlan,
    llm: need(s, 'NoemaLLM') as NoemaLLM,
    imgLib: need(s, 'NoemaImgLib') as NoemaImgLib,
    lang: lang as NoemaLang,
    // the catalogue of the engine library (src/engines/catalog.ts), on the NoemaCore the composition root provides
    engineCatalog: (s.NoemaCore as { engines?: { catalog?: NoemaEngineCatalog } } | undefined)?.engines?.catalog ?? null,
  };
}
