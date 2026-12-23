/* The Roadmaps domain, the 文A bridges' lookup and the Roadmaps' services for node (build/roadmaps-node.cjs, an entry of
   tools/esbuild.mjs): the node suites that run the older engine files in a vm (tests/curriculum_i18n.js, from_sources.js,
   curriculum_import.js) hand them NoemaCore.roadmaps / NoemaCore.bridges and the services from here, exactly as the app and
   the connector do (tests/roadmaps_core.js). */
import type { I18n } from '../ports/i18n.ts';
import { bridgesDomain, roadmapServicesOver, roadmapsDomain } from './roadmaps.ts';
import type { RoadmapServices } from '../features/roadmaps/application/roadmap-services.ts';

export const roadmaps = roadmapsDomain;
export const bridges = bridgesDomain;

/** The services over a vm's window: its NoemaCurriculum, NoemaLLM, NoemaCore.viewer… and its NoemaI18n stub, read at the call. */
export function servicesFor(win: Record<string, unknown>): RoadmapServices {
  return roadmapServicesOver(() => win, {
    now: () => Date.now(),
    i18n: () => win['NoemaI18n'] as Pick<I18n, 't' | 'err'> | undefined,
  });
}
