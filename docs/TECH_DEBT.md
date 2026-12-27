# Tech-debt & ideas ledger

Things we decided **not** to build yet, so they are not forgotten. Each entry: what, why it matters,
what to think about first, and status. Newest at the top.

| # | Item | Status | Added |
|---|---|---|---|
| TD-1 | Video exercises | 💭 to think about | 2026-10-06 |
| TD-2 | Sound / audio exercises | 💭 to think about | 2026-10-06 |
| TD-3 | Keyboard-only answering for hotspot / sequence pictures | ✅ closed 2026-10-07 | 2026-10-06 |
| TD-4 | Tutor that can *see* the picture (multimodal Gemini) | 💭 idea | 2026-10-06 |
| TD-5 | Real Supabase sync tested only against the emulator | ✅ closed 2026-10-07 | 2026-10-06 |
| TD-6 | Claude: verify the connector with claude.ai and way A with a real API key | 📋 known gap | 2026-10-06 |
| TD-7 | Curricula: run once with real Claude / Gemini keys; preparation only while a tab is open | 📋 known gap | 2026-10-07 |
| TD-8 | Viewer: exact layout for old binary DOC/PPT, Pages/Keynote; PDF text search | 💭 idea | 2026-10-07 |
| TD-9 | UI translations for ar-EG, de, tr, zh-Hans, zh-Hant (and hi, ja, it, es-ES, sq, pt-PT) | ⏸ postponed by the owner | 2026-10-11 |
| TD-14 | Point-in-time recovery for the database (backups, restore drill) | ⏸ postponed by the owner | 2026-12-22 |
| TD-15 | Online payment vendors (adapters) behind the payments port | ⏸ waits for a vendor subscription | 2026-12-22 |
| TD-16 | Pedagogy catalogue: the term summaries in ru, de and fr read by a native reviewer | 📋 known gap | 2026-12-24 |
| TD-17 | The language domain's module-level singletons (the progress hook, the words, the clock) | 📋 open | 2026-12-24 |
| TD-18 | Institutions (phases 2–6): the new UI strings in el, ru, de and fr read by native speakers | ⏸ postponed by the owner | 2026-12-27 |

---

### TD-1 · Video exercises — 💭 to think about
**Why:** procedures (lab techniques, surgery steps, a Spark UI walkthrough), motion (heart cycle,
physics) and lectures are best shown as video.
**Ideas:** timestamp questions (“pause at 02:13 — what happens next?”), *hotspot on a paused frame*
(reuse `noema.visual/v1` regions on a frame), order-the-clips, “spot the mistake in this clip”.
**Think first:**
- Storage & size: packs are one self-contained file today (data URIs). Video must be **referenced**, not
  embedded (YouTube/Vimeo embed, or files in private cloud storage) → offline use and the bundle lose it.
- Copyright: only own recordings or properly licensed material (same `credit`/`license` rule as pictures).
- Accessibility: captions/transcripts required; the transcript also feeds the AI tutor.
- Schema: a `noema.media/v1` item with `mime: video/*`, `poster`, `captions` (WebVTT), `duration`; exercise
  fields `at` (seconds) / `from`–`to`.

### TD-2 · Sound / audio exercises — 💭 to think about
**Why:** languages (pronunciation, listening comprehension — useful for Greek/Russian tutoring),
medicine (heart & lung sounds), music, birdsong.
**Ideas:** listen → choose (MCQ), listen → type (dictation, reuse `labelMatch` fuzzy matching),
“which of these two is …?”, audio hotspots on a waveform/spectrogram picture.
**Think first:** size (short Opus clips are small enough to embed; long ones must be referenced),
autoplay rules on phones (must start on a tap), recording the learner’s voice (microphone permission,
privacy — never upload without consent), transcripts for accessibility and for the tutor.

### TD-3 · Keyboard-only answering for picture exercises — ✅ closed 2026-10-07
Every picture exercise now works without a mouse or touch screen (`vStage().keyboard()` in
`src/features/study/ui/exercise/visual.ts`):
- **Tab** focuses the picture; a crosshair appears in the middle.
- **Arrow keys** move it (4 % of the picture per press, **Shift** + arrow = 1 % for small parts).
- **Enter / Space** taps at the crosshair (hotspot: places the pin; sequence: picks the next part;
  figure: reveals the part). **Backspace** undoes the last tap.
