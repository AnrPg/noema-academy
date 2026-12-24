/* The Roadmaps domain, the Roadmap builder, the 文A bridges' lookup and the Roadmaps' services for node
   (build/roadmaps-node.cjs, an entry of tools/esbuild.mjs): the node suites (tests/curriculum_i18n.js, from_sources.js,
   curriculum_import.js) hand them NoemaCore.roadmaps / NoemaCore.bridges, NoemaCurriculum and the services from here,
   exactly as the app and the connector do (tests/roadmaps_core.js). */
import type { CurriculumApi } from '../features/roadmaps/application/curriculum.ts';
import type { RoadmapServices } from '../features/roadmaps/application/roadmap-services.ts';
import type { I18n } from '../ports/i18n.ts';
import { createImport } from '../features/roadmaps/application/import.ts';
import { createSourcePlan } from '../features/roadmaps/application/source-plan.ts';
import { shareOwnerOps } from '../features/roadmaps/application/share-owner.ts';
import { systemClock } from '../adapters/browser/clock.ts';
import { bridgesDomain, legacyCurriculum, roadmapServicesOver, roadmapsDomain } from './roadmaps.ts';
import { i18nRuntime } from './page-core.ts';

export const roadmaps = roadmapsDomain;
export const bridges = bridgesDomain;
/** The Roadmap builder (window.NoemaCurriculum) over a vm's window: its globals are read at each call, as in the app. */
export const curriculumFor = (win: object): CurriculumApi => legacyCurriculum(() => win);

/** The services over a vm's window and its Roadmap builder: its NoemaCore.ai.llm, NoemaCore.viewer… and its NoemaI18n stub, read
    at the call. */
export function servicesFor(win: Record<string, unknown>, curriculum: CurriculumApi): RoadmapServices {
  return roadmapServicesOver(() => win, {
    curriculum: () => curriculum,
    clock: systemClock(),
    tools: { createImport, createSourcePlan, shareOwnerOps },
    i18n: () => i18nRuntime<Pick<I18n, 't' | 'err'>>(win),
  });
}
