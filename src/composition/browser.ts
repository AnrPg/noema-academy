/**
 * THE BROWSER ROOT, its wiring (src/composition/app.ts is the entry that starts it; built to build/app.js, an IIFE;
 * docs/ARCHITECTURE.md §5). It is the one place that picks the
 * browser adapters, wires them into the container and publishes the phase bridge window.NoemaCore (src/composition/
 * bridge.ts has its exact surface). index.html loads build/app.js right after the vendor
 * scripts, before the catalogs and every other engine script, so NoemaCore exists when build/ui.js and engine/app/*.js run.
 *
 * Evaluating this module touches no DOM, timer or network: every adapter looks up its platform objects when first used,
 * so the root also loads in a bare vm (tests/bridge.js, tests/mt.js, src/composition/composition.test.ts).
 *
 * Adding to the root: a helper exports a Registration (c => c.register(TOKEN, factory)) and appends it to
 * APP_REGISTRATIONS; a bridge name for the old UI goes into BRIDGE_EXTENSIONS; a Compute job into JOB_REGISTRATIONS
 * (src/composition/jobs.ts). Nothing else in this file changes for a feature.
 */
import { browserStorage } from '../adapters/browser/storage.ts';
import { systemClock } from '../adapters/browser/clock.ts';
import { noemaI18n } from '../adapters/browser/i18n.ts';
import { pageI18nHost, type I18nPage } from '../adapters/browser/i18n-host.ts';
import { createI18nRuntime, type I18nRuntime } from '../features/i18n/application/runtime.ts';
import { browserNotifier, switchableSurface, type SwitchableSurface } from '../adapters/browser/notifier.ts';
import { browserLifecycle } from '../adapters/browser/lifecycle.ts';
import { workerCompute, type WorkerLike } from '../adapters/browser/compute.ts';
import { createErrorReporter, JOURNAL_KEY } from '../adapters/local/error-reporter.ts';
import { localTelemetry, TELEMETRY_KEY } from '../adapters/local/telemetry.ts';
import { inlineCompute } from '../adapters/local/jobs.ts';
import { STUDY_BRIDGE, STUDY_REGISTRATIONS } from './study.ts';
import { STUDY_PIECE, studyUiBridge } from './study-ui.ts';
import type { StudyPiece } from './study-pages.ts';
import { createSupabase } from '../adapters/supabase/index.ts';
import { lazyContracts, type LazyContracts } from '../contracts/lazy.ts';
import { provideContracts } from '../contracts/page.ts';
import { createLazyEngines, type EnginesPiece } from '../engines/lazy.ts';
import { createRuntimeLibrary, lazyRuntimePlugins, type RuntimesPiece } from '../runtimes/library.ts';
import { NoemaError } from '../kernel/errors.ts';
import { PACK_BUILDER_PIECE_KEY, pieceLoader } from './pieces.ts';
import { AI_PIECE, AI_PIECE_KEY, lazyAiFactory, type AiPiece } from './ai-door.ts';
import { buildBridge, type BridgeExtension, type NoemaCoreBridge } from './bridge.ts';
import { Container, token, type Registration } from './container.ts';
import { lazyContentChecks, type LazyContentChecks } from '../features/content/application/lazy.ts';
import type { ChecksPiece } from './contracts.ts';
import { COMMUNITY_BRIDGE, COMMUNITY_REGISTRATIONS } from './community.ts';
import { LANG_RUNTIME, LANG_RUNTIME_KEY, languageProgress, languagesBridge } from './languages.ts';
import type { NoemaLang } from './langcore-api.ts';
import { COMMUNITY_APP_BRIDGE, COMMUNITY_SCREENS, type Screens } from './community-app.ts';
import { buildJobRegistry } from './jobs.ts';
import { browserLearning, learningBridge } from './learning.ts';
import { LEARNER_PIECE, LEARNER_PIECE_KEY, learnerLoopBridge } from './learner-door.ts';
import type { LearnerPiece } from './learner-loop.ts';
import { ROADMAP_SERVICES_PIECE, ROADMAP_SERVICES_PIECE_KEY, type RoadmapServicesPiece } from './roadmap-services-door.ts';
import { APP_SHARED, APP_SHARED_KEY } from './app-shared.ts';
import { registerRoadmapServices, ROADMAP_CURRICULUM, ROADMAP_EVENTS, ROADMAP_SERVICES, roadmapsSurface } from './roadmaps.ts';
import { bridgesBridge } from './bridges.ts';
import { mtBridge } from './translation.ts';
import { fromCore } from './page-core.ts';
import { aiBridge, packBuilderNeeds, PACK_BUILDER_PIECE, publishAiGlobals, registerAi, type AiBridge } from './ai.ts';
import type { PackBuilderPage, PackBuilderPiece } from './pack-builder-root.ts';
import { VIEWER_PIECE, VIEWER_PIECE_KEY, viewerBridge } from './viewer-door.ts';
import { conversationsBridge } from './conversations.ts';
import { AUTHORING_PIECE, AUTHORING_PIECE_KEY, authoringBridge, type AuthoringSpec } from './authoring-door.ts';
import { XAPI_PIECE, XAPI_PIECE_KEY, xapiBridge } from './xapi-door.ts';
import type { XapiPiece, XapiPieceDeps } from './xapi-root.ts';
import { ACCOUNT_PIECE, ACCOUNT_PIECE_KEY, accountBridge } from './account-door.ts';
import type { AccountPiece } from './account-root.ts';
import type { ViewerPiece } from './viewer-root.ts';
import { randomId, registerSync, syncBridge } from './sync.ts';
import { cloudBridge } from './cloud.ts';
import { sourceFilesBridge } from './source-files.ts';
import { pageImageLibrary } from './images-door.ts';
import type { PictureHit } from '../ports/web-pictures.ts';
import { PACKGEN_PIECE, PACKGEN_PIECE_KEY, packgenBridge, type PackGenFactory } from './packgen-door.ts';
import {
  AI,
  CLOCK,
  CLOUD,
  COMPUTE,
  CONFIG,
  ENGINES,
  RUNTIMES,
  ERRORS,
  I18N,
  JOBS,
  LIFECYCLE,
  NOTIFIER,
  STORAGE,
  TELEMETRY,
  type CoreConfig,
} from './tokens.ts';

