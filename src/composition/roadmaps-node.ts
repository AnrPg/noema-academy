/* The Roadmaps domain, the Roadmap builder and the 文A bridges' lookup for node (build/roadmaps-node.cjs, an entry of
   tools/esbuild.mjs): the node suites that run the older engine files in a vm (tests/curriculum_i18n.js, from_sources.js,
   curriculum_import.js) hand them NoemaCore.roadmaps / NoemaCore.bridges and NoemaCurriculum from here, exactly as the app
   and the connector do (tests/roadmaps_core.js). */
import type { CurriculumApi } from '../features/roadmaps/application/curriculum.ts';
import { bridgesDomain, legacyCurriculum, roadmapsDomain } from './roadmaps.ts';

export const roadmaps = roadmapsDomain;
export const bridges = bridgesDomain;
/** The Roadmap builder (window.NoemaCurriculum) over a vm's window: its globals are read at each call, as in the app. */
export const curriculumFor = (win: object): CurriculumApi => legacyCurriculum(() => win);
