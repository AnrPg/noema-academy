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
  // 50_session.js: the run on screen (lang-run.ts)
  showRun, addProfiles,
  // 45_grammar.js: the widgets the other files register for their item types (until their ports)
  WIDGETS, exItem,
  // 20_cards.js (until its port)
  conceptTile,
  // 46_notes.js (until its port)
  mdView, notesSections, contrastView, contrastL, scriptRuns,
  // 75_vocab2.js (until its port)
  sessionDeep, deepenCount, DEEP_LABEL,
  // 80_poly.js (until its port)
  todayLangs, polyFnStrip,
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
  // 98_speech.js (until its port)
  spPrefs, spToday, hasVoice, say,
});