- A screen-reader live region says where the crosshair is and what was picked (“Step 2: Driver”) —
  never the right answer, so the exercise is not given away.
- Tested in `tests/visual.js` (hotspot and sequence answered with the keyboard only, Enter never checks the card by accident).

### TD-4 · Tutor that can see the picture — 💭 idea
Today the tutor gets a text version (alt text, labelled parts, the answers). Gemini accepts images
(PNG/JPEG/WebP — not SVG): rasterise the SVG through a canvas and send it with “Ask the tutor”.
Watch the token cost and keep the text version as the fallback.

### TD-5 · Real Supabase sync — ✅ closed 2026-10-07
What was done so a mistake in the real project cannot go unnoticed:
1. **The database rules are tested on a real PostgreSQL**, not only on the emulator:
   `tests/sql_policies.py` installs `cloud/supabase.sql` twice (it must be re-runnable) and checks 22
   row-level-security rules as three different users (own data, public subjects, shares, storage).
2. **Sync no longer depends on device clocks**: conversations carry a server-set `synced_at`, so a late
   push from an offline phone is never skipped by another device.
3. **One-click live check in the app**: ⚙️ → Cloud → 🩺 *Check the cloud connection* runs 8 real round
   trips (sign-in & token refresh, profile, progress sync, conversations, snapshots, private files,
   public subjects, sharing), cleans up after itself and shows a 👉 fix for every failure.
4. **The same check from a terminal** (macOS, Windows, Linux): `node tests/live_cloud.js` (anonymous:
   tables and rules installed) and with `NOEMA_LIVE_EMAIL` / `NOEMA_LIVE_PASSWORD` the full round trip.
5. Friendlier network errors, `keepalive` only for small bodies (browsers reject larger ones).

One-time step after each change of `cloud/supabase.sql`: run it in the Supabase SQL editor, then 🩺.

### TD-6 · Claude connector on the real services — 📋 known gap
`tests/connector.js` covers the protocol, tools, upload and consent against the emulator. Still to verify
live: Supabase OAuth server settings (DCR, consent path, signing keys), Claude’s sign-in round trip, and
that the claude.ai sandbox can `curl` the signed upload URL (Pro/Max have network access by default; if a
plan blocks it, the skill falls back to `noema_save_pack` for small packs or the downloadable file).

**Status 2026-10-07:** checked live — `/mcp` deployed (405 on GET, 401 + resource metadata without a
token), Supabase OAuth server on with dynamic client registration, PKCE S256. Still to do by hand: add the
connector once in claude.ai and save one subject. **Way A** (✨ Create with Claude → *Here in noema-academy*) is
tested against a scripted Claude API (`tests/claude_api.js`); run it once with a real API key and a small
PDF: watch that the skill upload, PDFs in the container and the web-picture tool behave as in the test
(the code falls back automatically if PDFs or web search are refused).

### TD-7 · Curricula on the real vendors — 📋 known gap
`tests/curriculum.js` runs the whole flow against scripted Claude and Gemini APIs. Still to do once by
hand: build a small curriculum with a real Claude key and one with a real Gemini key; prepare one step
each; check cost, time, and the quality of a Gemini-built step against a skill-built one.
**Design limit:** steps are prepared in the browser, so only while a noema-academy tab is open somewhere.
A server-side worker would need the user's API key on a server — deliberately not done (keys stay on
the device). Possible later: a Supabase Edge Function that holds a key the user opts in to store.

### TD-8 · Viewer: the rare formats — 💭 idea
Old binary Word/PowerPoint (DOC, PPT), Apple Pages/Keynote and Outlook MSG show only the text found inside them
(with ⬇️ download for the real program). PPTX shows text and pictures per slide, not the exact layout. PDFs have no
text layer yet (no select/search inside the viewer). Options: a server-side converter (LibreOffice) — would need
a backend; pdf.js TextLayer for search.

