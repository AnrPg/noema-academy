/* The Roadmaps feature as the roots hand it out: the domain (src/features/roadmaps/domain) and the 文A bridges' lookup
   (src/features/bridges/domain), and — in the app — the services that need the learning log.

   NoemaCore.roadmaps (old UI, phase bridge; also the connector's scope for the app files it runs) is the domain's functions
   as they are (plain values; a Result where an operation can fail: { ok, value } | { ok: false, error }) plus, in the app:
     levels.view(account, c, mastered) · levels.advance(account, c, mastered, now) · levels.testTaken(account, c, level, score, o)
     restructure.apply(account, c, proposalId, packs, now) · restructure.decline(c, proposalId, now)
     jobs · share · import · sourcePlan — the services (src/features/roadmaps/application/roadmap-services.ts), published
     also as window.NoemaCurJobs · NoemaCurShare · NoemaCurImport · NoemaSourcePlan for the older callers
   NoemaCore.bridges: pairKey · pairOf · available · splitBridge · mergeBridges. */
import * as domain from '../features/roadmaps/domain/index.ts';
import * as bridges from '../features/bridges/domain/lookup.ts';
import { createLevelService } from '../features/roadmaps/application/levels.ts';
import { applyProposal, declineProposal } from '../features/roadmaps/application/restructure.ts';
import type { RoadmapEventLog, RoadmapPacks } from '../features/roadmaps/application/ports.ts';
import type { Roadmap } from '../features/roadmaps/domain/model.ts';
import type { CurriculumApi } from '../features/roadmaps/application/curriculum-api.ts';
import { createRoadmapServices, type RoadmapServices } from '../features/roadmaps/application/roadmap-services.ts';
import { legacyWorld } from '../adapters/roadmaps-legacy/world.ts';
import type { I18n } from '../ports/i18n.ts';
import { NoemaError } from '../kernel/errors.ts';
import { token, type Container } from './container.ts';
import { CLOCK, I18N } from './tokens.ts';

export const ROADMAP_EVENTS = token<RoadmapEventLog>(
  'roadmaps.events',
  'the Roadmap events of the learning log (levels reached, restructurings)',
);

export const ROADMAP_SERVICES = token<RoadmapServices>(
  'roadmaps.services',
  "the Roadmaps' services: jobs for the Claude app, sharing, importing a map, From your sources",
);

/** The services over a root of the older scripts (window, the connector's scope, a test's window): the curriculum module
    (engine/curriculum.js) and the other globals are read there at every call. */
export function roadmapServicesOver(
  root: () => Record<string, unknown>,
  o: { now: () => number; i18n?: (() => Pick<I18n, 't' | 'err'> | undefined) | undefined; events?: RoadmapEventLog | undefined },
): RoadmapServices {
  const curriculum = (): CurriculumApi => {
    const c = root()['NoemaCurriculum'] as CurriculumApi | undefined;
    if (!c) throw new NoemaError('dependency.unavailable', 'the curriculum module (NoemaCurriculum) is not loaded');
    return c;
  };
  const { i18n } = o;
  return createRoadmapServices({
    curriculum,
    world: legacyWorld(root),
    now: o.now,
    events: o.events,
    texts: () => {
      const I = i18n?.();
      return I ? { t: (k, p) => I.t(k, p), err: e => I.err(e) } : undefined;
    },
  });
}

/** The app's services (window is their root): the learner's words, the clock and the learning log's Roadmap events. */
export function registerRoadmapServices(c: Container, page: object): void {
  const root = (): Record<string, unknown> => page as Record<string, unknown>;
  c.register(ROADMAP_SERVICES, r => {
    const clock = r.get(CLOCK),
      i18n = r.get(I18N);
    return roadmapServicesOver(root, { now: () => clock.now(), i18n: () => i18n, events: r.get(ROADMAP_EVENTS) });
  });
}

/** The older callers' names of the services (engine/curmap.js, curriculum.js, src/composition/roadmaps-ui.ts…). */
export function publishRoadmapAliases(page: object, s: RoadmapServices): void {
  const names: Record<string, unknown> = {
    NoemaCurJobs: s.jobs,
    NoemaCurShare: s.share,
    NoemaCurImport: s.import,
    NoemaSourcePlan: s.sourcePlan,
  };
  for (const [name, value] of Object.entries(names))
    Object.defineProperty(page, name, { value, writable: false, enumerable: false, configurable: false });
}

/** The domain alone (the connector, Node tools, tests). */
export const roadmapsDomain = Object.freeze({ ...domain });
export const bridgesDomain = Object.freeze({ ...bridges });

/** The app's surface: the domain and the services over the learning log. */
export function roadmapsSurface(log: RoadmapEventLog, services: RoadmapServices): Readonly<Record<string, unknown>> {
  const levels = createLevelService(log);
  return Object.freeze({
    ...domain,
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
  });
}
