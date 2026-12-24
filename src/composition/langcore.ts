/**
 * build/langcore.js — the language runtime for a page or a script (an IIFE): sets globalThis.NoemaLang, the object
 * engine/langcore.js sets, from the TypeScript runtime (src/features/languages/domain), its words through NoemaI18n.
 * Callers (the app, the connector, the skill's scripts) move to it when engine/langcore.js is deleted (phase P1, last step).
 */
import { noemaLang, type NoemaLang } from './langcore-api.ts';
import { pageLangTexts } from './langcore-texts.ts';
import { setLangTexts } from '../features/languages/domain/lang-text.ts';
import { setProgressHook } from '../features/languages/domain/lang-learner.ts';
import { pageProgressHook } from './langcore-progress.ts';

setLangTexts(pageLangTexts());
setProgressHook(pageProgressHook()); // ADR 053: the learner's changes go to the learning log (NoemaCore.languages.progress)
(globalThis as { NoemaLang?: NoemaLang }).NoemaLang = noemaLang();
