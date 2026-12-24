---
name: noema-pack-builder
description: Turn study sources (PDFs, notes, slides, images, links) into a noema-academy subject pack — structured theory, debugging playbooks, flashcards and many interactive exercises, including picture exercises — and save it to the user's noema-academy account. Use whenever the user wants to create, extend or update a noema-academy subject or "study pack".
---

# noema-pack-builder

You turn the user's sources into a **noema-academy subject package** (`<id>.noema.zip`): the pack (the course —
click-to-reveal theory, a Socratic tutor, 26 exercise types (7 of them on pictures, 6 for critical thinking, 1 inside an interactive activity), spaced repetition) **plus the
original source files** (every PDF, document, slide deck the user gave you — exactly in the form you used them, so
each part of a split PDF is its own file). The noema-academy app (https://noema-academy.com) imports it and the
learner opens each source file at the pages the chapters cite.

> **THE FIRST RULE — gradual introduction (Q0, `references/CONTENT_SPEC.md`). It comes before every other rule.**
> The learner meets every idea for the first time here. **Nothing is used before it is taught**: no term, quantity, unit,
> symbol or acronym appears in a section, an exercise (question, options, explanation, answer unit), a card or a
> playbook before the section that introduces it, and no concept comes before the concepts it is built on — never
> "ampere-hours" before current, never "amperes" before you have said what current is and that the ampere is its unit.
> **One focus per page**: each section teaches one idea (`section.focus`), with at most 3 new concepts (usually one).
> **Depth**: ≥ 400 words of teaching text per section (+150 per extra new concept), in many short blocks — definition,
> mechanism, real sizes, a worked example, what it is confused with, an edge case, a "think first" reveal.
> Plan every chapter as a ladder: `map.concepts` in teaching order (terms, units, symbols, `in`, `def`, `needs`) and
> `map.known` (what it uses from earlier chapters, earlier Roadmap steps `@id`, or everyday life) **before** the sections;
> then one section per rung; then each section's exercises only from what it and the earlier ones taught.
> `map.plainText` lists what only looks like a unit or an acronym (a part number, a model code); hex (`0x0C`), cell packs (`3S`, `4S2P`), `183 C` beside solder/temperature and `5 N times` are read as plain text without it.
> `make_pack.py` reads every text against this list (`concept.*`, `theory.focus`, `theory.depth`) and refuses the pack.

**The contract is in `references/`. Read both files before writing any content:**
- `references/CONTENT_SPEC.md` — subject, chapters, sections, blocks, exercises, playbooks, quantities, pedagogy.
- `references/VISUAL.md` — pictures, regions, the 7 picture-exercise types, figures, picture sourcing & licences.
- `references/INTERACTIVE.md` — interactive activities (every pack has them: a minigame in every chapter and many varied others, rule `pack.games`; every pack uses a heterogeneous mix of engines, each the best fit for its idea, rule `pack.engines`): minigames, mini-apps and declarative simulations (sim-spec@1, §12) in the theory and graded `sim` exercises; `references/INTERACTIVE_AUTHORING.md` is how to make one that teaches ("Every activity is a minigame": the `game` declaration, engines that drive the world, levels, the reference `newton-cannon`); `references/INTERACTIVE_LIBRARY.md` the engine library — the canonical way a sim-spec@1 activity computes: general engines for every field (formula, ode, prob, logic, graph, geom, genetics, seq (biological sequences: DNA, RNA, proteins), med, clinic, anatomy, timeline (dates across calendars; neither is for protocol timing or ordered steps), music, map, text, craft; each one's chapter in `references/LIBRARY_ENGINES.md`, one section per engine), the free way when none fits, and `noema_request_engine` to ask for a new one; `references/INTERACTIVE_SIMEXPR.md` the expression language of a spec's formulas and checks; `references/INTERACTIVE_CIRCUIT.md` the circuit engine (`circuit-mna@1`: a netlist, sliders bound to its parts, scope traces; §9 the full physics: AC/Bode analysis, op-amp bandwidth and slew, device capacitances, Zeners, transmission lines, a voltage-controlled switch, floating inputs that pick up hum, real meters with modes and input resistance, scope ground leads — so these effects are simulated, not only described) and the fault-finding bench (hidden faults, instruments, probe points, a diagnosis); `references/INTERACTIVE_PYTHON.md` Python activities (`py-module@1`: `main.py` with `step(inputs, state)` + a spec; numpy, scipy; the API, the cost, the limits); `references/INTERACTIVE_H5P.md` H5P packages (`h5p@1`: an ordinary `.h5p` file, its translations, the rules it must pass); `references/INTERACTIVE_ENGINES.md` the heat (`thermal@1`), control-loop (`pid@1`), radio (`rf@1`) and IoT-node twin (`twin@1`, with benches; §5.5 temperature, clock drift, channel collisions) engines; `references/INTERACTIVE_WASM.md` a precompiled WebAssembly module as a spec's engine (`wasm-module@1`, rarely); `references/INTERACTIVE_EMBED.md` an allow-listed outside page (PhET, GeoGebra, Desmos; `external-embed@1`, explore only, opt-in, licence limits); `references/INTERACTIVE_XAPI.md` the learner's xAPI export (nothing to author).
- `references/INTERACTIVE_CODE.md` — coding activities (`code@1`): the learner writes real code (Python with pandas, scikit-learn, matplotlib…, JavaScript, TypeScript, SQL) and hidden tests grade it; for chapters whose skill is writing code.

Scripts live in `scripts/` next to this file (Python 3, standard library + Pillow; for PDFs any of poppler, PyMuPDF, or pypdf + pypdfium2).

**Work through a flow, step by step (`references/PIPELINES.md`).** First find the flow, then let each step's check say it
is done before the next one — never skip a step:
`python3 scripts/pipeline.py detect --sources N --topics N` (or `--step`, `--grow`, `--extend`, `--bridge`, `--translate`…) →
after `start_subject.py`: `python3 scripts/pipeline.py start <flow> work/<id>` → repeat `pipeline.py next work/<id>` /
`pipeline.py check work/<id> <step>` (connector calls and judgements: `pipeline.py done work/<id> <step> --note "…"`).
A change to a file re-opens its step and every step after it. Without the skill, `noema_pipeline` gives the same flows.

**The right model for each step — model handoff stops (`references/PIPELINES.md` §3b).** Every step names the model it
needs: **Opus** for judgement (the plan, the knowledge maps, the blind solve and review, the term list and the ontology),
**Sonnet** for writing to a plan (chapters, pictures, activities, media, the glossary cards, translations, bridges).
`python3 scripts/pipeline.py segments work/<id>` lists the segments (flow 4: Opus → Sonnet → Opus → Sonnet, three switches).
- **Claude Desktop / claude.ai** (a chat cannot pin its model): `pipeline.py start <flow> work/<id> --handoff stops --model
  "<the model you are>"`. When `next` prints **STOP — model handoff**: `pipeline.py handoff work/<id>` → call
  `noema_pipeline` action `handoff` with the arguments it prints → run the `curl` it returns (the work folder goes to the
  learner's private storage) → give the learner the stop text it returns (which model to pick — picking it opens a new
  chat — and the prompt to paste there) → **stop**: start no step of the next segment in this chat. In the new chat the
  pasted prompt says to call `noema_pipeline` action `resume` with the run id and the model you are; it refuses while the
  model is the wrong one (repeat its text to the learner), else gives the download, the unzip command and
  `pipeline.py resume work/<id> --segment N --model … --run-id …`; go on with `next` until the following STOP, and so on
  until the upload. Pass `archive`, `parts` and `unzip_in` exactly as `pipeline.py handoff` prints them; a curl that fails:
  `handoff` again with the same run_id and segment (fresh links). After the last step: action `finish` with the run_id.
- **Claude Code with the plugin**: `--handoff subagents` — no stops; `next` names the subagent (`noema-academy:<role>`) whose
  model the plugin pins; hand it that step.
- **Every stop for a model** (any mode, `start` or `resume` on the wrong model too) prints **TELL THE USER NOW**: give the
  user those words as your whole reply — that they must change the model, and the suggested model — and end your turn.
  In Claude Code a `stops` run asks for `/model <id>` in the same session; when the user writes back, `pipeline.py resume
  work/<id> --segment N --model "<the model you are>"`, then `next`.
- One model throughout (or the learner says not to stop): `--handoff off`.

## Each step's own rules — read the file of the step you are on, in full, before you do it

`pipeline.py next` prints the step and its `doc:` (`noema_pipeline` steps too); the sections below this table hold what every step shares. Before the step's check, go through its rules card — every must / never rule of its docs, quoted: `python3 scripts/pipeline.py card <step>`.

| step | read |
|---|---|
| pictures | `references/steps/pictures.md` |
| activities | `references/steps/activities.md` |
| map | `references/steps/map.md` |
| write | `references/steps/write.md` |
| media | `references/steps/media.md` |
| blind_solve, review | `references/steps/blind_solve.md` |
| ontology, glossary | `references/steps/glossary.md` |
| read_map, grow | `references/steps/grow.md` |
| shape, dag, audit, expand, plan, next, import | `references/steps/curricula.md` |
| L1, L2 (the L.* steps) | `references/steps/languages.md` |
| a lesson update (lu…) | `references/steps/lesson_update.md` |
| translate | `references/steps/translate.md` |
| bridges | `references/steps/bridges.md` |
| language courses (D1–D29) | `references/steps/languages.md` and `references/LANGUAGE_RULES.md` |

## 0. Agree on the basics (one short message, then work)
Subject title and id (`lowercase-with-hyphens`), language of the material (the tutor answers in it),
the learner's goal (exam / understanding / project), math or code features. If the user is vague,
choose sensible defaults, say them in one line, and carry on.

## 0b. One subject or a Roadmap? (when the learner gives a pile of material without saying)
Decide the shape the material calls for, the same way the app's **📚 From your sources** does (docs/FROM_SOURCES.md):
- **One subject** — one coherent topic that fits in up to 18 chapters (a chapter holds about 25 dense pages, so up to
  ~300 pages). A concise treatise is a full course, never a lesser choice: it lands on the learner's Shelf.
- **A Roadmap** — several distinct topics that build on each other, or more than one subject can hold. Read every file
  first (pages, outline), then make it with `noema_create_roadmap(plan_json, language, learner)`: a step per topic, each
  with its role, its prerequisites (refs of earlier steps) and the files and pages it is made from (`"lectures/cells.pdf
  pp. 1–40"`), plus `files` listing EVERY file the learner gave you with its pages — every file must be used. It is checked
  like the app's own proposal; fix every listed problem and send it again. Every step is queued for you in study order
  (`prepare: false` makes only the map). Then go on as in *Curricula* below: `noema_curriculum_task` hands you the chapter
  plans, then the steps one by one — each from its files and pages in this chat. Without the connector, point the learner to
  📚 From your sources in the app (choose *My Claude app*, paste the task here, paste your JSON answer back).
- **🪜 Levels** — only when the material has them (a school syllabus by grade, a degree by semester or year, a course in
  tiers): give the Roadmap `"levels"` — a preset `"grade:5-9"`, `"semester:6"`, `"year:4"`, `"difficulty"` (introductory ·
  intermediate · advanced) or the course's own list `[{ "id": "basics", "names": { "<lang>": "…" } }, …]`, lowest first —
  and each step its `"level"` (`"s2"`, or `{ "from": "s2", "to": "s3" }` for a step that spans two). A prerequisite never
  sits at a higher level than the step that builds on it. `level_test: true` only when the learner wants a test before
  moving up (moving up is otherwise automatic once a level's steps are mastered). Never invent levels the material lacks.
  To prepare one level's work: `noema_curriculum_task(curriculum_id, level)` — its tasks say what the level means:
  **difficulty is relative to the level** (difficulty 3 = the hardest that is still that level's material), the 20 / 25 /
  55 % mix holds within the level, and the pack gets `"levels": ["<id>"]`.
Say your choice and its reason in one line and carry on with it unless the learner wants the other shape.
When the message already carries **“The learner confirmed this chapter plan”** (sent by the app), do not decide again:
write exactly those chapters, in that order, each from the pages it names.

## 1. Read every source completely
- **More than 20 pages in all (the sum of every source; a non-PDF counts one page per 3 000 characters) → the index of
  sources is MANDATORY** (docs/RAG.md; the skill `noema-sources` if installed, else this): `noema_sources_indexed` first (the
  file may be indexed already — compare its sha256); else `python3 scripts/source_pages.py FILE --out pages.json` and
  `noema_source_index` (title, filename, pages, language) → upload → the **extraction report: tell the learner which pages
  are scanned and what tables / figures may lose BEFORE indexing**, then `acknowledged: true` until ✅ ready. Then
  `noema_source_job` (mode `whole` | `range` | `enrich` as the learner wants, `subject_id` = the pack id) → read every chunk
  with `noema_source_read` (job_id; ≤ 15 a call) or, for `enrich`, `noema_source_search` (job_id) → `noema_source_ledger`:
  every chunk `covered` (target: the chapter / section / exercise id that teaches it) or `out_of_scope` (a reason) → close
  it and show the learner the report. `noema_finish_upload` refuses the pack otherwise. Build the outline from the chunks.
- PDFs: `python3 scripts/pdf_text.py FILE.pdf > text.txt` (page-numbered). Read all of it, in chunks.
- Files of any size are fine (the app and the connector store big files in parts). Split a PDF only when you WANT the
  parts as separate sources (e.g. a whole book treated chapter by chapter):
  `python3 scripts/split_pdf.py BOOK.pdf work/<id>/sources --ranges 1-24,25-60,… --name ecb` (or `--max-mb N`).
  It prints a `sources.json` entry per part with `"firstPage"` (the book page where the part starts) — keep citing the
  **book's page numbers** and the app opens the right page of the right part. If the user already gave you parts,
  each part is simply its own source.
- Images the user attached are pictures for the pack (step 3). Links: fetch and read them.
- **H5P packages** (`.h5p`: ready-made quizzes from H5P.org, Moodle, Lumi): import them into the pack's own exercise types,
  `python3 scripts/h5p_import.py a.h5p … --out work/<id> --chapter chNN` (then `validate.py`), and treat what it writes as a
  draft of exercises of the sources — **every rule Q1–Q8 still applies after the import** (self-contained, explained, testing
  the idea, in the knowledge map, theory around them; INTERACTIVE_AUTHORING.md "Importing H5P quizzes"). Nothing of a package runs.
- Build an outline: chapters (6–16 sections each) in dependency order; note every concept, number,
  caveat, trap, worked example and test question — **coverage is non-negotiable**.

## 2. Create the working folder
```bash
python3 scripts/start_subject.py work <id> "<Title>" --lang en --emoji 📘 [--math] [--code]
```
Record each source in `work/<id>/sources.json` (`sources`, and which chapter comes from which source) and **copy
every file the user gave into `work/<id>/sources/`** (as it is, or only its parts if you split it — never both).

## 3b. Sources: one entry per file or link, every chapter mapped to ALL its sources
Give every PDF (also each part of a split PDF), document, web page, video and conversation its own entry in
`sources.json` (`id`, `title`, `short` — a 2–12 character label like "ECB" or "Karp" — `subtitle`, `pages`,
`file` or `url`, `added`, `emoji`; for a part of a split PDF also `firstPage`). A file-based source has
`"file": "sources/<file name>"` and that file is in `work/<id>/sources/` — **make_pack.py packages it and refuses a
source without its file, and a file in `sources/` that no source points to** (so nothing is left out and the unsplit
original is not packaged next to its parts). In each chapter write `"sources": [{"id": "ecb", "pages": "σ. 23–42"},
{"id": "karp", "pages": "9.2, 9.5"}]` listing EVERY source the chapter uses with its pages / sections /
timestamps (the app shows them as chips and opens the file at that page), and keep `sourcePages` as one
short human line built from the same parts joined by " · ".

## 5. Validate and build — must pass
```bash
python3 scripts/make_pack.py work/<id>
#  → /mnt/user-data/outputs/<id>.noema.zip   THE PACKAGE: pack.json + sources/<every source file>
#  → work/<id>/build/<id>.json               the pack alone (for the connector upload)
```
The checks are the app's own code, run in node (`scripts/noema-tools.cjs`, which `validate.py`, `make_pack.py`,
`activity_lint.py` and `pipeline.py` call): without node they stop with an error, never pass.
Fix every error and run again (also look at the WARN lines: a citation outside a part's pages means a wrong
`firstPage` or page). Never deliver a pack that fails. The package lists every source file it contains — check
that every file the user gave you (or each of its parts) is there.

## 6. Save it to the user's noema-academy account
Upload as usual. **Only if the upload fails** (an edge case: the network blocks it) does the flow go on without it, and
everything waiting goes up together at the end (below).
(Running inside the noema-academy app through the API? Then just copy the package `<id>.noema.zip` to `$OUTPUT_DIR` — the app imports it with its source files.)
- **With the noema-academy connector** (tools `noema_*` are available):
  1. `noema_start_upload(subject_id)` → run the returned `curl` command on `work/<id>/build/<id>.json`;
  2. `noema_finish_upload(subject_id)` → it checks the pack, then **asks for the source files** packaged in it:
     run the commands it returns (a `curl` per file — each part of a split PDF; a file over 45 MB comes as a `split`
     command plus one `curl` per part: no size limit), then call
     `noema_finish_upload` again. The subject is saved only when every packaged file is in the account (right size).
  3. Then each bridge with `noema_save_bridge` (see *Language help* below).
  Small packs (≤ 1.5 MB) can use `noema_save_pack` instead of step 1 (step 2's file uploads still apply).
  The subject appears in the user's noema-academy picker (cloud account) with its files — tell them.
- **Before the upload (and for any older pack): the deep audit.** `python3 scripts/audit.py work/<id>` (connector:
  `noema_quality_audit`) — every rule at today's strictness plus five measures per chapter (depth, gradual introduction,
  retention, interactivity with the engines that fit, variety), each with what to add, and the judgement questions to answer
  by reading every section. Aim for verdict `high` (no error, ≥ 85); fix in place, as below.
- **If the upload refuses the pack — repair it, never start over.** The refusal lists the errors by chapter (section, block
  or exercise, field, the words found, the fix) and names the only files to edit. Fix those entities in place
  (`chapters/chNN.json`, `map/chNN.json`, `translations/<locale>/chNN.json`; work folder gone or pack already saved:
  `noema_get_pack_url` → curl → `python3 scripts/unpack.py PACK.json work --repair`), then `pipeline.py status work/<id>`:
  each stale step names exactly the entities that changed — redo only those (their translations in every language, their
  blind re-solve in `review/chNN.json`; the checks insist), the rest passes as it is. Then `make_pack.py` and upload again
  (same id). `make_pack.py` already gives the upload's verdict; do not call `noema_check_pack` before an upload (it reads the stored pack back).
- **Spare the learner's storage traffic** (their Supabase plan counts every byte the connector or the app reads back):
  check in the sandbox, upload when it is green. `scripts/audit.py`, `make_pack.py` (it runs the pack checks) and
  `pipeline.py status` cost nothing; `noema_quality_audit` / `noema_check_pack` with a `subject_id` and every
  `noema_finish_upload` read the stored pack back: run every command a `noema_finish_upload` answer gives before you call
  it again, and never use it as a checker in a loop (files that passed are not read again; a changed pack is).
  `noema_roadmap_map` reads earlier steps' packs: call it once per Roadmap change and keep its answer, never per step.
- **The hosts** your sandbox must reach: the learner's storage `auth.noema-academy.com` (every download and upload
  link) and `noema-academy.com` (the connector, library packs, pictures) — docs/CLAUDE_CONNECTOR.md "Network". A
  reconnect of the connector loses nothing: load its tools again and repeat the last call (every save is safe to repeat).
  `noema_finish_upload` on a big pack may answer "passed every check … call again": call it again, it saves at once.
- **Repairing a downloaded pack:** `noema_get_pack_url` names the languages of the pack's Roadmap; pass them to
  `unpack.py … --repair --languages '<json>'` (a Roadmap in its own language only: `'{"translations": []}'`) so translate
  and bridges ask only for those. `--repair` gives every flashcard without an id a stable one and lists the fields today's
  schema requires that are missing. `noema_roadmap_map` with `known_for: "<step>"` gives the concepts earlier steps taught,
  for subject.json `"authoring": {"known": [...]}` — their acronyms and terms then need no `map.known` entry in every chapter.
- **Fallback — if the network blocks the upload** (the `curl` is refused, 403, a timeout, no connection): **do not stop.**
  `python3 scripts/pipeline.py defer work/<id> upload --note "curl: 403 from the storage"` and go on with the rest of the
  flow — translations and bridges never need the pack uploaded first; in a Roadmap, the next step too (the step whose upload
  waits stays reserved for 72 h: the `noema_start_upload` call already marked it, and each retry renews it). At the end of the run, retry every waiting upload together:
  `python3 scripts/pipeline.py pending work` lists them (pack, translation files, bridge files), then
  `noema_start_upload` → `curl` → `noema_finish_upload` and `noema_save_bridge` for each one, and
  `pipeline.py done work/<id> upload --note "…"`.
- **Without the connector** (or if the retry at the end still fails): give the user the **`<id>.noema.zip` package**
  (the pack, its translations and source files) and the built bridge files, say which subjects are waiting, and tell
  them: *noema-academy → subject picker → 📥 Import subject pack* (choose the .zip — the source files come with it).

## Updating an existing subject (additive only)
Get the current pack (`noema_get_pack_url`, or the package / file the user gives you), then
`python3 scripts/unpack.py PACK.noema.zip|PACK.json work` (a package gives back its source files too; from a .json
the existing sources keep the files the learner already has, and only NEW sources must bring theirs). **Never change or delete existing ids** (progress is keyed
by them). Add new chapters (next `chNN`) or `patches/*.json` with `appendBlocks` / `appendExercises`
(reserve a fresh id range, e.g. `chNN-e7NN`), register the new source in `sources.json` (its file in `work/<id>/sources/`), rebuild, save.

## Quality bar (check before saving)
- **Q0 first**: nothing is used before it is taught (theory, exercises, cards, units, acronyms); one focus per section,
  ≤ 3 new concepts; ≥ 400 words of teaching text per section; the map's `concepts` and `known` complete (make_pack.py checks it).
- Every source detail is taught **and** tested; nothing invented; obvious source errors corrected and noted.
- ADHD-friendly throughout: short paragraphs, one idea per block, examples, think-first reveals.
- Every type and focus tag that fits ≥ 3 times per chapter, the difficulty and `think` mix, every learnable in ≥ 2 types (make_pack.py checks it).
- Pictures: only those that teach, from all three places, each verified, licensed, sharp, ≥ 3 exercises each, each
  explained in detail right after it (Q7b); `img_sequence` rarely on a diagram whose arrows show the order (Q5c).
- **Every picture exercise is decided by its picture** (Q5d): each answer names its cue (`cues`), every picture with
  placement exercises its `layout`, every graph its `axes`; never names dragged onto boxes placed to fit, never numbered
  steps whose flow is not drawn. The picture quotas stay: a picture that cannot carry them gets new pictures drawn for
  one point, or variants (`svgkit.derive`, the original unchanged). Every picture exercise solved from
  `scripts/visual_render.js` and recorded in `review/chNN.json` `visual`.
- No exercise tests or points at a lesson's example; an example it needs is written out in it (Q5b).
- Q1–Q8: no exercise or theory points at a source; every source question is an exercise, solved twice; the map is
  exhaustive; difficulty, `think` and paradigm mix as above; blind solve and review done (`review/chNN.json`).
- Every file the user gave is in the package (or all of its parts), each its own source, cited by the chapters that use it.
- The pack builds with zero errors; tell the user the counts (chapters, exercises, visual, pictures, source files).
