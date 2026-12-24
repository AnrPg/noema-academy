/* ---------- the bridge to the ported views (P2 of the redesign, docs/TECH_DEBT.md TD-12): the state of the open course and the
   base helpers, for the legacy adapter (src/adapters/lang-legacy/runtime.ts LegacyLangRuntime) and nothing else. It goes with the
   last old file of engine/lang. A name of another file joins only while its own port is pending (marked). ---------- */
window.NoemaLangUI.rt = Object.freeze({
  // 00_base.js
  N, UI, FR, toHash, innerHash, h, LT, arrowBack, LE, LLIST, LTE, explName, LNUM, shuffle, uniq, LANG_INFO, LANG_DN,
  langDisplay, uiLangName, capFirst, info, LX, SUB_EMOJI, conceptEmoji, conceptPic, romanTok, wantRoman, hasTranslit,
  setTranslit, word, wordView, accSettings, putAccSettings, nativeL, knowsL, profileOf, langName, sentenceView, wordPopup,
  formsMemo, formsOf, NO_VOWEL, sameWord, wordOf, runTokens, metNew, noteNew, newWordsList, gloss, STATE_SIGN, STATE_LABEL,
  P, loadLearner, save, foldRemote, today, courseTitle, activeLangs, storedCourseSettings, studyAnswer, studyChoice,
  offeredLangs, putStudy, toggleStudy,
  // 10_shell.js
  start, facadeStatuses, previewHost, facadeOpts, explanationLocales, buildCourse, restudy, facadeProfMap, facadeLoading,
  applyExplanationLocale, shown, go, LANG_ARG1, route, inScope, syncStrip, topbar, VIEWS, VIEW_NAMES, VIEW_LABEL, viewLabel,
  render, frameMenu, frameSummary, flagRail, railModel, nodeList,
  // 13_aspects.js
  ASPECT_OF_CAT, ASPECT_ORDER, aspectOf, aspectRank, aspectText, aspectLabel, PHRASE_IDIOM, PROFILE_PARTS, PAGE_PARTS,
  ASPECT_PAGES, ASPECT_VIEWS, searchFold, aspectEntry, KNOWN_TAGS, FACETS, facetLabel, aspectPage,
  // 14_screens.js
  scopeLangs, langAspects, langTools, KNOWN_STATES, courseLang, planFor, COURSE_PORT, screenHash, screenFailed, screenHost,
  screenEl, screenPart,
  // 30_vocab.js (kept for 99z_frame.js)
  studySheet,
  // 50_session.js
  runSession, addProfiles,
  // 45_grammar.js (until its port)
  wordsIn,
  // 70_grammar2.js (until its port)
  toast,
  // 80_poly.js (until its port)
  todayLangs,
  // 85_prod.js (until its port)
  runProd,
  // 75_vocab2.js (kept for 50_session.js)
  DEEP_LABEL,
  // 80_poly.js (until its port)
  polyWordExtras,
  // 90_script.js (until its port)
  needTranslit, marksSettings, scriptInput,
  // 45_grammar.js (until its port): the exercises of the older runtime, the status of a grammar point
  exItem, STATUS_LABEL,
  // 90_script.js (until its port): a word's vowel marks as far as the learner reads them
  shownMarks,
  // 50_session.js: the run on screen (lang-run.ts)
  showRun,
  // 45_grammar.js: the widgets the other files register for their item types (until their ports)
  WIDGETS,
  // 20_cards.js (until its port)
  conceptTile,
  // 46_notes.js (until its port)
  mdView, notesSections, contrastView, contrastL, scriptRuns,
  // 75_vocab2.js (until its port)
  sessionDeep, deepenCount,
  // 80_poly.js (until its port)
  polyFnStrip,
  // 85_prod.js (until its port)
  tutorRow,
  // 90_script.js (until its port)
  scriptSessionSteps, scriptStep,
  // 98_speech.js (until its port)
  sessionSpeechItems,
  // 20_cards.js (until its port)
  paramsBlock,
  // 90_script.js (until its port)
  produceTyping,
});
