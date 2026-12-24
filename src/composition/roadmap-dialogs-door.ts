/**
 * NoemaShell.roadmaps (build/ui.js; window.NoemaCurMap while the older screens call it by that name): the Roadmap dialogs
 * of src/features/roadmaps/ui/dialogs — a new Roadmap and its planning, subjects on steps, a step's editor and sources,
 * importing a map, the settings. What answers at once is in roadmap-dialogs-gate.ts (nodeInfo, exportMap); the dialogs are the lazy piece
 * build/roadmap-dialogs.js (src/composition/roadmap-dialogs-piece.ts, on build/ui.js's Lit and kit), run the first time
 * one opens.
 */
import type { RoadmapDialogs } from '../features/roadmaps/ui/dialogs/index.ts';
import type { RoadmapsData } from '../features/roadmaps/ui/index.ts';
import type { I18n } from '../ports/i18n.ts';
import { pieceLoader } from './pieces.ts';
import { roadmapDialogsGate } from './roadmap-dialogs-gate.ts';
import { roadmapToolsReady } from './roadmaps-logic.ts';
import { shareTable } from './shared-stamps.ts';
import { UI_SHARED, UI_SHARED_KEY } from './ui-shared.ts';

/** Where build/roadmap-dialogs.js leaves its module (src/composition/roadmap-dialogs-piece.ts). */
export const ROADMAP_DIALOGS_PIECE_KEY = '__noemaRoadmapDialogsPiece';

export interface RoadmapDialogsPiece {
  define(registry: CustomElementRegistry): void;
  dialogs(data: RoadmapsData, i18n: I18n): RoadmapDialogs;
}

export function roadmapDialogsDoor(
  data: RoadmapsData,
  i18n: I18n,
  page: { readonly customElements: CustomElementRegistry },
  script: string | undefined,
  report: (e: unknown, where: string) => void,
): RoadmapDialogs {
  shareTable(UI_SHARED_KEY, UI_SHARED);
  return roadmapDialogsGate({
    load: pieceLoader<RoadmapDialogsPiece>(script, 'roadmap-dialogs', ROADMAP_DIALOGS_PIECE_KEY),
    toolsReady: () => roadmapToolsReady(globalThis),
    data,
    i18n,
    page,
    report,
  });
}
