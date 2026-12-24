/**
 * The entry of build/roadmap-dialogs.js (tools/esbuild.mjs, kind "lazy", on build/ui.js's shared Lit and kit): the Roadmap
 * dialogs (src/features/roadmaps/ui/dialogs). NoemaShell.roadmaps (src/composition/roadmap-dialogs-door.ts) runs it the
 * first time one opens; the one-file bundle keeps it as text. The only module with a side effect on import; tests import
 * src/features/roadmaps/ui/dialogs/index.ts instead.
 */
import { defineRoadmapDialogs, roadmapDialogs } from '../features/roadmaps/ui/dialogs/index.ts';
import { ROADMAP_DIALOGS_PIECE_KEY, type RoadmapDialogsPiece } from './roadmap-dialogs-door.ts';

const piece: RoadmapDialogsPiece = { define: defineRoadmapDialogs, dialogs: roadmapDialogs };
(globalThis as Record<string, unknown>)[ROADMAP_DIALOGS_PIECE_KEY] = piece;
