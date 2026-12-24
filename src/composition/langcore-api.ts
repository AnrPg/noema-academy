/**
 * The NoemaLang object (engine/langcore.js's root.NoemaLang) built from the TypeScript language runtime
 * (src/features/languages/domain/lang-api.ts): the same names, the same values; dayNumber() reads the device's clock when no
 * moment is given. A plain object (not the module's namespace), so callers may extend it as they extended the old one.
 */
import * as API from '../features/languages/domain/lang-api.ts';
import { setLangClock, type LangClock } from '../features/languages/domain/lang-claude.ts';
import { setProgressHook, type ProgressHook } from '../features/languages/domain/lang-learner.ts';
import { setLangTexts, type LangTexts } from '../features/languages/domain/lang-text.ts';

export type NoemaLang = Omit<typeof API, 'dayNumber'> & { dayNumber(d?: Date): number };

/** What the runtime is given by its composition root (texts and hook left out: what an earlier root of the realm set, else
    none — another root in the same realm, e.g. the connector next to a page, does not take the page's away). */
export interface LangRuntimeDeps {
  /** P8: the clock and random source (account courses, the queue, inbox keys); default the device's */
  readonly clock?: LangClock;
  /** the words of the runtime (default: a key reads as its last segment) */
  readonly texts?: LangTexts;
  /** ADR 053: where the learner's changes go (default none: SM-2 schedules in L alone) */
  readonly hook?: ProgressHook;
}

/**
 * The runtime, its dependencies given here — the one place a composition root hands them over. The domain still keeps them
 * in module state (setLangClock, setLangTexts, setProgressHook: a phase bridge while the old views call the module's
 * functions directly, ADR 053 · TECH_DEBT TD-12), so one runtime per realm: a later call replaces what an earlier one set.
 */
export function noemaLang(deps: LangRuntimeDeps = {}): NoemaLang {
  setLangClock(deps.clock ?? { now: () => Date.now(), random: () => Math.random() });
  if (deps.texts) setLangTexts(deps.texts);
  if (deps.hook) setProgressHook(deps.hook);
  return { ...API, dayNumber: (d: Date = new Date()) => API.dayNumber(d) };
}