/** Helpers append their registrations here (each registers its own tokens; a token already taken is an error). */
export const APP_REGISTRATIONS: readonly Registration[] = [
  // the learning log (event sourcing, src/features/study): the account's LearningLog over the app's IndexedDB, and the
  // seams it fills: the read models' feed, the sync's event log and old progress, the Roadmap events
  browserLearning,
  // the language courses' progress on that log (ADR 053): NoemaCore.languages.progress, the runtime's hook
  languageProgress,
  // the community features (src/features/{search,vault,social,reports}): their Supabase adapters and use cases
  ...COMMUNITY_REGISTRATIONS,
  // the study read models (src/features/study) and the search index's store (src/features/catalog)
  ...STUDY_REGISTRATIONS,
  // local-first sync (src/features/sync, docs/SYNC.md): the outbox, the settings registers, the loop and the lease
  registerSync,
  // the learner's own AI (src/features/ai): keys, models, JSON answers, research
  registerAi,
];
/** Helpers append the names they add to window.NoemaCore here (a core name is refused). */
export const BRIDGE_EXTENSIONS: readonly BridgeExtension[] = [
  // the compiled data contracts (src/contracts): the shape checks of the learning log, the content checks and every other
  // reader. In the page their validators are build/contracts.js (src/contracts/lazy.ts; the learning log's own contract is
  // in build/app.js, src/contracts/page.ts); the connector and the Node tools (build/noema-tools.cjs) bundle the same module.
  { name: 'contracts', build: r => r.get(CONTRACTS) },
  // the engine library: the activity core (src/features/activities), the content checks, the activity author and #/engines
  { name: 'engines', build: r => r.get(ENGINES) },
  // the activity runtimes (src/runtimes): ACT.runtime(id) loads one (build/runtimes.js), the content checks read their checks
  { name: 'runtimes', build: r => r.get(RUNTIMES) },
  // the learning log: every write of progress is an event, every read its fold (src/composition/learning.ts has the surface)
  learningBridge,
  // the learning loop and the learning helpers (src/composition/learner-door.ts; their code is build/learner.js): the next
  // step and why, progress, the metacognition stage, quiet mode — learn.* and agents.* over the log, for Today and Progress
  learnerLoopBridge,
  // search, vault, social, reports, engineRequests: the domains of the community screens (src/features/*/ui, NoemaCore.community)
  ...COMMUNITY_BRIDGE,
  // NoemaCore.community: the community screens (search, vault, people, ⚑ reports, Explore, #/engines), loaded on first use
  ...COMMUNITY_APP_BRIDGE,
  // NoemaCore.study (grading, FSRS-6, the queues, progress, XP and the read models) and NoemaCore.catalog (the search
  // index's records, built in the Worker): src/composition/study.ts
  ...STUDY_BRIDGE,
  // the sync loop, the settings, the lease ("in use on another device"): NoemaCloud, engine/loader.js, the account page
  syncBridge,
  // the account's cloud (sign-in, the key/value and conversation channels, files, snapshots, sharing): NoemaCore.cloud is
  // window.NoemaCloud (src/composition/cloud.ts)
  cloudBridge,
  // 👁 the subject's files on this device, in the account and in packages: NoemaCore.sourceFiles
  sourceFilesBridge,
  // the generator of browser-made packs (Gemini) for a Roadmap step: NoemaCore.packgen; its code is
  // build/packgen.js, loaded the first time (src/composition/packgen-door.ts)
  packgenBridge,
  // the Roadmaps domain (graph, tasks, claims, inbox, levels, restructuring), the Roadmap builder (NoemaCore.roadmaps.curriculum,
  // window.NoemaCurriculum) and its services (jobs, sharing, import, From your sources): src/composition/roadmaps-ui.ts
  {
    name: 'roadmaps',
    build: r => roadmapsSurface(r.get(ROADMAP_EVENTS), r.get(ROADMAP_CURRICULUM), r.get(ROADMAP_SERVICES)),
  },
  // 文A language help (src/features/bridges): the lookup and the service; its screens are NoemaShell.bridge (build/ui.js)
  bridgesBridge,
  // 🌐 the machine translation of shared texts (src/features/translation); its screens are NoemaShell.mt (build/ui.js)
  mtBridge,
  // 👁 the file viewer (src/features/viewer): the kinds at once, the readers and the screen in build/viewer.js
  viewerBridge,
  // the content contract for packs generated in the browser (tools/CONTENT_SPEC.md, docs/VISUAL.md): build/authoring.js on first use
  authoringBridge,
  // the conversations with the AI (src/features/tutor: noema.conversation/v1 records in IndexedDB, the backup folder); also window.NoemaConvos
  conversationsBridge,
  // the learner's own AI (src/features/ai, src/features/pack-builder): NoemaCore.ai.llm and .claude, also
  // window.NoemaClaude for the older scripts (engine/lang/95_claude.js; src/composition/ai.ts)
  aiBridge,
  // the learning record as xAPI 1.0.3 and the course as a cmi5 package (src/adapters/xapi, ADR 021; its code in build/xapi.js)
  xapiBridge,
  // the account pages (Me › Profile, AI, Data and sync, Help: src/features/account), drawn for the open subject's engine;
  // their code in build/account.js
  accountBridge,
  // the content checks (src/features/content): the pack, chapter, quality, translation, bridge and activity rules — the
  // generator (NoemaCore.packgen), the library, the activity runtimes and the author. Their code comes with the contracts'
  // validators (build/contracts.js, src/features/content/application/lazy.ts): every caller runs after
  // NoemaCore.contracts.ready() (the root waits for it before it opens a subject or a course, the Roadmaps before their jobs)
  { name: 'content', build: r => r.get(CONTENT) },
  // where the toasts are drawn: the frame (build/ui.js) hands NoemaCore.notify its kit toaster (src/ui/kit/toaster.ts)
  {
    name: 'toasts',
    build: r =>
      Object.freeze({
        use: (s: Parameters<SwitchableSurface['use']>[0]) => {
          r.get(TOAST_SURFACE).use(s);
        },
      }),
  },
  // the language courses before any course is loaded (src/features/languages): the Languages tab, Today, the loader
  languagesBridge,
  // the interface-language runtime (src/features/i18n/application/runtime.ts): NoemaCore.i18nRuntime, also window.NoemaI18n
  // for the older scripts (engine/lang); the typed code of the other bundles reads it here (src/composition/page-core.ts)
  { name: 'i18nRuntime', build: r => r.get(I18N_RUNTIME) },
  // NoemaCore.studyUi: the study area's pages (area 2), mounted by the older page for the open subject: src/composition/study-ui.ts
  ...studyUiBridge(r => r.get(CONTENT)),
];

