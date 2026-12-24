/**
 * The NoemaLang API (engine/langcore.js's root.NoemaLang), section by section: every name the old file exposes, from the module
 * that holds it now. The composition roots (src/composition/langcore.ts for the page and the skill, langcore-node.ts for Node)
 * turn it into the same NoemaLang object; tools/lang_golden.mjs compares it with the golden fixtures of the old file
 * (tests/fixtures/lang-golden, recorded when every call on every course agreed; engine/langcore.js is deleted).
 *
 * The sections, and the module of each (one module per section; a section's porter adds its names here):
 *   core (langcore.js lines 1–1420)  lang-text, lang-basics, lang-types, lang-course, lang-native, lang-facade, lang-learner,
 *                                     lang-sentences, lang-card, lang-labels, lang-exercises, lang-session
 *   P4 scripts and input (~1421–1909)   lang-script        P5 grammar lane (~1910–2422) lang-grammar · P5v depth (~2423–2835) lang-deep
 *   P6 polyglot (~2836–3315)            lang-poly          P7 production and reading (~3317–3811)      lang-prod
 *   P8 through Claude (~3813–4731)      lang-claude        P9 listening and speaking (~4732–5073)      lang-speech
 * Extension points of the core: GEN / registerGenerators (lang-exercises: exercise types) and registerSessionStep
 * (lang-session: steps of the daily plan).
 */
export const version = 1;

export { setExplainLocale } from './lang-text.ts';
export {
  canon,
  capFirst,
  cellHas,
  cellParts,
  hasMarks,
  isHan,
  joinTokens,
  nfc,
  pinyinMarksToNumbers,
  pinyinNumbersToMarks,
  pinyinSplit,
  pinyinSyllableErrors,
  pinyinTone,
  shuffled,
  stripMarks,
} from './lang-basics.ts';
export { addProfiles, applies, course, lessonFunctions, pathGroups, readCourse, studyLangs, TYPES, UNKNOWN_SHARE } from './lang-course.ts';
export {
  contrastFor,
  contrastNotes,
  explanationLocale,
  facadeUsable,
  familiarFrom,
  forLearner,
  learnerProfiles,
  nativeKnows,
  nativeOf,
  nativeRule,
  noteMarkdown,
  notesFor,
  prototype,
  ruleLangs,
  speaksOf,
  SUPPORTED_NATIVES,
} from './lang-native.ts';
export { applyFacade, facadeAddress, facadeProfiles, facadeTexts, masterStamps } from './lang-facade.ts';
export {
  conceptState,
  fnTaught,
  fromKV,
  functionState,
  introduce,
  ITEM_STATES,
  itemState,
  known,
  LESSON_STEPS,
  lessonSteps,
  newLearner,
  nodeState,
  nodeStates,
  PASS,
  practiceFunction,
  recordCheck,
  recordStep,
  review,
  sm2,
  toKV,
} from './lang-learner.ts';
export { analyze, feasibility, lookup, selectSentences, tokenize } from './lang-sentences.ts';
export { principalParts, wordCard, wordParams } from './lang-card.ts';
export { cellLabel, TAG_LABEL, variantLabel } from './lang-labels.ts';
export { checkBuilt, exercises, GEN, lessonCheck, wordItems } from './lang-exercises.ts';
export { nextLessons, planSession } from './lang-session.ts';
export { dayNumber } from './lang-day.ts';

