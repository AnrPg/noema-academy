/**
 * The entry of build/roadmap-services.js (tools/esbuild.mjs, kind "lazy"): 📥 importing a map and 📚 From your sources
 * (src/features/roadmaps/application import.ts, source-plan.ts and their domain) and the owner's and the invitations'
 * operations of sharing (share-owner.ts). NoemaCore.roadmaps.import / .sourcePlan (src/composition/roadmap-services-door.ts)
 * and NoemaCore.roadmaps.share run it the first time one of them is used. The only module with a side effect on
 * import; tests import the services.
 */
import { createImport } from '../features/roadmaps/application/import.ts';
import { createSourcePlan } from '../features/roadmaps/application/source-plan.ts';
import { shareOwnerOps } from '../features/roadmaps/application/share-owner.ts';
import type { RoadmapServicesPiece } from './roadmap-services-door.ts';
import { ROADMAP_SERVICES_PIECE_KEY } from './roadmap-services-key.ts';

const piece: RoadmapServicesPiece = { createImport, createSourcePlan, shareOwnerOps };
(globalThis as Record<string, unknown>)[ROADMAP_SERVICES_PIECE_KEY] = piece;
