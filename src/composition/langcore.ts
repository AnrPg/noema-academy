/**
 * build/langcore.js — the language runtime for a page or a script (an IIFE): sets globalThis.NoemaLang, the object the
 * deleted engine/langcore.js set, from the TypeScript runtime (src/features/languages/domain), its words through NoemaI18n.
 * A lazy piece of the site: NoemaCore.languages.runtime() runs it the first time a language course opens
 * (src/composition/languages.ts; engine/app/languages.js). The connector builds the same object (src/composition/connector.ts),
 * Node and the skill's scripts use build/langcore-node.cjs.
 */
import { noemaLang, type NoemaLang } from './langcore-api.ts';
import { pageLangTexts } from './langcore-texts.ts';
import { setLangTexts } from '../features/languages/domain/lang-text.ts';
import { setProgressHook } from '../features/languages/domain/lang-learner.ts';
import { pageProgressHook } from './langcore-progress.ts';

setLangTexts(pageLangTexts());
setProgressHook(pageProgressHook()); // ADR 053: the learner's changes go to the learning log (NoemaCore.languages.progress)
(globalThis as { NoemaLang?: NoemaLang }).NoemaLang = noemaLang();