/** the data contracts of the page, their validators loaded on demand (NoemaCore.contracts) */
/** the interface-language runtime (src/features/i18n/application/runtime.ts): window.NoemaI18n */
export const I18N_RUNTIME = token<I18nRuntime>('core.i18nRuntime', 'the interface-language runtime (window.NoemaI18n)');
export const CONTRACTS = token<LazyContracts>('core.contracts', 'the data contracts, their validators in build/contracts.js');
/** the content checks of the page, their code loaded with the contracts' validators (NoemaCore.content) */
export const CONTENT = token<LazyContentChecks>('core.content', 'the content checks, their code in build/contracts.js');
/** the one load of build/contracts.js both share */
const CHECKS_PIECE = token<() => Promise<ChecksPiece>>('core.checksPiece', 'the load of build/contracts.js');

/** the surface NoemaCore.notify draws on (switchable: the page's `.toasts`, then the frame's toaster) */
export const TOAST_SURFACE = token<SwitchableSurface>('core.toastSurface', 'where the notifier draws (NoemaCore.toasts.use)');

interface PageLike {
  readonly NOEMA_CONFIG?: CoreConfig;
  readonly document?: {
    readonly currentScript?: { readonly src?: string } | null;
  };
  readonly Worker?: new (url: string) => WorkerLike;
  readonly fetch?: typeof fetch;
}

