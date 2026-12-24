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
  // moved from 10_shell.js, 14_screens.js, 50_session.js (00_base.js's doors into src/adapters/lang-legacy/shell.ts)
  VIEWS, go, render, restudy, applyExplanationLocale, buildCourse, explanationLocales, facadeProfMap, frameMenu, railModel,
  courseLang, planFor, scopeLangs, screenPart, runSession,
  // 13_aspects.js
  ASPECT_OF_CAT, ASPECT_ORDER, aspectOf, aspectRank, aspectText, aspectLabel, PHRASE_IDIOM, PROFILE_PARTS, PAGE_PARTS,
  ASPECT_PAGES, ASPECT_VIEWS, searchFold, aspectEntry, KNOWN_TAGS, FACETS, facetLabel, aspectPage,
  // 99z_frame.js (until its port): the frame's tidying of a view, its watch over the course
  frameTidy, frameWatch,
  // 20_cards.js (until its port): the questions on the home
  studyAsk, nativeAsk,
  // 36_lanes.js (until its port)
  lanesModel, laneInfo, laneOpen,
  // 80_poly.js (until its port)
  polyHome, polyConceptStrip,
  // 90_script.js (until its port)
  scriptHomeButtons,
  // 70_grammar2.js (until its port)
  grammarLaneHome,
  // 45_grammar.js (until its port)
  wordsIn,
  // 70_grammar2.js (until its port)
  toast,
  // 80_poly.js (until its port)
  todayLangs,
  // 85_prod.js (until its port)
  runProd,
  // 75_vocab2.js (kept for the runs)
  DEEP_LABEL,
  // 80_poly.js (until its port)
  polyWordExtras,
  // 90_script.js (until its port)
  needTranslit, scriptInput,
  // 45_grammar.js (until its port): the exercises of the older runtime, the status of a grammar point
  exItem, STATUS_LABEL,
  // 90_script.js (until its port): a word's vowel marks as far as the learner reads them
  shownMarks,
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
  scriptSessionSteps,
  // 20_cards.js (until its port)
  paramsBlock,
  // 90_script.js (until its port)
  produceTyping,
});