### TD-9 · UI translations beyond el / ru / fr — ⏸ postponed by the owner (2026-10-11)
**What:** Claude drafts of every UI catalog (`i18n/<component>/drafts/<locale>.arb`, ≈4,100 keys each) for **ar-EG, de, tr,
zh-Hans, zh-Hant** (the owner's next priorities, in this order after el, ru, fr: ar, de, tr, zh), then hi, ja, it, es-ES,
sq, pt-PT. Postponed by the owner to save effort; Greek comes first and is completed.
**Started before the postponement:** partial de drafts (core, email, characters, shell) and zh-Hans / zh-Hant drafts (core, email, errors) are merged; the other components remain.
**Ready:** the locales exist in `src/features/i18n/domain/locales.ts` (flag `off`), glossary drafts in `i18n/glossary/drafts/` (tr missing),
`node tools/i18n/check.js` enforces each locale's CLDR plurals (ar: zero/one/two/few/many/other), `docs/i18n.md` §5 is the
how-to. Each locale: ≈200 k characters of drafts → review in Weblate → flag `preview` → `on`.
**Think first:** Turkish suffixes after placeholders (vowel harmony: rephrase so no suffix follows `{name}`); zh-Hant is
Taiwan vocabulary, not a conversion of zh-Hans; Arabic: MSA, gender-neutral phrasing, digits from ICU only.

**Redesign status (2026-11-08, phases 2–3):** the owner (14:18 UTC) kept five languages: new UI strings are written in
en, el, ru, de and fr; the other locales wait here. Already drafted in all 14 locales during the redesign (keep, review later): `i18n/ui`
(the Lit kit, 147+ keys) and `i18n/roadmaps`. Waiting, per catalog:

| Catalog | Done | Waiting |
|---|---|---|
| `i18n/roadmaps-map` (754 keys) | el, fr, ru, de | es-ES (480/754 drafted), ar-EG, hi, it, ja, pt-PT, sq, tr, zh-Hans, zh-Hant (0/754) |
| new phase-3 keys (study, community, languages, shell, roadmaps) | en, el, ru, de, fr | the other 10 locales |

German for the error catalog: `i18n/errors/drafts/de.arb` holds only the two codes of the step's pack generation (`err.packgen.no_file_read`, `err.packgen.invalid`, P4); the other 139 `err.*` keys wait for German here.

### TD-10 · Language lessons: etymology, folk tradition and culture as sections of each lesson — ⏸ parked by the owner (2026-10-18)
**What:** the aspect sections of a theory lesson (D29) exist for what the data already says (sounds, word forms, sentences, meaning, vocabulary, use — from the grammar points' `category`) and the library lists writing, listening & speaking and reading. **Etymology, folk tradition and culture** are not sections of the lessons: grammar points carry no such category, so each language needs new content per lesson (and exercises for it, D27) before the lesson can show them.
**Size:** large — new writing per language and lesson, a data field (e.g. `aspect` on lesson blocks), validator rules, exercise generators and tests; roughly a content project per language.
**Think first:** decide the data shape (a lesson-level `aspects: {etymology: [...], culture: [...]}` or an `aspect` on each block) and one pilot language; D27 (every section trained and tested) applies; do it through the language agent's rules (docs/LANGUAGE_RULES.md).

### TD-11 · Existing packs written before the quality rules Q1–Q8 — ⏸ parked by the owner (2026-10-21)
**What:** packs built before 2026-10-21 (the Databricks Prerequisite Round 1 and Round 2 steps above all) do not follow
CONTENT_SPEC "Quality rules Q1–Q8". About 30 % of their exercises point at the source ("Round 1 Q14", "p. 1", "the
source"), 15–22 % of their theory blocks do the same, Round 2 has 78 % one-line explanations and 85 % difficulty 2. They
have no knowledge map (`map/chNN.json`), no `lr` / `think` / `mode` / `cite` on exercises and no review.
**Size:** medium per pack — a map per chapter, then rewritten exercises and blocks. Progress is keyed by ids, so this needs
a patch kind that rewrites an item in place while keeping its id (`reviseExercises` / `reviseBlocks`); today patches only
append.
**Think first:** the new patch kind and its validator rule first; then one pilot chapter; the checker already only warns
on packs without `subject.authoring.rules`, so nothing breaks meanwhile.
They also lack the languages every new pack gets since 2026-10-21 (docs/PIPELINES.md §4b): full translations into
English, Greek and Russian, and since 2026-11-05 German and French too (Databricks: el, ru, de, fr), and 文A bridges for
every pair into English, Greek, Russian, Arabic, German and French (Databricks has en → el, ru, ar only) — the Databricks bridges
of PR #29 are drafts measured before the everyday-word minimum (`tools/bridge.py require`).

### TD-12 · Language course runtime into the hexagonal design — ✅ closed 2026-12-26 (P2)
`engine/lang/` (36 files, about 510 KB, plus `engine/langcore.js`, 473 KB; sizes of 2026-12-24) held the language courses, until this item closed, as engine-scope scripts sharing globals:
vocabulary, grammar, exercises and their grading, study sessions, scripts and transliteration, speech, production,
polyglot cards, notes, Claude inside a lesson. The phase-3 redesign ported only the language screens to Lit (the
Languages tab, a language's home, chip strip, chooser, Today's card, parallel lanes, the lesson head, aspects, drills and
peculiarities, the lesson body, "In other languages", underlined words, Aa·). What is left, by the plan's patterns:
- the rules (next item, grading, transliteration, lesson rules D1–D29) as pure TS in `src/features/languages/domain`, with tests;
- language progress onto the learning log (event sourcing, FSRS-6) instead of the KV keys, migrating every existing
  learner's progress without loss;
- speech, transliteration and the in-lesson Claude as adapters behind ports;
- the remaining views (vocab2, grammar2, poly, prod, script, speech, qa, claude, notes, session) as Lit screens, and the
  old files deleted.
Read docs/LANGUAGE_RULES.md first. Postponed to save the owner's weekly usage; start only when the owner says so (suggested split: two helpers, rules and progress; screens).
**In progress (2026-12-23, owner's go):** P1 (rules and progress) and P2 (the views) of /mnt/project-files/redesign-finish/BRIEF.md.
P2's pattern: the views' ports in `src/ports/lang-screens/`, one legacy adapter `src/adapters/lang-legacy/` over the old
runtime (`window.NoemaLangUI.rt`, engine/lang/99zz_rt.js), the Lit views by address in
`src/ui/screens/languages/course-views.ts` (served before the old VIEWS); first moved: 🧩 sorting and 🔁 principal parts
(engine/lang/35_drills.js deleted).
**2026-12-24 (P2, waves 1 and 2):** every course screen is a Lit screen in `src/ui/screens/languages/*`, served through
`course-views.ts` and reaching the old runtime only through the legacy adapter `src/adapters/lang-legacy` (`legacyLangPorts`,
`index.ts`). What P2 replaced: `engine/app/languages.js` by `src/composition/shell/languages.ts` (the Languages tab, the
course chooser, the `lang` world, the course's boot); `engine/lang/95_claude.js` by
`src/features/languages/application/course-jobs.ts` (`NoemaCore.languages.courseJobs`), `src/adapters/browser/lang-courses.ts`,
`src/adapters/lang-legacy/claude.ts` and `src/ui/screens/languages/lang-claude.ts`; `engine/lang/35_drills.js` by
`src/adapters/lang-legacy/drills.ts` and `lang-drills.ts`; `engine/lang/30_vocab.js` and `46_notes.js` (wave 2) by the words
adapters (`src/adapters/lang-legacy/words*.ts`) and the elements `noema-lang-notes`, `noema-lang-md` and `noema-lang-runs` of
`lang-card.ts`; the course's sheets by `src/ui/screens/languages/css/` (same file names, `tools/build.py` sorts by them).
Still open: the old runtime base (`00_base`, `10_shell`, `14_screens`, `99z_frame` and the names `99zz_rt.js` hands over),
which the adapter reads until it moves to `src`; TD-12 stays open until it does.
**2026-12-24 (P1):** the rules are TypeScript — `engine/langcore.js` is deleted; the runtime is `src/features/languages/domain`
(the app's lazy piece `build/langcore.js` through `NoemaCore.languages.runtime()`, Node's `build/langcore-node.cjs`, the
connector's own copy), held to the old file's recorded outputs by `tools/lang_golden.mjs`.
**✅ Closed (2026-12-26, P2's last step):** `engine/lang/` is empty and gone — `00_base.js` became the course runtime in TS
(`src/adapters/lang-legacy/base.ts`, `base-words.ts`, `base-learner.ts`: the open course's state, the base helpers, the doors
into the page shell `shell.ts`, and `window.NoemaLangUI` set from TS), the bridge `99zz_rt.js` is deleted (`legacyRuntime`
builds the runtime that `LegacyLangRuntime` types; since review 1 of P2's base `legacyCourseOf`, `src/adapters/lang-legacy/index.ts`, wires it; `base.test.ts` checks every name the adapter reads), and the sheets
`lang.css` and `96_rtl.css` joined `src/ui/screens/languages/css/`, which reach the page as text in
`build/lang-activities.js` (`src/composition/lang-css.ts`); `engine/langui.js` and `engine/langui.css` are no longer built.
The whole page of a course (`shell: false`) went in review 1 of P2's base (2026-12-26): a course always opens in the frame.
The note left from P1 (the domain's module-level state, not this runtime) is its own item: TD-17.

### TD-13 · The last old-JS screens into Lit — ⏸ postponed by the owner (2026-11-08)
Phase 3 ported to Lit the shell, the study area, the tutor, the community screens, #/author, the language screens and
the Roadmaps' map, library, share dialog, public list and change review. These screens are still old JS (`h(...)` DOM,
the engine's modals):
- **✅ `engine/curmap.js` closed (P3 S1, 2026-12-24):** replaced by the Lit dialogs of `src/features/roadmaps/ui/dialogs`
  (lazy piece `build/roadmap-dialogs.js`, `NoemaShell.roadmaps`, alias `window.NoemaCurMap`), rules in
  `domain/dialogs.ts` + `application/attach.ts`; the file is deleted (the entry below is kept as it was written).
- `engine/curmap.js`: the Roadmap dialogs: new Roadmap (keys, provider, Claude setup), planning progress, the step
  editor, a step's sources, import, export, settings; plus the Roadmap modals left in `engine/app/roadmaps.js`;
- ~~`engine/curriculum.js` (window.NoemaCurriculum: the Roadmap builder, its step generator `.Gen` and its map editor
  `.Edit`).~~ **✅ closed (2026-12-24, P3 L1):** replaced by `src/features/roadmaps/{domain,application}` (`curriculum.ts`,
  `generation.ts`, `editing.ts`, unit tests) over ports met by `src/adapters/roadmaps-legacy`; `NoemaCore.roadmaps.curriculum`
  with `window.NoemaCurriculum` as its alias; the connector imports the typed code; the old file is deleted.
- ~~the Roadmap modals left in `engine/app/roadmaps.js`~~ **TD-13 B, Knowledge and Claude ✅ closed (2026-12-24):** replaced by
  `src/composition/roadmaps-area.ts` (Knowledge, a map's page and its classic overlays, the boot steps) with the Lit screens
  `src/features/roadmaps/ui/claude-guide.ts`, `claude-connect.ts`, `overlay-parts.ts` over `application/claude-guide.ts` and
  `domain/claude-guide.ts` (unit tests) and the Claude port `src/composition/claude-ui.ts`; the old file is deleted.
- ~~`engine/app/library.js` and `engine/app/community.js`: the parts of the library, the subject picker, the Subjects page,
  import and the Shelf still drawn by hand;~~ **✅ closed:** replaced by `src/features/library` and `src/features/community` (TD-13 A/B below);
- ~~`engine/viewer.js` (the file viewer), `engine/bridge.js` (the 文A bridge's UI) and `engine/mt.js` (the translation
  toggles and marks): their logic to typed `src` code, their UI to Lit.~~ **TD-13 C ✅ closed (2026-11-17):** replaced by
  `src/features/viewer`, `src/features/bridges` and `src/features/translation` (domain + application with unit tests, Lit
  screens in light DOM) — `NoemaCore.viewer` (the lazy piece `build/viewer.js`), `NoemaCore.bridges` / `NoemaShell.bridge`,
  `NoemaCore.mt` / `NoemaShell.mt`; the three old files are deleted.
- **The Roadmaps' services ✅ (P3, 2026-12):** the logic of `engine/curjobs.js`, `curshare.js`, `curimport.js` and `sourceplan.js` is typed `src/features/roadmaps` code (domain + application with unit tests, the older globals behind `src/ports/roadmap-world.ts`) — `NoemaCore.roadmaps.jobs` / `.share` / `.import` / `.sourcePlan` (the window names kept); the four files are deleted.
- **TD-13 A/B ✅ closed for the library and the community (2026-12-24):** `engine/app/library.js`, `engine/app/community.js` and `engine/app/study.js` are replaced by `src/features/library`, `src/features/community` and `src/features/study` (domain + application with unit tests, Lit in light DOM with the same classes) wired by `src/composition/{library,community,study}-area.ts`; the three old files are deleted.
  **P4 (2026-12-23, ADR 065):** `engine/i18n.js`, `engine/convos.js`, `engine/wordlink.js` and the generated `engine/authoring.js` are replaced by `src/features/i18n` (`window.NoemaI18n` from `build/app.js`), `src/features/tutor` (`NoemaCore.conversations`, `window.NoemaConvos`), `src/features/bridges` (`domain/words.ts`, `ui/words.ts`) and the lazy piece `build/authoring.js` (`NoemaCore.authoring`).
- **P4 (2026-12-24):** `engine/src/30_shell.css` and `engine/src/95_shell.css` are replaced by 31 sheets in `src/` beside what they style (`src/ui/screens/shell/css`, `src/ui/styles`, `src/features/*/ui`), kept at the old places of `engine/engine.css` by `tools/build.py` `ENGINE_CSS`; dead rules dropped, invariant values on the design tokens.
- **P4 (2026-12-23, ADR 068):** `engine/cloud.js`, `engine/srcfiles.js` and `engine/packgen.js` (no screens of their own) are
  deleted, replaced by `src/features/cloud`, `src/features/sync` (the key/value and conversation channels),
  `src/features/source-files` and `src/features/packgen` (the lazy piece `build/packgen.js`); the old names
  `NoemaCloud` and `NoemaSrcFiles` stay as `NoemaCore.cloud` and `.sourceFiles` until no caller (`NoemaPackGen` had none left).
- **P4 core (2026-12-24):** `engine/src/05_i18n.js`, `10_core.js`, `15_inbox.js`, `75_help.js`, `80_math.js`,
  `85_locate.js` and `90_boot.js` are replaced by `src/features/subject` (the open subject's page: indexes, state and
  diff-save, results inbox, ⚑ locator, help; unit tests), `src/adapters/browser/tones.ts` and `math-typeset.ts`, composed in
  `src/composition/subject-page.ts` (build/study.js); the loader opens and starts it through `NoemaCore.studyUi`.
- **P4 (2026-12-24):** `engine/src/70_account.js` (the account pages) is replaced by `src/features/account` (use cases with
ports and tests, Lit pages in light DOM, the lazy piece `build/account.js`), and `engine/src/40_views.js` by
`src/composition/subject-engine.ts` with `src/features/study/domain/open-subject.ts` (ADR 071); both old files are deleted.
Each keeps its features and the CSS classes the suites read; the old code is deleted. Postponed to save the owner's
weekly usage; start only when the owner says so (suggested split: three helpers along the three items).
- **P4 (2026-12-23):** `engine/claude.js`, `engine/llm.js` and `engine/react.js` are deleted, replaced by `src/features/ai` (keys, JSON answers, the reply language: `NoemaCore.ai`, also `window.NoemaLLM` / `NoemaClaude` for the older scripts), `src/features/pack-builder` (the lazy piece `build/pack-builder.js`, the Claude agent `src/adapters/claude/agent.ts`) and the reactions in `src/features/shell` (Lit, `window.NoemaReact`; ADR 066).
- **P4 (2026-12-23):** `engine/art.js` and `engine/imglib.js` are typed `src` code now — `src/ui/art` (the lazy piece `build/art.js`, `window.NoemaArt` kept) and `src/features/images` behind the Web port (the lazy piece `build/images.js`, `window.NoemaImgLib` kept); ADR 067.
- **P4 (2026-12-24):** `engine/src/43_xapi.js` (the xAPI / cmi5 export) is replaced by `src/adapters/xapi` (ADR 021) with the use case
`src/features/study/application/learning-record.ts`, `NoemaCore.xapi` and the lazy piece `build/xapi.js`, which the subject menus of `src/composition/study-area.ts` and
`library-area.ts` call (no window.NoemaXAPI).
- **P4 (2026-12-24):** the activity host `engine/src/32_activities.js` (with `32_activities.css`, `35_visual.css`, `38_media.css`) is replaced by `src/features/activities` (domain, application with ports, Lit `noema-activity` / `noema-sim-exercise`; ADR 070); its sheets moved beside their components.
- **P4 (2026-12-24):** the classic sheets `engine/src/10_base.css`, `97_rtl.css` and `98_fit.css` are replaced by `src/ui/styles/base.css`, `rtl.css` and `fit.css` on the design tokens (spacing, motion, z-index, and the new `--grad-ai` / `--streak`), written into `engine/engine.css` at the same places (`tools/build.py` `ENGINE_CSS`).
- **P4 review 1 (2026-12-24):** the generated `engine/engine.js` (the last shim of `engine/src`: the open subject's names as
  bare page constants) is deleted with `tools/build.py`'s reads of `engine/src`; the loader calls `NoemaCore.studyUi.openSubject()`
  and `start()` (`src/composition/library-area.ts`), and the suites read `NoemaCore.studyUi.subject()`, `.engine()`, `.act()`
  (ADR 069, 071). The AI providers' adapters left `build/app.js` for the lazy piece `build/ai.js`.
- **P4 (2026-12-24):** `engine/src/20_sources_convos.css`, `33_workshop.css`, `36_bridge.css`, `37_mt.css`, `38_glossary.css`, `49_lang_screens.css`, `96_lessonbtns.css` and `96_report.css` moved beside their features (`src/features/{study,workshop,bridges,translation,languages,reports}/ui`), on the design tokens, at the same place in `engine/engine.css` (`ENGINE_CSS`).

### TD-14 · Point-in-time recovery for the database — ⏸ postponed by the owner (2026-12-22)
Phase 2's plan (decision Δ7) proposed continuous backups of the self-hosted Supabase Postgres (pgBackRest or WAL-G:
WAL archiving plus a nightly base backup, 14 days of point-in-time recovery to object storage, a restore drill per
quarter, and an alert when archiving stops). Before institutions store pupils' work on the server, a bad migration or a
deleted table must be recoverable to the minute, and the compliance file needs a written restore procedure. What to
check first: whether the cluster's Supabase already takes backups (then only verify them and write the restore steps),
the Postgres image's version, and where the bucket lives. Postponed by the owner on 2026-12-22 ("not now"): phase 2's
PR 3 ships without it; start only when the owner says so, at the latest before institutions go live.

### TD-15 · Online payment vendors behind the payments port — ⏸ the vendors wait for the owner's subscription (2026-12-22)
The owner's rule (2026-12-22): the app is built **as if online payments already exist**. A `PaymentProvider` port with
adapters, chosen per account by a setting, so that a vendor is plug-and-play the day the owner subscribes to it (more
than one at a time, e.g. a card processor and a local bank one). It serves both sides: the platform charging its B2B
clients (schools, tutors) and those clients charging their own learners (tutoring sessions, packages, fees) through
their own vendor account. Phase 2 builds the port, the payment records, webhooks in, refunds and the "manual / record
only" adapter that is used until a vendor exists; tutoring (PR 15) charges through it. What stays here: the real vendor
adapters (Stripe, Viva Wallet, PayPal or others), their account onboarding for B2B clients (connected accounts), tax
invoices (myDATA in Greece), and the vendor's PCI and SCA duties. Start an adapter only when the owner subscribes to its
vendor.
Built in PR 15 (ADR 043): the port (`src/ports/payments.ts`, with `notification` for a vendor's signed messages), the
registry, the `manual` adapter, the tutor's append-only ledger and refunds. The HTTP route that takes a vendor's
notifications comes with the first vendor's adapter, since its signature scheme decides it.

### TD-16 · Pedagogy catalogue: the term summaries in ru, de and fr read by a native reviewer — 📋 known gap (2026-12-24)
The owner's decision (2026-12-24, phase-3 review round 2, S2-R2-03): the 397 term summaries of the pedagogy catalogue
that were English only are translated into Greek now, and into Russian, German and French later. Release 1.2.0
(`library/pedagogy/1.2.0.json`, layer 1.2.0 of `tools/pedagogy_import/translations.json`) has them in Greek, checked for this release (about
a third read in full, all of them checked for recurring mistakes, such as the gender of «το ποιόν ενεργείας», and
corrected); the owner or a Greek reader may still improve the wording of the rest. The Russian, German and French summaries were written by AI in the same pass and are
complete, so they ship in 1.2.0 instead of the English fallback; nobody fluent in those languages has read them yet.
What stays here: a reviewer fluent in each language (and in the pedagogy terms used there) reads the ru, de and fr
summaries of these 397 terms (`releaseWarnings` lists none missing, so the gap is the reading, not the texts); a wrong
text is corrected in a new layer of `translations.json` (`from`: the next release), never in 1.2.0 itself. The owner
may instead drop them from a later release and keep the English fallback until the review is done. Every later summary
that comes English-only from the source needs el first, then ru, de and fr, in the same way.
Release 1.3.0 (2026-12-24, phase-3 review S2-3-06 and S2-3-07, the owner's decision "Rewrite them, el and en only")
rewrites the en and el summaries of the 268 terms that were written for a Greek tutor of Russian-speaking adults into
general wording, in the informal register. Their ru, de and fr summaries still carry 1.2.0's wording, tutor-specific
("для русскоязычных…", "für Russischsprachige…", "pour les russophones…", Greek examples) and often in the formal
register (вы, Sie, vous): they need the same rewrite, from the new en text, in a later layer (corrections with `from` the
next release), and then a fluent reader. The training scenarios (`src/features/teacher-dev/domain/scenarios.json`) are
informal in en and el since that change; their ru (вы), de (Sie) and fr (vous) texts still address the teacher formally
and need the same rewrite, with a new scenario version.
Review round 4 (R4-03, R4-05, R4-06) brought the en and el names, the axis and template summaries and the remaining el
summaries of 1.3.0 to the same general, informal wording; the ru, de and fr texts of those names and axis summaries
(«Мост от русского языка», «Перевод RU → EL», "Übersetzung ins Griechische", the axes' ru summaries "для русскоязычных…")
are still the source's and belong to the same TD-16 rewrite. The templates have an el summary only.

### TD-17 · The language domain's module-level singletons — 📋 open (2026-12-24, review P1-R1-08)
**Left from P1 (review P1-R1-08, 2026-12-24):** the domain keeps three module-level singletons that the composition roots
set — the progress hook (`lang-learner.ts setProgressHook`), the words (`lang-text.ts setLangTexts`) and the clock
(`lang-claude.ts setLangClock`). They are handed over in one place, `noemaLang({ clock, texts, hook })`
(`src/composition/langcore-api.ts`), but stay hidden global state: one runtime per realm, tests reset the hook. To close:
pass them through the runtime (a `ProgressHook`, the texts and the clock as parameters of the functions that use them, or a
runtime object made by the factory) once P2's screens no longer call the module's functions directly.

### TD-18 · Institutions: the new UI strings read by native speakers — ⏸ postponed by the owner (2026-12-27)
The screens of the institutions plan (phases 2 to 6: the staff workspace, the school, its learners and families) brought
UI strings in en, el, ru, de and fr through the usual catalogues (`i18n/inst/en.arb` and `i18n/inst/drafts/*.arb`). The el, ru, de
and fr texts are AI drafts, checked by the gates for completeness (same keys, no English left except words that are the
same in a language, such as French «Classes» or German «Organisation»), but nobody fluent has read them. The owner chose
on 2026-12-27 to skip that reading for now. To close: a fluent reader per language reads the institutions' strings in the
running app (the persona demo), fixes wording, register and the institution-kind terms (`inst.term.*`), and the gates
`i18n`, `i18n_runtime` and the `inst_*` suites stay green.
