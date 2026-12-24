# ADR 058 · The language courses' speech, reading help and in-lesson Claude as ports and services

* **Status:** accepted (2026-12-24); phase P1 of "finish the redesign", wave 3 (owner decision 2026-12-23: TD-12 + TD-13 and
  all the remaining old JavaScript move to `src`, browser libraries behind a port and an adapter, exposed through NoemaCore).
* **See:** docs/ARCHITECTURE.md §4 (ports) and §6.5, docs/LANGUAGES.md §3.9, §5.5, §6.8, §7.4, §8, §10.1,
  docs/LANGUAGE_RULES.md D3, D18, D23, D24; ADR 004 (Results), ADR 006 (the AI port).

## Context

The views of a language course (`engine/lang/*.js`, phase P2 moves them to Lit) talked to the device and to the AI
themselves: `98_speech.js` drove `speechSynthesis`, `MediaRecorder` and `SpeechRecognition` (with the browsers' traps worked
around inline), `85_prod.js`, `45_grammar.js` and `95_claude.js` called `NoemaLLM.json` and `NoemaCloud.kvRows` with their
prompts, checks and merges inline, and the reading help (transliteration, vowel marks) was spread over `00_base.js` and
`90_script.js`. P2's screens may reach the course only through ports.

## Decision

- **Speech port** (`src/ports/speech.ts`): capabilities, voices (by name and tag) and their change, ONE utterance attempt
  (`utter`: said · failed with the engine's code, `''` = never started), cancel, a recording in memory, one recognition
  (Results). Adapters: browser (`src/adapters/browser/speech.ts`, the traps: speak inside the click, keep the utterance
  referenced, resume a stuck queue, a gap after cancel, a start timeout and an end timeout) and memory; one contract.
  The service (`application/speech.ts`) owns the policy: which voice (the learner's choice, the course's tag, no Cantonese
  for Mandarin), the three attempts (the voice, the language only, the text without vowel marks), the exercises' caps.
- **In-lesson Claude ports** (`src/ports/lang-claude.ts`): `LangLlm` (one JSON answer with schema, validate and repairs from
  the learner's own key; it rejects with the client's coded error, ADR 004's exception for the phase bridge, because the
  older callers and `NoemaI18n.err` read it) and `LangInbox` (the connector's answer rows of the signed-in account, pull,
  push, remove). Browser adapters over `engine/llm.js` and `engine/cloud.js` until phase P4 moves them; memory adapters;
  one contract. The service (`application/claude.ts`) holds the prompts' use, the tokenizer's filter of an AI text, the
  tutor's conversation, the comparison notes' prompt (D18), a queue task with the key, a pasted answer and the inbox poll
  (one at a time; refused answers marked, merged answers pushed before their rows are deleted). The AI never writes an
  answer key (D3).
- **Reading help has no port**: nothing leaves the course and the learner. `application/translit.ts` is pure: the line
  under a word (D24: the stored romanization first, pinyin, rules), shown until the letters are known, the vowel marks
  (full · fading · none) and the switches, which return the settings' change for the caller to store.
- **The runtime is injected**: the services read the course runtime (`window.NoemaLang`, `core: () => …`, typed from
  `domain/lang-api.ts`) at each call, so the start bundle does not carry the domain and the page's one runtime (and its
  speech caps) is used, whichever build provides it. (2026-12-24, review P1-R1-08: the runtime itself still holds its clock, words and
  progress hook as module state, given in one place by `noemaLang({ clock, texts, hook })`; one runtime per realm — TECH_DEBT
  TD-12.)
- **Exposed** as `NoemaCore.languages.speech`, `.translit`, `.claude` (`src/composition/languages.ts`). The old views call
  them now (`98_speech.js`, `95_claude.js`, `85_prod.js`, `45_grammar.js`); P2's screens use them through their ports.

## Consequences

- The start bundle grows by 16 KB (the services must answer synchronously inside the learner's click).
- Phase P4 replaces the LangLlm / LangInbox browser adapters with ones over the AI port and the sync, without touching the
  services or the screens.
- Merged with phase P2 (2026-12-24): the old views named above are gone or shims; P2's screens reach the services through
  the legacy adapter (`src/adapters/lang-legacy/speech.ts` over `NoemaCore.languages.speech`, `lesson-ai.ts` over
  `NoemaCore.languages.claude` for the reader's AI text, the tutor and the comparison notes). P2's course jobs (records,
  content, packages, refills: `application/course-jobs.ts`, formerly `95_claude.js`) are `NoemaCore.languages.courseJobs`;
  they ask, check and poll through this `.claude` (one instance, so one inbox poll at a time) and keep only the storage and
  the merges. There is one Speech port and one browser adapter (this ADR's); P2's own SpeechDevice port is gone.
- Note (2026-12-24, P2 waves 1 and 2, the decision unchanged): of the old views named above, `95_claude.js` is deleted — its
  course jobs are `src/features/languages/application/course-jobs.ts`, its device side `src/adapters/browser/lang-courses.ts`,
  its screens `src/adapters/lang-legacy/claude.ts` and `src/ui/screens/languages/lang-claude.ts`; the Languages tab's glue
  (`engine/app/languages.js`) is `src/composition/shell/languages.ts`.
