# noema-lite

A subject-agnostic study app: **structured theory**, a **Socratic AI tutor** (Gemini), **12 types of interactive exercises**,
debug/diagnosis drills, spaced-repetition flashcards, lightning rounds and boss battles — for *any* subject.
The engine knows nothing about the content; each subject is a **pack** generated from your sources.

## Open it
* **On your computer:** you need Node.js 22 and Python 3.10 or newer. Once, in this folder: `npm ci`. Then `npm run dev` and open
  <http://localhost:8080>. It builds everything, serves the app and reloads the page when you change a file. Stop it with Ctrl+C.
* **Anywhere:** the website built from this repo (see `cloud/README.md`), with a cloud account that syncs your progress.
  You can install it as an app (the browser's "Install" or "Add to Home Screen"); after the first visit it also opens offline,
  and it tells you when a new version is ready.
* **One file, offline:** `npm ci` once, then `python3 tools/build.py bundle` → `dist/noema-lite.html`. Everything is inside it
  (all subjects too), so you can copy it anywhere, for example to a phone, and open it with a double-click.

## Repository map
```
index.html                 entry point (loads config → the bundles in build/ → registry → loader → one subject pack → engine)
package.json               the TypeScript toolchain: npm run dev | build | typecheck | lint | format | test:unit | check
src/                       the TypeScript source (layers checked by eslint.config.js) → build/*.js by tools/esbuild.mjs (GENERATED)
manifest.webmanifest, icons/   the installable app (the service worker is src/composition/sw.ts → the site's /sw.js)
config.js                  public settings (Supabase URL + publishable key go here); config.local.js = private, git-ignored
engine/
  loader.js                profiles, subject picker, pack loading, namespaced storage, backups, restore points
  cloud.js                 Supabase adapter (auth, sync, snapshots, private storage) — dependency-free
  src/*.js, src/*.css      the study engine source  →  engine.js / engine.css (GENERATED, like engine/i18n/ and langui.*)
  tokens.css               the design tokens: the base set and every character's (GENERATED from ../src/ui/tokens by npm run build)
  vendor/                  marked, DOMPurify, KaTeX
library/
  groups.json              groups of the subject picker
  subjects/<id>/           shared subjects (subject.json, sources.json, sources/*.pdf, chapters/, patches/, media/, coverage/)
  registry.js              GENERATED catalogue (and every pack.js / pack.json next to the chapters)
accounts/<profile>/
  account.json             local profile seed (name, emoji, "about me" for the tutor)
  backups/                 suggested target for the app's automatic folder backups
  packs/<id>/              PRIVATE subjects of this profile (never published to the website)
tools/                     build, validate + noema_core (the content checks through build/noema-tools.cjs), pipeline (+ pipelines/), new_subject, source_text, db_sync, db_restore, svgkit (diagrams), CONTENT_SPEC.md, schemas/
docs/                      LANGUAGES.md (foreign languages, polyglot — design + plan), VISUAL.md (picture exercises — canonical schema), INTERACTIVE.md (interactive activities: mini-apps and declarative simulations in the theory and graded sim exercises; INTERACTIVE_AUTHORING.md is the playbook, INTERACTIVE_LIBRARY.md the engine library (general engines for every field, library/<name>.md one chapter each, requests for new engines on #/engines), INTERACTIVE_SIMEXPR.md the expression language, INTERACTIVE_CIRCUIT.md circuits and fault benches, INTERACTIVE_PYTHON.md Python activities and their deployment, adr/001 the decisions), CLAUDE_CONNECTOR.md, TUTORING.md, CONVERSATIONS.md, VAULT.md (the shared file vault), SEARCH.md (search, stable addresses, collections), REPORTS.md (problem reports: the button, the locator, the admins' page), BRIDGE.md (文A language help: a pack's words in the learner's own language), FROM_SOURCES.md (from a pile of material to a Roadmap or one subject), LESSON_UPDATES.md (a chat with the tutor used to improve a lesson), PIPELINES.md (every content flow, step by step, and the quality rules), ANSWER_LEAKS.md (no question gives its answer away: the leak checks, the no-knowledge bots, the LLM review), TUTOR_MODE.md (tutor mode: the questionnaire, the exercise gate, the session memory, charging, the tuning rounds), RAG.md (the index of study sources: big books indexed once on the server, hybrid search, reading jobs and the coverage ledger, the 20-page gate, the shared library, adr/007–009), TECH_DEBT.md
cloud/                     supabase.sql (schema + row-level security), the setup guide
src/connector/             the Claude connector (MCP server, TypeScript: one module per tool; bundled by tools/connector_bundle.mjs — docs/CLAUDE_CONNECTOR.md)
skill/noema-pack-builder/  the Claude skill users add to their own Claude (zip built into the website)
data/noema-lite.db     SQLite backup database (GENERATED, git-ignored; upload it to the cloud from the app)
tests/                     end-to-end tests (Playwright) incl. a Supabase emulator
```

## Everyday commands
Generated files (marked GENERATED above, and `build/`) are never committed: the commands below make them. Run `npm ci` once first.
```bash
npm run dev                             # build, serve on http://localhost:8080 and rebuild + reload on every change
npm run check                           # typecheck + lint + format check + unit tests of src/
npm run build                           # only the TypeScript bundles (build/), each within its size budget
python3 tools/build.py                  # the bundles, then validate + rebuild engine, packs, registry
python3 tools/build.py site bundle      # + website folder (dist/site) + single-file app (dist/noema-lite.html)
python3 tools/fetch_pyodide.py --site dist/site   # after `site`: the pinned Python runtime for py-module@1 activities (Netlify does this; a failed fetch never breaks the deploy) — docs/INTERACTIVE_PYTHON.md
python3 tools/db_sync.py                # refresh the SQLite backup database (versioned copy of every file + all content + profile backups)
python3 tools/db_restore.py list        # what the database holds; restore files/subjects/packs/backups into a NEW folder
```

## How you study
* **🧭 Curricula** — the way to study. Type a goal; four AI agents map every prerequisite, the whole goal and its applications as a graph of steps; each step becomes a full subject, prepared on demand from official sources and kept for good. Steps open when their prerequisites are mastered; you review (and may change) each step before it is generated, and can edit, add or remove steps. Or import your own map (with your files per step). **💬 With the Claude app** your own Claude builds, plans and prepares it with your Claude plan instead of API credit — usually the cheapest way for a curriculum. See docs/CURRICULUM.md.
* **🧑‍🏫 Tutor mode — learn in your own chat app** — add the noema-lite connector to Claude (or another LLM app that speaks MCP), give it your sources and say *teach me*: it asks how you want to be taught (language, goal, level, Socratic or direct, depth-first or breadth-first, exercises, links), then teaches you from your sources and ends every reply with at least three hard critical-thinking exercises, graded against hidden solutions and remembered across long sessions and days. Skill `noema-tutor`. See docs/TUTOR_MODE.md.
* **📚 From your sources** — give all your material at once (files, a folder, a .zip): the app proposes one subject or a Roadmap with its reasons, you confirm or flip it, and it is built through the usual route. See docs/FROM_SOURCES.md.
* **📚 Indexed sources (RAG)** — a large source (more than 20 pages in all) is indexed once on the server when Claude uses it through the connector: extracted in Claude's sandbox, the learner told first what may be lost (scanned pages, tables, figures), chunked, embedded with Gemini and kept for good — shared with every account unless kept private (Discover › Indexed sources, `#/indexed-sources`; `/policy`, `/terms`). Claude then reads it completely or searches it (whole book, a range, or only what enriches existing lessons) and keeps a ledger the server checks: `noema_finish_upload` refuses a pack whose new sources pass 20 pages without it. Needs `cloud/supabase.sql` §20 and the Netlify variable `NOEMA_GEMINI_API_KEY`. See docs/RAG.md.
* **Problem reports** — a button at the foot of the side rail (Me › Report a problem on phones) sends a screenshot and a locator that pins the exact exercise, card, block, field or interface word; admins review them at `#/admin/reports` and hand them to Claude (a ready brief, or the connector's `noema_report` tools). Needs `cloud/supabase.sql` §15. See docs/REPORTS.md.
* **🗄️ Vault** (Discover › Vault) — students share notes, past exams, solutions, slides and recordings, filed by university › department › course › year › type, with filters across all of them; anonymous by default, safe formats only, ≤ 20 MB a file and 50 MB a person, reports hide a file. Needs `cloud/supabase.sql` §13. See docs/VAULT.md.
* **👥 People** (the top bar's 💬, Discover › People) — find classmates by name in any script (Νίκος, nikos), ask them to be study buddies, talk one to one or in **study groups** (their own chat, vault folder and Roadmaps, an invitation link), send files, subjects, Roadmaps and vault files; who may message you is your setting (buddies by default), blocking and reports. Needs `cloud/supabase.sql` §12. See docs/SOCIAL.md.
* **🌐 Every subject in English, Greek, Russian, German and French** — every new pack comes with full translations into each of English, Greek, Russian, German and French that is not its own language, and 文A language help for every pair of the language read → English, Greek, Russian, Arabic, German and French (everyday words too). The app shows the translation of your interface language, downloading only that one (each translation is its own file); progress is shared between the languages. Made in the flow's `translate` and `bridges` steps (docs/PIPELINES.md §4b), by Claude (skill or connector: `noema_save_translation`) or by the Gemini generator. See docs/i18n.md §10.
* **💬→📖 Improve a lesson from a chat** — *Use this chat in a lesson* (the tutor's ⋮, or under a conversation in Me › Conversations) sends the chat to Claude, which proposes an additive update of one of your own lessons: clearer explanations, examples, the mistakes you made, new exercises, in every language of the pack. You review the changes (before and after, choices with a recommended option) under the 🔔 and approve them; the app runs every pack check again first, and Undo puts the lesson back. See docs/LESSON_UPDATES.md.
* **文A Language help** — for students who study a subject in a language that is not their own (a Russian student of medicine in Greece): a small sidecar per pack and native language gives the pack's words in the meaning they have in it — a tap on a word, small glosses under the first use of the harder words (A2 / B1 / B2, fading as they are learnt), and "Before you read" with each section's key words and a preview in the learner's language. The pack never changes; any pack language into any other (every direction among English, Greek, Russian and Arabic is tested). Made by Claude with the skill or the connector (prompt *Language help*, `noema_save_bridge`) or by hand with `tools/bridge.py` (`todo`, `check`, `senses`/`anchor` for words with two meanings, `terms` for each section's key words, `build`). The Databricks pack has it in Greek, Russian and Arabic (draft translations, all 13 chapters). See docs/BRIDGE.md.
* **📦 Subjects** — courses made from sources (below). A subject you already have can teach a step of a curriculum (📦 *Use a subject I have*: only that step is re-planned to follow it). Subjects on no step wait on the **📚 Shelf** — still studyable, folded away in the subject picker. See docs/CURRICULUM.md §9.
* **🌍 Languages** — foreign-language courses, several languages learned in parallel (foundations first, then the core C01–C48 and the thematic fields, then open-ended advanced modules); one course per folder in `library/languages/`. In the app they are on the **文A Languages** tab (Me › What I learn: Languages or Both; + New language writes your own course through Claude) and a course opens inside the frame at `#/lang/<course>`; with `shell: false`, 🌍 Languages in the subject picker. See docs/LANGUAGES.md (§8). **Everyone who works on them — people, Claude sessions, subagents, the skill, the connector — follows [docs/LANGUAGE_RULES.md](docs/LANGUAGE_RULES.md)** (the binding short form of decisions D1–D28; `tests/lang_rules.py` keeps it in step). **A whole new language in one prompt:** say *"add Persian to my course"* to Claude with the noema-lite connector (or the skill `noema-language-builder`) — it runs docs/NEW_LANGUAGE_PLAYBOOK.md, packs the language (`tools/lang_course.py package`) and uploads it; the app adds it to the course (docs/LANGUAGES.md §10.2).
  **You choose the languages (D21):** “Which languages do you want to study?” — one, several or all of the languages the app offers, asked first on the Languages tab and in a course, changeable any time (⚙️ Settings, the tab); every course then teaches only the chosen languages (sessions, lessons, lanes, compare and polyglot exercises among them only; one language is a plain one-language course), and the progress of a language you leave out is kept for when you choose it again (docs/LANGUAGES.md §8).
  **First rule — taught through your native language (D19, [docs/language-packs.md](docs/language-packs.md)):** the language part teaches each language *adapted to the learner's native language*. If your native language is one the app's interface speaks (English, Greek, Russian, French, Arabic, German, Hindi, Chinese, Japanese, Italian, Spanish, Albanian, Portuguese, Turkish), every explanation is shown **in** it and the comparisons with it come **first** — a Greek speaker learning German reads in Greek why *mit meinem Bruder* is dative where Greek says *με τον αδερφό μου*, and never sees English as a reference point. Any other learner reads the interface language, with comparisons only to the *type* of their language ("if your language adds one suffix per meaning …"). How it is built: a neutral core (forms, structure), one neutral English master text, **contrast notes** for every supported native language and every language type on every grammar page (and on words and phenomena where they help), and **locale facades** (`facades/<locale>/`) with the texts translated; `tools/lang_facade.py` (extract · parity · lint · task) and `tools/validate_lang.py` check it, and every skill, brief and prompt that writes course content states it first.
  **With it (R1–R3, 2026-10-11):** the comparisons come in three sections — *From your languages* (your native language first, then the languages you speak at C1 / C2), *Among the languages you are learning*, and *From other languages* (folded) — each note under its language's name with a chip (same · similar · different · new · trap); notes are **structured** (paragraphs, bullet lists, one bold key point, examples on their own line — a small Markdown subset rendered safely); and the **word card shows the word's distinctive parameters right under the word** (German: der / die / das + plural, Präteritum, Partizip II, haben / sein; Arabic: every plural with its meanings; Chinese: measure words, traditional forms), which is why every new language first maps those parameters per part of speech (`lang/<code>/WORD_PARAMETERS.md` + `wordFeatures`), before any word — `tools/validate_lang.py` checks the map and every word.
  **Hard rule — the parallel order (D13, docs/LANGUAGES.md §4.4.3):** all the language paths of the app (every language of every course, and the path of each language type) keep one common order of the subjects. A path may add steps of its own or skip some, but no subject x comes after a common subject y in any path if x comes before y in another. Adding a language or moving a subject means placing it on that common order for *all* languages — a move is analysed across every path and made in all of them at once. `tools/validate_lang.py` (and so the build and the tests) fails on any violation, across all the courses.
  **Hard rules — phenomena, facades, meanings (D14, D15):** a new language starts with its catalogue of phenomena (`library/languages/_phenomena/<code>.json`: everything special or uncommon about it, how the app covers it, what is missing; `tools/lang_phenomena.py` reports the coverage). Every word states its language's whole facade (`features` as declared in `language.json` `wordFeatures` — e.g. Arabic plurals per meaning, Chinese measure words), several words for one concept say what separates them (`contrasts`), and every distinct meaning of a word is its own concept (pending until taught), shown together wherever the word appears.
  **Hard rules — the learner's languages and the vocabulary track (D18, D20):** the learner sets the languages they know (with levels) and the app hides in one line what is familiar from their native language (inferring languages without a profile from their type or family); the notes they see are those for their native language (D19) — the older reference set (Persian, Marathi, Turkish, Korean, Finnish, Hungarian, Swahili, Luganda, Vietnamese, Inuktitut) is kept as source material — and Claude / Gemini can add a note for an unsupported native language on request. After the foundations vocabulary is its own track (exhaustive fields in any order); every other aspect trains with sentences of any vocabulary — at most ⌈30 %⌉ unknown words, marked 🆕 with the word card and listed at the end of the lesson — and every field brings sentences for every non-vocabulary node before it.
  **Hard rule — no built-in point of view (D16):** what is "special" depends on the learner's own languages (suffixes are nothing new to a Turkish speaker, tones nothing new to a Vietnamese one). Every language is described neutrally as values of one shared typological vocabulary (`library/languages/_typology/`: 130 features, 74 world languages of 20 families); its catalogue covers every feature it has or lacks, and the app computes what is new or familiar for each learner from the languages they know.

Every chapter shows the sources it comes from; the original files (PDFs, slides, documents, e-books, spreadsheets, videos…) open inside the app at the cited page — see docs/SOURCES.md. Any subject can be renamed, described, hidden or deleted (✏️ on its chip).

## Adding a subject (through Claude)
In the app: **✨ Create with Claude** — any user can do it, three ways (docs/CLAUDE_CONNECTOR.md): **A.** here in the app with their own Claude API key (the app uploads the skill, runs Claude and imports the result), **B.** in the Claude app/website with their Claude plan + the noema-lite connector, or **C.** a whole curriculum with their Claude plan (the connector hands Claude the curriculum's tasks; recommended for curricula). Finished subjects can be shared: 🔗 on a subject → public (🌍 Explore) or to one person (🔔), see docs/SHARING.md. Or, for the shared library:
1. Give Claude the sources (PDFs, links, notes) + subject name, group, goal (exam / understanding / project) and language.
2. Claude finds its flow and follows it step by step (`tools/pipeline.py`, docs/PIPELINES.md: every way content is made, each step checked): scaffolds it (`tools/new_subject.py`), reads every page, writes each chapter's exhaustive knowledge map first, then the chapters per `tools/CONTENT_SPEC.md` (every type and paradigm that fits the chapter, difficulty ≈ 20/25/55, recall ≤ 25 %, several exercises per learnable), pictures only where they teach per `docs/VISUAL.md`, interactive activities only where trying teaches per `docs/INTERACTIVE.md`, solves every exercise blind, reviews, validates (the content checks of `src/features/content`, the same code in the app, the connector and the Python tools), builds and tests.
3. The new subject appears as a chip in the picker. New sources for an existing subject are merged **additively** (patches) — your progress is never lost.

## Profiles, privacy & data
* Each **profile** (local) or **cloud account** has its own subjects, progress, flashcard schedules, tutor conversations, settings and backups.
  Local storage keys are namespaced `noema1:<profile>:a:*` (account) and `noema1:<profile>:s:<subject>:*` (per subject).
* Cloud data is protected by Postgres **row-level security**: a user can only ever read/write their own rows and files.
* A local PIN is a privacy curtain on a shared computer, not encryption.

## Backups — four layers
| Layer | What | Where |
|---|---|---|
| Restore points | automatic before every restore/reset (last 12) | browser (IndexedDB) |
| Backup files | “Download backup” or automatic every 5 min to a folder (Chrome/Edge) | `accounts/<profile>/backups/` |
| Git | full history of engine + all subject sources | GitHub (private repo) |
| Database | `data/noema-lite.db`: every file version + content + profile backups | this Mac + uploaded to the cloud |
| Cloud | live sync + daily snapshots (30 kept) + private files | Supabase |

## Naming
Everything is **noema-lite**: repository, folder, website, docs, browser storage (`noema1:…` keys, IndexedDB `noema-lite`),
the `Noema` JavaScript namespace, Supabase tables `noema_*` and bucket `noema-private`, pack format `noema-pack`,
backup format `noema-lite-backup`, conversation schema `noema.conversation/v1`.
Data written by the app before it was renamed is copied over automatically on first start (see `LEGACY` in the UI root (src/composition/ui-root.ts) and the areas (engine/app/*.js)).

## Γρήγορος οδηγός (Ελληνικά)
* Άνοιγμα: μία φορά `npm ci`, μετά `npm run dev` και άνοιξε το <http://localhost:8080> (ή ένα αρχείο για offline: `python3 tools/build.py bundle` → `dist/noema-lite.html`, διπλό κλικ). Διαλέγεις προφίλ και μάθημα από τα chips.
* Νέο μάθημα: **✨ Create with Claude** — (A) μέσα στην εφαρμογή με δικό σου Claude API key, ή (B) στην εφαρμογή/ιστοσελίδα του Claude με τον connector `https://noema-lite.netlify.app/mcp` (ίδια διεύθυνση για όλους, σε Windows, Mac, Linux, κινητά).
* Curricula: 🧭 → γράφεις τον στόχο → χάρτης βημάτων (προαπαιτούμενα → στόχος → εφαρμογές)· κάθε βήμα γίνεται μάθημα όταν φτάσεις εκεί.
* Κοινή χρήση: 🔗 πάνω σε δικό σου μάθημα → δημόσιο (🌍 Explore) ή σε ένα άτομο (🔔 ειδοποίηση, Accept / Reject).
* Αντίγραφα ασφαλείας: μενού λογαριασμού (το emoji πάνω δεξιά) → 💾 Backup & restore.
* Cloud & πρόσβαση από παντού: δες `cloud/README.md`.
