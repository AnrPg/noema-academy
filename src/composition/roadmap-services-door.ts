/* NoemaCore.roadmaps.import and .sourcePlan in the app: 📥 importing a map and 📚 From your sources run in the lazy piece
   build/roadmap-services.js (src/composition/roadmap-services-piece.ts), off the start path (review L-2), with the owner's
   and the invitations' operations of sharing (share-owner.ts, which createShare loads itself). Here are their facades:
   every operation that returns a promise loads the piece first, so the first call of a dialog or a wizard (parse a map
   behind the import dialog's door, inventory, unzip, propose, create) brings it in; an operation that answers at once
   needs the piece loaded — NoemaCore.roadmaps.ready() — and says so otherwise. The connector and the node suites make the
   services directly (createRoadmapServices, src/composition/roadmaps-node.ts). Nothing runs at import. */
import { NoemaError } from '../kernel/errors.ts';
import type { ImportService, createImport } from '../features/roadmaps/application/import.ts';
import type { SourcePlanService, createSourcePlan } from '../features/roadmaps/application/source-plan.ts';
import type { ServiceDeps } from '../features/roadmaps/application/services.ts';
import type { shareOwnerOps } from '../features/roadmaps/application/share-owner.ts';
import { token } from './container.ts';

/** Where build/roadmap-services.js leaves its module (src/composition/roadmap-services-piece.ts). */
export const ROADMAP_SERVICES_PIECE_KEY = '__noemaRoadmapServicesPiece';

export interface RoadmapServicesPiece {
  createImport: typeof createImport;
  createSourcePlan: typeof createSourcePlan;
  shareOwnerOps: typeof shareOwnerOps;
}

/** the load of build/roadmap-services.js (registered by the browser root, next to build/app.js) */
export const ROADMAP_SERVICES_PIECE = token<() => Promise<RoadmapServicesPiece>>(
  'roadmaps.import.piece',
  "the load of build/roadmap-services.js (importing a map, From your sources, the owner's side of sharing)",
);

/** 'async': the operation returns a promise, the piece is loaded first; 'now': it answers at once, the piece must be in. */
type Shape<T> = Readonly<Record<keyof T, 'async' | 'now'>>;

const IMPORT_SHAPE: Shape<ImportService> = {
  parse: 'now',
  aiRead: 'async',
  matchFiles: 'now',
  unzipMaterial: 'async',
  create: 'async',
  detect: 'now',
  fixCaps: 'now',
  parseOutline: 'now',
  treeToGraph: 'now',
  parseMermaid: 'now',
  parseArrows: 'now',
  parseJSON: 'now',
  parseRef: 'now',
  refMatches: 'now',
  splitFileSection: 'now',
  record: 'now',
  S_IMPORT: 'now',
};

const SOURCES_SHAPE: Shape<SourcePlanService> = {
  inventory: 'async',
  estimate: 'now',
  propose: 'async',
  task: 'now',
  fromAnswer: 'now',
  fromClaude: 'now',
  extendFromClaude: 'now',
  linkFromClaude: 'now',
  check: 'now',
  roadmapImport: 'now',
  mapText: 'now',
  courseBrief: 'now',
  courseMessage: 'now',
  units: 'now',
  S_PLAN: 'now',
  COURSE_MAX: 'now',
};

const FILE = 'build/roadmap-services.js';

/** A service of the piece behind its facade: `load` brings it (once), `now` is it when it is in. */
function facade<T extends object>(load: () => Promise<T>, now: () => T | null, shape: Shape<T>, name: string): T {
  const out: Record<string, unknown> = {};
  const loaded = (k: string): unknown => {
    const s = now();
    if (!s)
      throw new NoemaError('dependency.unavailable', `${FILE} is not loaded yet (${name}.${k}): await NoemaCore.roadmaps.ready()`, {
        params: { dependency: FILE },
      });
    return (s as Record<string, unknown>)[k];
  };
  for (const k of Object.keys(shape)) {
    if (shape[k as keyof T] === 'async')
      out[k] = (...a: unknown[]): Promise<unknown> =>
        load().then(s => {
          const f = (s as Record<string, unknown>)[k];
          if (typeof f !== 'function') throw new NoemaError('invariant.failed', `${name}.${k} is not an operation`);
          return (f as (...x: unknown[]) => unknown)(...a);
        });
    else Object.defineProperty(out, k, { enumerable: true, get: () => loaded(k) });
  }
  return Object.freeze(out) as T;
}

export interface RoadmapImportTools {
  import: ImportService;
  sourcePlan: SourcePlanService;
  /** loads build/roadmap-services.js (once): afterwards every operation answers at once */
  ready: () => Promise<void>;
}

/** The facades over the piece, made with the services' deps when the piece first comes in. */
export function lazyRoadmapTools(piece: () => Promise<RoadmapServicesPiece>, deps: ServiceDeps): RoadmapImportTools {
  let made: { import: ImportService; sourcePlan: SourcePlanService } | null = null;
  let loading: Promise<{ import: ImportService; sourcePlan: SourcePlanService }> | null = null;
  const load = (): Promise<{ import: ImportService; sourcePlan: SourcePlanService }> =>
    made
      ? Promise.resolve(made)
      : (loading ??= piece()
          .then(p => (made ??= { import: p.createImport(deps), sourcePlan: p.createSourcePlan(deps) }))
          .catch((e: unknown) => {
            loading = null; // a failed load may be tried again
            throw e;
          }));
  return Object.freeze({
    import: facade(
      () => load().then(m => m.import),
      () => made?.import ?? null,
      IMPORT_SHAPE,
      'import',
    ),
    sourcePlan: facade(
      () => load().then(m => m.sourcePlan),
      () => made?.sourcePlan ?? null,
      SOURCES_SHAPE,
      'sourcePlan',
    ),
    ready: () => load().then(() => undefined),
  });
}
