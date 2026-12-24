/* The engine the connector runs: the app's own typed code (the content checks, the Roadmap builder and its services, the AI's
   checks), with the picture finder, the language courses' runtime and the data contracts and engine library the composition
   root hands over. */
import type { EngineApi, NoemaEngineCatalog, NoemaImgLib, NoemaLang } from './api.ts';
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

/** NoemaLLM as the connector reads it (src/features/ai): the answers' checks and the reply language; no AI keys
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

/** The connector's engine. core (the contracts and the engine library of the composition root, its NoemaCore) gets the
    content checks (NoemaCore.content, as in the app), with the typed runtimes' checkers. The Roadmap builder and its services
    (src/features/roadmaps/application) are typed code imported here; the picture finder is src/features/images
    (src/composition/images.ts). `lang`: the language courses' runtime (NoemaLang of src/composition/langcore-api.ts), used
    through the connector's own view of it (api.ts NoemaLang: the course data as the JSON the connector reads from storage;
    the runtime checks its shapes itself). */
export function engineFrom(
  imgLib: NoemaImgLib,
  core: { engines?: EngineSource | null | undefined },
  lang: object,
  o: { words?: ServiceTexts | undefined } = {},
): EngineApi {
  if (!core.engines) throw new Error("the connector's engine needs NoemaCore.engines (the engine library) from its composition root");
  const content = contentChecks(core.engines, runtimeCheckers(RUNTIME_CHECKS));
  // the Roadmap builder (src/features/roadmaps/application): here it only computes (the connector never stores, builds or
  // prepares a Roadmap; the learner's app does), and the Roadmaps' services over it
  const clock = connectorClock,
    llm = connectorLlm();
  // the words of what the connector stores and tells Claude: the app's English (the composition root's), else the keys
  const words = o.words;
  const curriculum = createCurriculum(detachedCurriculumDeps({ now: () => clock.now(), random: Math.random, words }));
  const deps = {
    curriculum: () => curriculum,
    world: connectorWorld(llm, content),
    clock,
    texts: () => words,
  };
  const jobs = createJobs(deps),
    share = shareBasics(() => clock.now(), words?.t),
    curImport = createImport(deps),
    sourcePlan = createSourcePlan(deps);
  // the services' types are the Roadmap's (src/features/roadmaps/domain/model.ts); api.ts names what the tools use of them
  return {
    content,
    curJobs: jobs,
    curriculum,
    curShare: share,
    curImport,
    sourcePlan,
    llm,
    imgLib,
    lang: lang as NoemaLang,
    // the catalogue of the engine library (src/engines/catalog.ts), on the NoemaCore the composition root provides
    engineCatalog: (core.engines as unknown as { catalog?: NoemaEngineCatalog } | null | undefined)?.catalog ?? null,
  };
}