/** Where build/worker.js is: next to this script (read while this script runs, the only time currentScript is it). */
function workerUrlNextTo(script: string | undefined): string | null {
  return script && /app\.js(\?.*)?$/.test(script) ? script.replace(/app\.js(\?.*)?$/, 'worker.js$1') : null;
}

/** Makes the Worker of the Compute pool: build/worker.js, the file next to app.js (the app is served over http(s) only, ADR 003). */
export function workerFactory(page: PageLike, scriptUrl: string | null): () => WorkerLike {
  return () => {
    const W = page.Worker;
    if (!W) throw new NoemaError('compute.unavailable', 'this browser has no Web Workers');
    if (!scriptUrl) throw new NoemaError('compute.unavailable', 'build/worker.js cannot be located');
    return new W(scriptUrl);
  };
}

/** Runs build/engines.js once and hands over its piece. */
export const enginesLoader = (script: string | undefined): (() => Promise<EnginesPiece>) =>
  pieceLoader<EnginesPiece>(script, 'engines', '__noemaEnginesPiece');

/** Runs build/runtimes.js once and hands over its piece. */
export const runtimesLoader = (script: string | undefined): (() => Promise<RuntimesPiece>) =>
  pieceLoader<RuntimesPiece>(script, 'runtimes', '__noemaRuntimesPiece');

/** Runs build/contracts.js once and hands over the compiled contracts and the content checks. */
export const checksLoader = (script: string | undefined): (() => Promise<ChecksPiece>) =>
  pieceLoader<ChecksPiece>(script, 'contracts', '__noemaContractsPiece');

const DIAGNOSTIC_KEYS: ReadonlySet<string> = new Set([JOURNAL_KEY, TELEMETRY_KEY]);

