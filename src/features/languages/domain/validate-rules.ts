/**
 * The tables of the language rules that every check shares — the validator of a course folder (validate.ts, behind
 * tools/validate_lang.py), the app's and the connector's checks of Claude's answers and packages (lang-claude.ts) and the
 * catalogue of phenomena (tools/lang_phenomena.py, through build/noema-tools.cjs). One table each, so the checks never drift.
 */

/** Exercise types a grammar realization may ask for (docs/LANGUAGES.md §6), + P9 — listening and speaking (§6.8). */
export const EXERCISE_TYPES: ReadonlySet<string> = new Set([
  ...['quiz', 'sentence_meaning'],
  ...['glyph_form', 'transliterate', 'vowelize', 'tone_mark', 'char_compose', 'trace', 'spell'],
  ...['learn_batch', 'recognize', 'picture_name', 'exhaustive_recall', 'field_map', 'gender_article', 'principal_parts', 'measure_word'],
  ...['root_family', 'compound_split', 'sense_split', 'collocation', 'confusables', 'intensity_scale'],
  ...['paradigm', 'inflect', 'analyze', 'morph_build', 'root_pattern', 'agree'],
  ...['build_sentence', 'word_order', 'transform', 'contrast', 'parse', 'gloss', 'proofread', 'combine'],
  ...['translate', 'rewrite', 'expand', 'guided_compose', 'graded_reader', 'number_words', 'clock', 'date', 'register', 'dialogue_turn'],
  ...['parallel_translate', 'parallel_align', 'which_language', 'cognate_bridge', 'compare_rule'],
  ...['register_pick', 'nuance_pick', 'connotation', 'idiom_meaning', 'example_cloze', 'sense_pick', 'etymology_link'],
  ...['listen_pick', 'listen_tone', 'dictation', 'listen_meaning', 'shadowing', 'speak'],
]);

/** The exercise types the runtime really makes: the core's own (lang-exercises.ts exercises()), the generators the sections
    register (GEN) and the vocabulary lane's (learn_batch, recognize). The others of EXERCISE_TYPES are drawn by screens of
    their own or by the AI (picture_name, exhaustive_recall, field_map, guided_compose, graded_reader). tools/lang_phenomena.py
    checks the catalogues of phenomena against this list; tools/lang_golden.mjs proves it equals the runtime's. */
export const IMPLEMENTED_TYPES: ReadonlySet<string> = new Set([
  ...[
    'inflect',
    'principal_parts',
    'gender_article',
    'measure_word',
    'sentence_meaning',
    'build_sentence',
    'word_order',
    'transform',
    'quiz',
  ],
  ...['learn_batch', 'recognize'],
  ...['glyph_form', 'transliterate', 'vowelize', 'tone_mark', 'char_compose', 'trace', 'spell'],
  ...['paradigm', 'analyze', 'morph_build', 'root_pattern', 'agree', 'contrast', 'parse', 'gloss', 'proofread', 'combine'],
  ...['root_family', 'compound_split', 'sense_split', 'collocation', 'confusables', 'intensity_scale'],
  ...['register_pick', 'nuance_pick', 'connotation', 'idiom_meaning', 'example_cloze', 'sense_pick', 'etymology_link'],
  ...['parallel_translate', 'parallel_align', 'which_language', 'cognate_bridge', 'compare_rule'],
  ...['translate', 'rewrite', 'expand', 'number_words', 'clock', 'date', 'register', 'dialogue_turn'],
  ...['listen_pick', 'listen_tone', 'dictation', 'listen_meaning', 'shadowing', 'speak'],
]);

/** The status of a grammar realization in one language. */
export const REALIZATION_STATUS: ReadonlySet<string> = new Set(['realized', 'periphrastic', 'absent']);

/** D20: the aspect of the language a grammar function teaches (its category). */
export const FUNCTION_CATEGORIES: ReadonlySet<string> = new Set([
  ...['overview', 'script', 'phonology', 'morphology', 'morphosyntax', 'syntax', 'semantics', 'pragmatics', 'lexicon'],
  ...['reading', 'writing', 'speaking', 'listening', 'production', 'culture'],
]);

/** Languages whose nouns state their gender (MASC, FEM or NEUT). */
export const GENDERED_NOUNS: ReadonlySet<string> = new Set(['de', 'ar', 'he', 'fr', 'es', 'it', 'pt', 'ru', 'el', 'hi']);

/** D19: supported natives = the UI locales' languages (R1, 2026-10-11) */
export const D19_NATIVES: readonly string[] = ['en', 'el', 'ru', 'fr', 'ar', 'de', 'hi', 'zh', 'ja', 'it', 'es', 'sq', 'pt', 'tr'];
/** D19: the type notes (and branch:Semitic) every grammar page has */
export const D19_GROUPS: readonly string[] = [
  'type:fusional',
  'type:agglutinating',
  'type:isolating',
  'type:polysynthetic',
  'branch:Semitic',
];
/** D19: the notes a grammar page of language L needs: every supported native but L, and the type notes. */
export const d19Required = (L: string): string[] => [...D19_NATIVES.filter(c => c !== L), ...D19_GROUPS];

/** D14: the areas of a catalogue of phenomena. */
export const PHEN_AREAS: ReadonlySet<string> = new Set([
  ...['script', 'orthography', 'phonology', 'morphology', 'syntax', 'lexicon', 'semantics', 'pragmatics', 'culture', 'numbers'],
]);
