/**
 * The modules build/app.js shares with the scripts that run after it — build/ui.js and every lazy piece built with
 * `shared: 'app'`, 'ui' or 'inst' (tools/esbuild.mjs: build/study.js, account.js, packgen.js, pack-builder.js,
 * roadmap-services.js, the screens' pieces) — review L2-8 and P4 review 1 R5: one NoemaError class (an error made in a piece
 * is `instanceof` the app's), one copy of the kernel, of the adapters and of the domains they build on. The app's start
 * (src/composition/browser.ts start()) puts this table on globalThis.__noemaAppShared before any other script runs; the
 * build turns every import of one of these modules into a read of that table. Only modules build/app.js holds whole are
 * here (a module here is kept whole in build/app.js). The keys are the path from the repository's root; tools/esbuild.mjs
 * reads them from this file.
 */
import * as kernelErrors from '../kernel/errors.ts';
import * as kernelResult from '../kernel/result.ts';
import * as kernelText from '../kernel/text.ts';
import * as rulesLevels from '../contracts/rules/levels.ts';
import * as rulesSpec from '../contracts/rules/spec.ts';
import * as roadmapGraph from '../features/roadmaps/domain/graph.ts';
import * as roadmapLevels from '../features/roadmaps/domain/levels.ts';
import * as roadmapModel from '../features/roadmaps/domain/model.ts';
import * as roadmapShare from '../features/roadmaps/domain/share.ts';
import * as roadmapTexts from '../features/roadmaps/domain/texts.ts';
import * as roadmapServices from '../features/roadmaps/application/services.ts';
import * as roadmapShareRows from '../features/roadmaps/application/share-rows.ts';
import * as servicesKey from './roadmap-services-key.ts';
import * as kernelDay from '../kernel/day.ts';
import * as kernelStatechart from '../kernel/statechart.ts';
import * as portsAi from '../ports/ai.ts';
import * as browserClock from '../adapters/browser/clock.ts';
import * as browserI18n from '../adapters/browser/i18n.ts';
import * as browserIdbRecords from '../adapters/browser/idb-records.ts';
import * as localHttp from '../adapters/local/http.ts';
import * as memoryI18n from '../adapters/memory/i18n.ts';
import * as aiProviders from '../features/ai/domain/providers.ts';
import * as aiReplyLanguage from '../features/ai/domain/reply-language.ts';
import * as bridgeWords from '../features/bridges/domain/words.ts';
import * as catalogRecords from '../features/catalog/domain/records.ts';
import * as roadmapI18n from '../features/roadmaps/domain/i18n.ts';
import * as roadmapRestructure from '../features/roadmaps/domain/restructure.ts';
import * as roadmapStatus from '../features/roadmaps/domain/status.ts';
import * as roadmapWork from '../features/roadmaps/domain/work.ts';
import * as searchFold from '../features/search/domain/fold.ts';
import * as studyEventTypes from '../features/study/domain/events/types.ts';
import * as studyFsrs from '../features/study/domain/fsrs.ts';
import * as studyQueries from '../features/study/domain/queries.ts';
import * as studyRouteTable from '../features/study/ui/route-table.ts';
import * as viewerKinds from '../features/viewer/domain/kinds.ts';
import * as uiRoutes from '../ui/router/routes.ts';
import * as communityHost from './community-host.ts';
import * as container from './container.ts';
import * as pieces from './pieces.ts';
import * as tokens from './tokens.ts';

/** Where build/app.js leaves the table for its piece. */
export const APP_SHARED_KEY = '__noemaAppShared';

export const APP_SHARED: Readonly<Record<string, object>> = Object.freeze({
  'src/kernel/errors.ts': kernelErrors,
  'src/kernel/result.ts': kernelResult,
  'src/kernel/text.ts': kernelText,
  'src/contracts/rules/levels.ts': rulesLevels,
  'src/contracts/rules/spec.ts': rulesSpec,
  'src/features/roadmaps/domain/graph.ts': roadmapGraph,
  'src/features/roadmaps/domain/levels.ts': roadmapLevels,
  'src/features/roadmaps/domain/model.ts': roadmapModel,
  'src/features/roadmaps/domain/share.ts': roadmapShare,
  'src/features/roadmaps/domain/texts.ts': roadmapTexts,
  'src/features/roadmaps/application/services.ts': roadmapServices,
  'src/features/roadmaps/application/share-rows.ts': roadmapShareRows,
  'src/composition/roadmap-services-key.ts': servicesKey,
  'src/kernel/day.ts': kernelDay,
  'src/kernel/statechart.ts': kernelStatechart,
  'src/ports/ai.ts': portsAi,
  'src/adapters/browser/clock.ts': browserClock,
  'src/adapters/browser/i18n.ts': browserI18n,
  'src/adapters/browser/idb-records.ts': browserIdbRecords,
  'src/adapters/local/http.ts': localHttp,
  'src/adapters/memory/i18n.ts': memoryI18n,
  'src/features/ai/domain/providers.ts': aiProviders,
  'src/features/ai/domain/reply-language.ts': aiReplyLanguage,
  'src/features/bridges/domain/words.ts': bridgeWords,
  'src/features/catalog/domain/records.ts': catalogRecords,
  'src/features/roadmaps/domain/i18n.ts': roadmapI18n,
  'src/features/roadmaps/domain/restructure.ts': roadmapRestructure,
  'src/features/roadmaps/domain/status.ts': roadmapStatus,
  'src/features/roadmaps/domain/work.ts': roadmapWork,
  'src/features/search/domain/fold.ts': searchFold,
  'src/features/study/domain/events/types.ts': studyEventTypes,
  'src/features/study/domain/fsrs.ts': studyFsrs,
  'src/features/study/domain/queries.ts': studyQueries,
  'src/features/study/ui/route-table.ts': studyRouteTable,
  'src/features/viewer/domain/kinds.ts': viewerKinds,
  'src/ui/router/routes.ts': uiRoutes,
  'src/composition/community-host.ts': communityHost,
  'src/composition/container.ts': container,
  'src/composition/pieces.ts': pieces,
  'src/composition/tokens.ts': tokens,
});
