/* The Roadmaps feature as the roots hand it out: the domain (src/features/roadmaps/domain) and the 文A bridges' lookup
   (src/features/bridges/domain), and — in the app — the services that need the learning log.

   NoemaCore.roadmaps (old UI, phase bridge; also the connector's scope for the app files it runs) is the domain's functions
   as they are (plain values; a Result where an operation can fail: { ok, value } | { ok: false, error }) plus, in the app:
     levels.view(account, c, mastered) · levels.advance(account, c, mastered, now) · levels.testTaken(account, c, level, score, o)
     restructure.apply(account, c, proposalId, packs, now) · restructure.decline(c, proposalId, now)
     curriculum: the Roadmap builder, its step generator (.Gen) and its map editor (.Edit) (src/features/roadmaps/application
       curriculum.ts, generation.ts, editing.ts) over the older engine scripts (src/adapters/roadmaps-legacy); the page also
       has it as window.NoemaCurriculum (browser.ts), the connector's scope and the node suites by that name too
     jobs · share · import · sourcePlan — the services (src/features/roadmaps/application/roadmap-services.ts), published
     also as window.NoemaCurJobs · NoemaCurShare · NoemaCurImport · NoemaSourcePlan for the older callers
     ready() — import and sourcePlan run in the lazy piece build/roadmap-services.js (src/composition/roadmap-services-door.ts):
       their operations that return a promise load it; the others answer once it is in
   NoemaCore.bridges: pairKey · pairOf · available · splitBridge · mergeBridges. */
import * as domain from '../features/roadmaps/domain/index.ts';
import * as bridges from '../features/bridges/domain/lookup.ts';
import { createLevelService } from '../features/roadmaps/application/levels.ts';
import { applyProposal, declineProposal } from '../features/roadmaps/application/restructure.ts';
import type { RoadmapEventLog, RoadmapPacks } from '../features/roadmaps/application/ports.ts';
import type { Roadmap } from '../features/roadmaps/domain/model.ts';
import { createCurriculum, type CurriculumApi } from '../features/roadmaps/application/curriculum.ts';
import { legacyCurriculumPorts, type CurriculumGlobals, type ShareClaims } from '../adapters/roadmaps-legacy/curriculum.ts';
import { systemClock } from '../adapters/browser/clock.ts';
import type { Clock } from '../ports/clock.ts';
import type { RoadmapServices } from '../features/roadmaps/application/roadmap-services.ts';
import { createJobs } from '../features/roadmaps/application/jobs.ts';
import { createShare } from '../features/roadmaps/application/share.ts';
import type { ServiceClock, ServiceDeps } from '../features/roadmaps/application/services.ts';
import { lazyRoadmapTools, ROADMAP_SERVICES_PIECE, type RoadmapServicesPiece } from './roadmap-services-door.ts';
import { legacyWorld } from '../adapters/roadmaps-legacy/world.ts';
import type { I18n } from '../ports/i18n.ts';
import { token, type Container } from './container.ts';
import { CLOCK, I18N } from './tokens.ts';

export const ROADMAP_EVENTS = token<RoadmapEventLog>(
  'roadmaps.events',
  'the Roadmap events of the learning log (levels reached, restructurings)',
);

export const ROADMAP_SERVICES = token<AppRoadmapServices>(
  'roadmaps.services',
  "the Roadmaps' services: jobs for the Claude app, sharing, importing a map, From your sources",
);

export const ROADMAP_CURRICULUM = token<CurriculumApi>(
  'roadmaps.curriculum',
  'the Roadmap builder, its step generator and its map editor (NoemaCore.roadmaps.curriculum, window.NoemaCurriculum)',
);

/** The app's services: the eager ones and the facades of build/roadmap-services.js, with ready() to load it. */
export type AppRoadmapServices = RoadmapServices & { ready: () => Promise<void> };

/** The services over a root of the older scripts (window, the connector's scope, a test's window), whose other globals are
    read there at every call, and over the Roadmap builder (NoemaCore.roadmaps.curriculum). `tools`: importing a map, From
    your sources and the owner's side of sharing — the modules themselves (node), or the load of build/roadmap-services.js
    (the app: their facades, review L-2; this module never imports them, so they stay off build/app.js). */