/** The core registrations of the browser (every factory runs on first get). */
export function registerBrowser(c: Container, page: PageLike, scriptUrl: string | null, script?: string): void {
  const fetchOf = (): typeof fetch => {
    const f = page.fetch;
    if (!f) throw new NoemaError('internal.unexpected', 'this browser has no fetch');
    return (u, i) => f(u, i);
  };
  c.value(CONFIG, page.NOEMA_CONFIG ?? {});
  c.register(STORAGE, () => browserStorage());
  c.register(CLOCK, () => systemClock());
  // the interface language: the one runtime of the page (window.NoemaI18n for the older scripts), the I18n port over it
  c.register(I18N_RUNTIME, r => {
    const kv = r.get(STORAGE).kv,
      clock = r.get(CLOCK);
    const json = (k: string): Record<string, unknown> => {
      const v = kv.get(k);
      if (!v.ok || !v.value) return {};
      try {
        return (JSON.parse(v.value) as Record<string, unknown> | null) ?? {};
      } catch {
        return {}; // a value that is not JSON: no settings, the device's language
      }
    };
    /** the last account's a:settings (lang, numerals), read before any account is open, so the first screen is right */
    const settings = (): Record<string, unknown> => {
      const acc = json('noema1:current')['acc'];
      return typeof acc === 'string' && acc ? json(`noema1:${acc}:a:settings`) : {};
    };
    const base =
      script && /build\/app\.js(\?.*)?$/.test(script) ? script.replace(/build\/app\.js(\?.*)?$/, 'engine/i18n/') : 'engine/i18n/';
    // one the page brought before build/app.js (a test page's) is the page's runtime: window.NoemaI18n and NoemaCore.i18nRuntime
    const brought = (page as { NoemaI18n?: I18nRuntime }).NoemaI18n;
    return brought ?? createI18nRuntime(pageI18nHost(page as I18nPage, base, settings, () => clock.now()));
  });
  // the port reads window.NoemaI18n at each call: the runtime start() publishes, or one the page brought (a test page's)
  c.register(I18N, () => noemaI18n(() => (page as { NoemaI18n?: I18nRuntime }).NoemaI18n));
  registerRoadmapServices(c, page);
  // the engine library (src/engines): the expression language, the catalogue and the manifests at once; every engine's code,
  // its Worker bundle and the schema kernel in build/engines.js, loaded the first time one is needed (src/engines/lazy.ts)
  c.register(ENGINES, () => createLazyEngines(enginesLoader(script)));
  // the data contracts and the content checks (src/contracts, src/features/content): their code in build/contracts.js, one
  // piece, loaded the first time either is asked to be ready (NoemaCore.contracts.ready() brings both). The learning log's
  // event contract is in build/app.js (src/contracts/page.ts): the log opens without the piece.
  // the activity runtimes (src/runtimes): manifests at once, the code of all in build/runtimes.js, loaded the first
  // time an activity needs one (ACT.runtime(id)); their checks come with the content checks (build/contracts.js)
  let checksPiece: ChecksPiece | null = null;
  c.register(RUNTIMES, () => createRuntimeLibrary(lazyRuntimePlugins(runtimesLoader(script)), () => checksPiece?.runtimeChecks ?? null));
  c.register(CHECKS_PIECE, () => {
    const load = checksLoader(script);
    return () => load().then(p => (checksPiece = p));
  });
  c.register(COMMUNITY_SCREENS, () => pieceLoader<Screens>(script, 'community', '__noemaCommunityPiece'));
  // the study area's pages (src/features/study/ui): build/study.js, loaded before the first subject opens
  c.register(STUDY_PIECE, () => pieceLoader<StudyPiece>(script, 'study', '__noemaStudyPiece'));
  // 👁 the file viewer (src/features/viewer): build/viewer.js, on build/ui.js's Lit, loaded the first time a file is opened or read
  c.register(VIEWER_PIECE, () => pieceLoader<ViewerPiece>(script, 'viewer', VIEWER_PIECE_KEY));
  // "Create with Claude" (src/features/pack-builder): build/pack-builder.js, loaded the first time a job is made, run or listed
  c.register(PACK_BUILDER_PIECE, r => {
    const load = pieceLoader<{ packBuilderPiece(p: PackBuilderPage): PackBuilderPiece }>(script, 'pack-builder', PACK_BUILDER_PIECE_KEY);
    let made: Promise<PackBuilderPiece> | null = null;
    // pictures from the web: the link helpers here, the search the lazy piece build/images.js (src/composition/images-door.ts)
    const images = pageImageLibrary(script);
    const imgLib: ReturnType<PackBuilderPage['imgLib']> = {
      resolvePictureUrl: url => images.resolvePictureUrl(url),
      searchImages: async (q, o) => {
        const r = await images.searchImages(q, o);
        // the hits as the pack builder's port names them (no empty fields)
        const hits = r.results.map(h => Object.fromEntries(Object.entries(h).filter(([, v]) => v != null)) as unknown as PictureHit);
        return { results: hits, errors: r.errors };
      },
    };
    return () =>
      (made ??= load()
        .then(m =>
          m.packBuilderPiece({
            ...packBuilderNeeds(r),
            fetch: fetchOf(),
            imgLib: () => imgLib,
            srcFiles: () => fromCore<ReturnType<PackBuilderPage['srcFiles']>>('sourceFiles'),
          }),
        )
        .catch((e: unknown) => {
          made = null; // tried again next time
          throw e;
        }));
  });
  // the content contract's texts: build/authoring.js, loaded the first time a pack is generated in the browser
  c.register(AUTHORING_PIECE, () => pieceLoader<AuthoringSpec>(script, 'authoring', AUTHORING_PIECE_KEY));
  c.register(PACKGEN_PIECE, () => pieceLoader<PackGenFactory>(script, 'packgen', PACKGEN_PIECE_KEY));
  // the learning record as xAPI and the course as cmi5 (src/adapters/xapi): build/xapi.js, loaded after the page or on first use
  c.register(XAPI_PIECE, () => pieceLoader<(d: XapiPieceDeps) => XapiPiece>(script, 'xapi', XAPI_PIECE_KEY));
  // the account pages (src/features/account): build/account.js, on build/ui.js's Lit, loaded the first time one opens
  c.register(ACCOUNT_PIECE, () => pieceLoader<AccountPiece>(script, 'account', ACCOUNT_PIECE_KEY));
  c.register(LEARNER_PIECE, () => pieceLoader<LearnerPiece>(script, 'learner', LEARNER_PIECE_KEY));
  // 📥 importing a map and 📚 From your sources: build/roadmap-services.js, loaded the first time one is used (NoemaCore.roadmaps)
  // (built on build/app.js's kernel and Roadmaps domain, src/composition/app-shared.ts: one NoemaError class, review L2-8)
  c.register(ROADMAP_SERVICES_PIECE, () => pieceLoader<RoadmapServicesPiece>(script, 'roadmap-services', ROADMAP_SERVICES_PIECE_KEY));
  // the language courses' runtime (src/features/languages/domain): build/langcore.js, loaded the first time a course opens
  c.register(LANG_RUNTIME, () => pieceLoader<NoemaLang>(script, 'langcore', LANG_RUNTIME_KEY));
  c.register(CONTRACTS, r => {
    const load = r.get(CHECKS_PIECE);
    return lazyContracts(() =>
      Promise.all([load(), r.get(CONTENT).ready()]).then(([p]) => {
        provideContracts(p.contracts); // the domain modules' check in the page's bundles (src/contracts/page.ts)
        return p.contracts;
      }),
    );
  });
  c.register(CONTENT, r => {
    const load = r.get(CHECKS_PIECE);
    // the typed runtimes' checks (src/runtimes: wasm, embed, h5p)
    return lazyContentChecks(() =>
      load().then(p => {
        const runtimes = p.runtimeCheckers(p.runtimeChecks);
        return p.contentChecks(r.get(ENGINES), runtimes);
      }),
    );
  });
  c.register(TOAST_SURFACE, () => switchableSurface());
  c.register(NOTIFIER, r => browserNotifier(r.get(TOAST_SURFACE)));
  c.register(LIFECYCLE, () => browserLifecycle(() => page as never, randomId));
  c.register(TELEMETRY, r => localTelemetry({ store: r.get(STORAGE).kv }));
  c.register(ERRORS, r => {
    const errors = createErrorReporter({
      notifier: r.get(NOTIFIER),
      i18n: r.get(I18N),
      journalStore: r.get(STORAGE).kv,
      telemetry: r.get(TELEMETRY),
    });
    // the learner's "storage is full" warning (loader.storage.full, assertive live region), throttled by the reporter.
    // The diagnostics' own writes (the journal, the counters) are left out: reporting them would report again, forever.
    // The copies that come back by themselves (a cloud account's subjects: src/composition/library-area.ts freeDeviceSpace) make room
    // first, so the next write fits; the learner is still told, since the write that failed is not saved by that.
    let freeing = false;
    r.get(STORAGE).onFull(e => {
      if (DIAGNOSTIC_KEYS.has(e.key)) return;
      errors.report(new NoemaError('storage.quota', 'the browser storage for this site is full', { params: { key: e.key } }), {
        where: 'storage.' + e.store,
        severity: 'error',
        notify: true,
        context: { key: e.key },
      });
      const free = (globalThis as { Noema?: { app?: { freeDeviceSpace?: () => Promise<number> } } }).Noema?.app?.freeDeviceSpace;
      if (!free || freeing) return;
      freeing = true;
      void free()
        .catch(() => 0)
        .finally(() => {
          freeing = false;
        });
    });
    return errors;
  });
  c.register(JOBS, () => buildJobRegistry());
  c.register(COMPUTE, r => {
    const errors = r.get(ERRORS),
      jobs = r.get(JOBS);
    return workerCompute({
      createWorker: workerFactory(page, scriptUrl),
      fallback: inlineCompute(jobs),
      onUnavailable: e => {
        errors.report(e, { where: 'compute.worker', severity: 'info' });
      },
    });
  });
  // the AI providers' adapters: build/ai.js, loaded the first time an AI is asked something (src/composition/ai-door.ts)
  c.register(AI_PIECE, () => pieceLoader<AiPiece>(script, 'ai', AI_PIECE_KEY));
  c.register(AI, r => {
    const cfg = r.get(CONFIG);
    return lazyAiFactory(r.get(AI_PIECE), {
      fetch: fetchOf,
      baseUrl: provider => (provider === 'claude' ? cfg.anthropicBase : cfg.geminiBase),
    });
  });
  c.register(CLOUD, r => {
    const cfg = r.get(CONFIG);
    const key = cfg.supabaseKey || cfg.supabaseAnonKey || '';
    if (!cfg.supabaseUrl || !key) return null;
    return createSupabase({ url: cfg.supabaseUrl, key, fetch: fetchOf(), store: r.get(STORAGE).kv });
  });
}

