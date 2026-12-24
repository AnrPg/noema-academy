/**
 * The modules build/app.js shares with its lazy piece build/roadmap-services.js (review L2-8): one NoemaError class (an error
 * made in the piece is `instanceof` the app's), one copy of the kernel and of the Roadmaps' domain the piece builds on. The
 * piece's door (src/composition/browser.ts, ROADMAP_SERVICES_PIECE) puts this table on globalThis.__noemaAppShared before the
 * piece runs; the piece is built with `shared: 'app'` (tools/esbuild.mjs), which turns every import of one of these modules
 * into a read of that table. The keys are the path from the repository's root; tools/esbuild.mjs reads them from this file.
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
});