export function roadmapServicesOver(
  root: () => Record<string, unknown>,
  o: {
    curriculum: () => CurriculumApi;
    clock: ServiceClock;
    tools: RoadmapServicesPiece | (() => Promise<RoadmapServicesPiece>);
    i18n?: (() => Pick<I18n, 't' | 'err'> | undefined) | undefined;
    events?: RoadmapEventLog | undefined;
  },
): AppRoadmapServices {
  const { i18n, tools } = o;
  const deps: ServiceDeps & { events?: RoadmapEventLog | undefined } = {
    curriculum: o.curriculum,
    world: legacyWorld(root),
    clock: o.clock,
    events: o.events,
    texts: () => {
      const I = i18n?.();
      return I ? { t: (k, p) => I.t(k, p), err: e => I.err(e) } : undefined;
    },
  };
  const lazy =
    typeof tools === 'function'
      ? lazyRoadmapTools(tools, deps)
      : {
          import: tools.createImport(deps),
          sourcePlan: tools.createSourcePlan(deps),
          ready: () => Promise.resolve(),
        };
  return Object.freeze({
    jobs: Object.freeze(createJobs(deps)),
    share: Object.freeze(createShare(deps, tools)),
    import: Object.freeze(lazy.import),
    sourcePlan: Object.freeze(lazy.sourcePlan),
    ready: lazy.ready,
  });
}

/** The app's Roadmap builder and services (window is their root): the learner's words, the clock and the learning log's
    Roadmap events. */
export function registerRoadmapServices(c: Container, page: object): void {
  const root = (): Record<string, unknown> => page as Record<string, unknown>;
  // the builder reaches sharing (claims of a shared Roadmap) through the container, at the call: the services are made
  // over the builder, so this getter is the one link back (never window.NoemaCurShare)
  c.register(ROADMAP_CURRICULUM, r =>
    legacyCurriculum(
      () => page,
      r.get(CLOCK),
      () => r.get(ROADMAP_SERVICES).share,
    ),
  );
  c.register(ROADMAP_SERVICES, r => {
    const clock = r.get(CLOCK),
      i18n = r.get(I18N),
      curriculum = r.get(ROADMAP_CURRICULUM);
    return roadmapServicesOver(root, {
      curriculum: () => curriculum,
      clock,
      tools: r.get(ROADMAP_SERVICES_PIECE),
      i18n: () => i18n,
      events: r.get(ROADMAP_EVENTS),
    });
  });
}

/** The domain alone (the connector, Node tools, tests). */
export const roadmapsDomain = Object.freeze({ ...domain });
export const bridgesDomain = Object.freeze({ ...bridges });

/** The Roadmap builder over the globals of `page()` (the window, the connector's scope, a vm's window), read at each call. */
export function legacyCurriculum(
  page: () => CurriculumGlobals,
  clock: Clock = systemClock(),
  share?: () => ShareClaims | undefined,
): CurriculumApi {
  return createCurriculum({ ...legacyCurriculumPorts(page, share ? { share } : {}), clock, random: Math.random });
}

/** The app's surface: the domain, the services over the learning log and the Roadmap builder. */
export function roadmapsSurface(log: RoadmapEventLog, curriculum: CurriculumApi, services: AppRoadmapServices) {
  const levels = createLevelService(log);
  return Object.freeze({
    ...domain,
    curriculum,
    levels: Object.freeze(levels),
    restructure: Object.freeze({
      apply: (account: string, c: Roadmap, id: string, packs: RoadmapPacks, now: number) =>
        applyProposal(account, c, id, { packs, log, now }),
      decline: (c: Roadmap, id: string, now: number) => declineProposal(c, id, now),
    }),
    jobs: services.jobs,
    share: services.share,
    import: services.import,
    sourcePlan: services.sourcePlan,
    /** loads build/roadmap-services.js: afterwards import and sourcePlan answer at once */
    ready: services.ready,
  });
}

/** NoemaCore.roadmaps as the app publishes it: the type the typed areas read it by (src/composition/roadmaps-logic.ts). */
export type RoadmapsSurface = ReturnType<typeof roadmapsSurface>;
