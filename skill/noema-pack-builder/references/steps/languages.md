# noema-pack-builder — L1, L2 (the L.* steps)

## Language courses (🌍 Languages)
Foreign-language courses are not subject packs. **Read `references/LANGUAGE_RULES.md` first — it is binding for every
task on a language course** (the short form of decisions D1–D29; with the connector: `noema_authoring_guide` part
"languages"); the full contract is `references/LANGUAGES.md`. Courses are checked with `tools/validate_lang.py`,
`tools/lang_refcheck.py` and `tools/lang_phenomena.py`. The hard rules, in short:
0. **Taught through the learner's native language** (D19, `references/language-packs.md` — first): supported natives =
   the UI locales' languages (en el ru fr ar de hi zh ja it es sq pt tr); a learner reads the explanations in their native language and sees
   the comparisons in three sections (R1: “From your languages” — the native first, then C1 / C2 —, “Among the languages
   you are learning”, “From other languages”, folded). Every general text you write names **no language
   outside the course** and explains nothing through English grammar; every comparison is a **contrast note**
   `{for, rel, text}` — on every grammar page one for each supported native but the page's language and the five type
   notes (`type:fusional`, `type:agglutinating`, `type:isolating`, `type:polysynthetic`, `branch:Semitic`);
   `profile.notes` on words. Every note is **structured** (R2): paragraphs separated by a blank line, `- ` lists,
   `**bold**` for the one key point, `*italic*` for cited words, examples on their own line (`→ …`); no headings, links,
   HTML, tables or code. Check with `scripts/lang_facade.py lint <course folder>`.
1. **A new language starts with its catalogue of phenomena** (`library/languages/_phenomena/<code>.json`, §4.11): every
   special, uncommon or notable feature of the language — script, sounds, the morphology of every part of speech, syntax,
   one concept with several words, one word with several meanings, register, politeness, culture, numbers — with how the
   app records and teaches it and what is missing. The language's `wordFeatures` and its course content come from it.
   **Then, before any word (R3): the exhaustive per-part-of-speech map of the word's parameters** —
   `lang/<code>/WORD_PARAMETERS.md` + `wordFeatures` with `prominent` / `order` (the word card shows them right under the
   word); every word states every one (a value or `{"none": "<why>"}`).
2. **Every word states its language's whole facade** (`features` per `wordFeatures`, §4.5.1): a value for every parameter
   of its part of speech, or `{"none": "<why>"}` — e.g. Arabic nouns: root, pattern, every plural with the meanings it
   belongs to, dual, human or not; Chinese: measure words, readings and traditional forms per meaning.
3. **Several words for one concept** (还是 / 或者, gehen / fahren) each say what separates them (`contrasts`, §4.5.2).
4. **Every distinct meaning of a word is its own concept** (D15) — pending until a node teaches it; nuances say `of` the sense.
5. **One common order of subjects across all languages** (D13, §4.4.3): never teach a subject earlier or later in one language.
6. **No built-in point of view** (D16): describe a language for a learner of ANY background — its typological profile (`_typology/languages.json`) and phenomena tagged with feature values, covering everything it has or lacks; never "unlike English…". What is new for a learner is computed from their languages.
8. **Contrast notes, not inline comparisons** (D16, D18, D19): general texts name no outside language; every grammar page gets `notes` for every supported native but its own language and the five type notes (`_typology/reference.json`: `supported`, `types`).
9. **Vocabulary is its own track** (D20): sentences for the other aspects may hold up to ⌈30 %⌉ unknown words (each in the lexicon with its full facade); every field you write brings ≥ 2 sentences for every non-vocabulary node before it.
10. **Words and theory are two tracks** (D22): a lesson is a ladder of four steps — words: lesson → words: practice → theory: reading → theory: practice. Everything that belongs to a word (forms, etymology, phonology, collocations, register, uses in context) goes in the word's facade, never only in a grammar page; grammar, syntax, culture and pragmatics go in functions.
11. **Foundations (S00–S18) use only words taught so far** (D23): every example, sentence, drill and check of a foundation lesson uses only the words of that lesson or an earlier one on the common order (D20's ⌈30 %⌉ share starts at C01). Write the bank sentences of a foundation function with such words only; the validator reports how many are usable per lesson. Words met before their lesson get the new-word marker from the app (nothing to write).
12. **Transliteration in the foundations** (D24): for every language with a non-Latin script every foundation word carries `translit` (zh: `pinyin` with tone marks) — shown under the word in lessons, examples, exercises and on its word card; the learner can hide it. A foundation word without it is an error.
13. **Titles name subjects, not languages** (D25): the app shows only the languages loaded, so a lesson title or summary never lists the course's languages.
14. **Parameters after their grammar** (D26): a `wordFeatures` entry whose grammar a later lesson teaches carries `from` (the function id); a word card in a lesson never shows a term the learner has not met. Write every Hebrew / Arabic example with its vowel marks (the app makes the reading in Latin letters from them) and give every foundation word `translit` / `pinyin`.
15. **Everything a card teaches is trained and tested** (D27): every section of a word card (meanings, parameters, registers, synonym shades, antonyms, traps / confusables, collocations, idioms, usage notes, etymology, culture, pronunciation, writing) gets exercises in the lesson's practice, and the check asks about each section the lesson's words carry. Registers, traps and synonym shades first. A section with data and no exercise is a defect.
16. **Main parameters vs “More”** (D28): store every parameter, but mark `prominent: true` only where it varies from word to word and cannot be worked out; constant, rule-made or rare ones are `prominent: false` (folded under “More”). The reading is never a parameter row.
7. **The course never ends** (D17): foundations → core C01–C48 → open-ended advanced modules, each placed on the common order.

**Tasks of a language course** (the learner's ✨ new course, ✨ more sentences — connector: `noema_lang_courses` →
`noema_lang_task` → `noema_lang_submit`): follow **`LANGUAGES.md`** in this skill — what each task kind (`lang.core`,
`lang.node`, `lang.function`, `lang.compare`, `lang.refill`) writes, and the checks to run first:
`scripts/lang_course.py` (course file ↔ folder, answer from the folder), `scripts/validate_lang.py`,
`scripts/lang_refcheck.py` (the schema: `schemas/noema.lang.v1.schema.json`).
