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
import type { ServiceClock, ServiceTexts } from '../../features/roadmaps/application/services.ts';

/** The connector's time: the services read the time only here (nothing waits or repeats: the app's timers are the app's). */
const noTimers = (): never => {
  throw new Error("the connector's Roadmap services keep no timers");
};
const connectorClock: ServiceClock = {
  now: () => Date.now(),
  setTimeout: noTimers,
  clearTimeout: () => undefined,
  setInterval: noTimers,
  clearInterval: () => undefined,
};
import { NoemaError } from '../../kernel/errors.ts';
import { checkJson } from '../../features/ai/domain/json-check.ts';
import { parseJsonText } from '../../features/ai/domain/json-text.ts';
import { chatRule, fieldsRule, langLabel, replyLanguage, sameLang } from '../../features/ai/domain/reply-language.ts';

/** NoemaLLM as the files read it on the server (src/features/ai): the answers' checks and the reply language; no AI keys
    here (the learner's Claude does the AI work through the tools), so nothing is picked and json() refuses. */
export function connectorLlm() {
  return Object.freeze({
    parseJSON(raw: unknown): unknown {
      const r = parseJsonText(raw);
      if (r.ok) return r.value;
      throw r.error;
    },
    check: checkJson,
    langLabel,
    replyLang: (_acc?: string | null, pref?: string | null, ui?: string) => replyLanguage(pref ?? '', ui ?? 'en'),
    chatRule,
    fieldsRule,
    sameLang,
    available: () => ({ claude: false, gemini: false }),
    pick: (): null => null,
    json: (): Promise<never> => Promise.reject(new NoemaError('ai.no_key.any', 'Add a Claude API key or a Gemini key first.')), // i18n-ignore (the catalog's English words)
  });
}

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
export function engineFrom(
  sources: readonly LegacySource[],
  provide: LegacyScope,
  lang: object,
  o: { words?: ServiceTexts | undefined } = {},
): EngineApi {
  let s: LegacyScope = {};
  const core = (provide.NoemaCore ?? {}) as { engines?: EngineSource };
  if (!core.engines) throw new Error("the connector's engine needs NoemaCore.engines (the engine library) from its composition root");
  const content = contentChecks(core.engines, runtimeCheckers(RUNTIME_CHECKS));
  // the Roadmap builder (src/features/roadmaps/application): here it only computes (the connector never stores, builds or
  // prepares a Roadmap; the learner's app does), and the Roadmaps' services over it
  const clock = connectorClock;
  // the words of what the connector stores and tells Claude: the app's English (the composition root's), else the keys
  const words = o.words;
  const curriculum = createCurriculum(detachedCurriculumDeps({ now: () => clock.now(), random: Math.random, words }));
  const deps = {
    curriculum: () => curriculum,
    world: connectorWorld(() => s, content),
    clock,
    texts: () => words,
  };
  const jobs = createJobs(deps),
    share = shareBasics(() => clock.now(), words?.t),
    curImport = createImport(deps),
    sourcePlan = createSourcePlan(deps);
  s = runLegacy([...sources], { NoemaLLM: connectorLlm(), ...provide, NoemaCore: Object.freeze({ ...core, content }) });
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
