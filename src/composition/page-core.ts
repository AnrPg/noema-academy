/**
 * The older surfaces of window.NoemaCore (build/app.js: src/composition/browser.ts) as the typed code reaches them: the
 * account's cloud (NoemaCore.cloud, src/composition/cloud.ts), the subject's files (NoemaCore.sourceFiles,
 * src/composition/source-files.ts), the conversations with the AI (NoemaCore.conversations), the learner's own AI
 * (NoemaCore.ai.llm / .claude, src/composition/ai.ts) and the interface-language runtime (NoemaCore.i18nRuntime,
 * src/features/i18n/application/runtime.ts). The code of src/ asks here, never for the older global names (window.NoemaCloud,
 * NoemaCore.sourceFiles, NoemaConvos, NoemaCore.ai.llm, NoemaClaude, NoemaI18n), which stay only for the older scripts that still call them.
 * Each caller types what it uses; every one may be missing (a test page, a page without the cloud), so each use asks first.
 */
import type { I18nRuntime } from '../features/i18n/application/runtime.ts';

/** the names of NoemaCore read here */
export type CoreSurface = 'cloud' | 'sourceFiles' | 'conversations';

interface PageCore {
  readonly cloud?: unknown;
  readonly sourceFiles?: unknown;
  readonly conversations?: unknown;
  readonly i18nRuntime?: I18nRuntime;
  readonly ai?: { readonly llm?: unknown; readonly claude?: unknown };
}
const coreOf = (page: object): PageCore | undefined => (page as { NoemaCore?: PageCore }).NoemaCore;

/** NoemaCore.cloud, .sourceFiles or .conversations, as the caller types it (undefined before build/app.js has run). */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- as querySelector<T>: the caller names the shape it uses of the surface
export function fromCore<T>(name: CoreSurface, page: object = globalThis): T | undefined {
  return coreOf(page)?.[name] as T | undefined;
}

/** NoemaCore.ai.llm or .claude, as the caller types it. */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- as querySelector<T>: the caller names the shape it uses of the surface
export function aiOf<T>(name: 'llm' | 'claude', page: object = globalThis): T | undefined {
  return coreOf(page)?.ai?.[name] as T | undefined;
}

/** NoemaCore.i18nRuntime: the page's one interface-language runtime (or the one a test page brought), as the caller types it. */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- as querySelector<T>: the caller names the shape it uses of the surface
export function i18nRuntime<T = I18nRuntime>(page: object = globalThis): T | undefined {
  return coreOf(page)?.i18nRuntime as T | undefined;
}