// P5 — grammar lane (lang-grammar.ts; the auto types in lang-grammar-auto.ts)
export {
  autoGenerators,
  checkProofread,
  checkSlots,
  checkTable,
  grammarLane,
  P5_TYPES,
  POS_LABEL,
  practiceBlock,
  sentenceUnits,
  sessionGrammar,
} from './lang-grammar.ts';
// P5v — vocabulary depth (lang-deep.ts)
export {
  compoundSplit,
  confusablesOf,
  DEEP_TYPES,
  deepenPlan,
  deepItems,
  deepRecord,
  deepSentence,
  deepTrack,
  deepTypes,
  maskWords,
} from './lang-deep.ts';
// P4 — scripts and input (lang-script.ts)
export {
  checkTyped,
  fadeMarks,
  GEN_SCRIPT,
  glyphForm,
  glyphPositions,
  glyphTrackState,
  idsParts,
  introduceGlyph,
  knownSplit,
  letterClusters,
  letterDiff,
  markLevel,
  needsTranslit,
  ownSegmentation,
  parallelLanes,
  parsePinyin,
  pinyinCandidates,
  resample,
  reviewGlyph,
  scriptItems,
  scriptModule,
  scriptSession,
  scriptState,
  scriptTypes,
  strokeMatch,
  textMarkLevel,
  toneSandhi,
} from './lang-script.ts';
// P9 — listening and speaking (lang-speech.ts)
export {
  checkDictation,
  checkSpoken,
  getSpeechCaps,
  homophones,
  pickVoice,
  romanize,
  setSpeechCaps,
  soundKey,
  SPEECH_RATE,
  SPEECH_TAGS,
  SPEECH_TYPES,
  speechItems,
  speechPlain,
  speechPlan,
  speechRecord,
  speechTag,
  speechText,
  spokenFold,
  spokenTones,
  voicesFor,
} from './lang-speech.ts';
// P6 — polyglot layer (lang-poly.ts; registers its generators and the session step polyPlan)
export {
  bridges,
  bridgesOf,
  compareFn,
  equivalents,
  glossKey,
  hash36,
  knownLinks,
  meaningKeyOf,
  mentionsIn,
  parallelGroups,
  parallelOf,
  POLY_TYPES,
  polyItems,
  romanOf,
  rootsCorrespond,
  seeded,
} from './lang-poly.ts';
// P7 — production and reading (lang-prod.ts; registers its generators)
export {
  aiTask,
  checkText,
  clockItems,
  clockOf,
  composeCheck,
  composeTask,
  countingItems,
  dateItems,
  dateOf,
  dialogueItems,
  digitsIn,
  frameFamily,
  heAnd,
  MONTHS,
  numberItems,
  numberWord,
  numberWords,
  readerProblems,
  readerQuestions,
  readerTask,
  readerTexts,
  registerItems,
  rewriteItems,
  sameWords,
  translateItems,
  TUTOR_INTENTS,
  TUTOR_RULE,
  tutorContext,
  tutorTask,
  turnsOf,
  typedAnswer,
  WEEKDAYS,
} from './lang-prod.ts';
// P8 — through Claude: account courses, tasks, checks, merges (lang-claude.ts, built on the validator's validate*.ts)
export {
  applyAnswer as applyLangAnswer,
  checkAnswer as checkLangAnswer,
  checkPackage as checkLangPackage,
  applyPackage as langApplyPackage,
  applyPatch as langApplyPatch,
  claimKey as langClaimKey,
  coursePaths as langCoursePaths,
  emptyPatch as langEmptyPatch,
  inboxKey as langInboxKey,
  LANGJOBS,
  libraryRecord as langLibraryRecord,
  merged as langMerged,
  message as langMessage,
  needs as langNeeds,
  newCourse as langNewCourse,
  newCourseId as langNewCourseId,
  next as langNext,
  openTasks as langOpenTasks,
  packageGuide as langPackageGuide,
  packagePlan as langPackagePlan,
  packKey as langPackKey,
  packPath as langPackPath,
  queueNight as langQueueNight,
  queueTask as langQueue,
  refillRequest as langRefillRequest,
  settle as langSettle,
  byId as langTaskById,
  taskSpec as langTaskSpec,
  taskText as langTaskText,
  wordLines as langWordLines,
  work as langWork,
} from './lang-claude.ts';
export { orderConflicts as langOrderConflicts } from './validate-order.ts';