/** Builds the browser root: the core, the helpers' registrations, frozen. */
export function createAppContainer(
  page: PageLike,
  scriptUrl: string | null,
  extra: readonly Registration[] = [],
  script?: string,
): Container {
  const c = new Container();
  registerBrowser(c, page, scriptUrl, script);
  for (const register of [...APP_REGISTRATIONS, ...extra]) register(c);
  return c.freeze();
}

/** The older globals the engine scripts (engine/*.js) and the node suites (tests/*.js) still call, as names of the bridge
    (the same objects, the same API); the typed code of src/ reaches them by their types through roadmaps-logic.ts, never
    by these names (review L2-4). Each goes when grep finds no caller left. */
export const GLOBAL_ALIASES: readonly (readonly [global: string, path: readonly string[]])[] = [
  ['NoemaCurriculum', ['roadmaps', 'curriculum']], // the Roadmap builder, .Gen and .Edit (src/features/roadmaps/application)
  ['NoemaCurJobs', ['roadmaps', 'jobs']], // the Roadmaps' services (src/features/roadmaps/application/roadmap-services.ts)
  ['NoemaCurShare', ['roadmaps', 'share']],
  ['NoemaCurImport', ['roadmaps', 'import']],
  ['NoemaSourcePlan', ['roadmaps', 'sourcePlan']],
  ['NoemaCloud', ['cloud']], // the account's cloud (src/composition/cloud.ts)
];
function publishAliases(page: object, core: NoemaCoreBridge): void {
  for (const [name, path] of GLOBAL_ALIASES) {
    let v: unknown = core;
    for (const k of path) v = v && typeof v === 'object' ? (v as Record<string, unknown>)[k] : undefined;
    if (v !== undefined) Object.defineProperty(page, name, { value: v, writable: true, enumerable: false, configurable: true });
  }
}

/** Starts the root once per page and publishes window.NoemaCore (read-only; a second app.js leaves the first). */
export function start(page: PageLike & object = globalThis as PageLike & object): NoemaCoreBridge {
  const existing = (page as { NoemaCore?: NoemaCoreBridge }).NoemaCore;
  if (existing) return existing;
  const script = page.document?.currentScript?.src;
  // the modules build/app.js shares with build/ui.js and the lazy pieces (src/composition/app-shared.ts): there before they run
  if (!(APP_SHARED_KEY in page)) Object.defineProperty(page, APP_SHARED_KEY, { value: APP_SHARED, enumerable: false });
  const container = createAppContainer(page, workerUrlNextTo(script), [], script);
  const core = buildBridge(container, BRIDGE_EXTENSIONS);
  Object.defineProperty(page, 'NoemaCore', { value: core, writable: false, enumerable: false, configurable: false });
  publishAliases(page, core);
  // the interface language under its older name, for the older scripts (engine/lang, langcore, cloud.js …)
  const p = page as { NoemaI18n?: I18nRuntime };
  p.NoemaI18n ??= container.get(I18N_RUNTIME);
  publishAiGlobals(page, (core as unknown as { ai: AiBridge }).ai);
  return core;
}
