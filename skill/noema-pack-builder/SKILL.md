---
name: noema-pack-builder
description: Turn study sources (PDFs, notes, slides, images, links) into a noema-lite subject pack — structured theory, debugging playbooks, flashcards and many interactive exercises, including picture exercises — and save it to the user's noema-lite account. Use whenever the user wants to create, extend or update a noema-lite subject or "study pack".
---

# noema-pack-builder

You turn the user's sources into a **noema-lite subject package** (`<id>.noema.zip`): the pack (the course —
click-to-reveal theory, a Socratic tutor, 26 exercise types (7 of them on pictures, 6 for critical thinking, 1 inside an interactive activity), spaced repetition) **plus the
original source files** (every PDF, document, slide deck the user gave you — exactly in the form you used them, so
each part of a split PDF is its own file). The noema-lite app (https://noema-lite.netlify.app) imports it and the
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
- **Claude Code with the plugin**: `--handoff subagents` — no stops; `next` names the subagent (`noema-lite:<role>`) whose
  model the plugin pins; hand it that step.
- One model throughout (or the learner says not to stop): `--handoff off`.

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

## 3. Pictures — only those that teach (VISUAL.md §5–6)
**A picture earns its place only if it teaches something the text alone cannot** (where things are, what they look like,
how they connect, how a quantity behaves). No picture is better than a decorative or weak one; never add one to meet a
count. Look in all three places below, keep only the valuable ones:
1. **From the sources**: `python3 scripts/extract_images.py scan SOURCE.pdf work/_scan` → open
   `work/_scan/index.html` / the images and keep **only the figures, photos, charts and diagrams with teaching value**
   (not every one: skip logos, decoration, duplicates and figures the text already says fully).
   Vector diagrams appear only in the page renders: crop them with
   `python3 scripts/extract_images.py crop SOURCE.pdf PAGE X Y W H work/<id>/media/<name>.png` (percent of the page).
   Register them in `media/media.json` with `"origin": "source"`.
2. **From the web — even if the sources have pictures**: search WIDELY for the best, information-rich **photographs
   and diagrams** that add what the text lacks (anatomy plates, micrographs, real apparatus, labelled diagrams, maps,
   real software screens…). The packs are for the learner's **personal study**: any site and any licence is fine as long
   as the source is recorded (page url, credit, licence if known); non-open ones are flagged "restricted" and the app
   warns before sharing. Do not limit yourself to open collections — pick the clearest, best-labelled picture.
   * Search: `python3 scripts/find_images.py "what it shows" [--sources bing,duckduckgo,commons,openverse,nasa,inaturalist,wellcome,artic]`
     (Bing + DuckDuckGo Images = the whole web, what a Google image search shows too) — or, with the connector,
     `noema_image_search`; plus web search for textbook / publisher figure pages, university lecture pages, open-access
     articles (their figures), encyclopedias and specialist sites.
   * Download: `python3 scripts/fetch_image.py work/<id> <media-id> <image url OR the page> --alt "…" [--license … --author … --page …] [--crop X,Y,W,H]`
     — pages are resolved to their main picture; Wikimedia/Wikipedia file pages (any language, `#/media/File:…`, thumbnails)
     to the file, with author + licence filled in. **Never web-fetch a Commons/Wikipedia file page to get the picture.**
   * If your sandbox cannot reach a site (the script says so), call the connector's `noema_image_fetch` with the url: it
     shows you the picture, gives its size and a ready `"fetch": "app"` media.json entry (no file — the app downloads it).
   **Open every picture and check it**: correct, relevant, sharp (≥ 800 px), labels agree with the sources, and it
   teaches something. Only if no way works, say so and continue with kinds 1 and 3.
3. **Drawings and function graphs**: redraw the sources' diagrams and flows, and plot functions
   (rates, kinetics, distributions, any f(x)) with `scripts/svgkit.py` (`Diagram`, `Plot`); it writes
   the SVG **and** its regions, so clickable parts always line up. Save with `d.save(media_dir, id, alt=…)`
   and `svgkit.write_registry(media_dir, [items])`.
4. For every raster picture add `regions` (the named parts, in pixel coordinates) — draw them over
   the picture with Pillow and look at the result before using them.

**Every picture gets ≥ 3 exercises of ≥ 2 visual types** + a `figure` block, explained in detail right after it (Q7b), in the section that teaches it; a chapter
with pictures has every picture exercise type that fits it ≥ 3 times (step 4). A chapter without a picture that teaches has none.

## 3a. Interactive activities — mandatory: a MINIGAME in every chapter, many varied others (flow step `activities`; INTERACTIVE.md)
**Activities are not optional.** Every chapter has at least one **educational minigame, not sliders feeding a plot**; a chapter
where no game would teach anything says why in `map.noGame` (a real reason). Its other activities run on the engine that fits each
idea best (an explorer where reading the plot is the skill, Python, H5P, the circuit bench…), varied, well made and many: ≥ 2 per
chapter and one per 3 sections (rule `pack.games`, Q10 of CONTENT_SPEC.md; make_pack.py and every upload refuse a pack that fails it;
INTERACTIVE_AUTHORING.md "Every activity is a minigame"). A minigame is:
- a small game in a **2D or 3D world** (an `html-app@1` mini-app with `"game": {"goal", "teaches", "play", "world", "levels"}`;
  start from `--from newton-cannon`) whose things **act on their own** — they move, fall, grow, spread, collide, decay — by the model
  of an **engine of the library** it lists in `"engines"` and calls with `noema.engine` (run it at the learner's move for the whole
  stretch that follows; animate the samples with `requestAnimationFrame`);
- the learner **acts in the world itself** (aim, launch, build, connect, route, steer, place, sort, treat, argue, schedule, probe…:
  drag, tap, keys; the same moves from the keyboard and a small number panel for screen readers) — never only a slider;
- a **goal** in the world, **feedback** in the world plus a line that says what happened (never the answer), **levels** from the
  section's idea alone to the hardest case, each using only what the theory taught by then (Q0), and a **score** it reports
  (`noema.result`): a theory block to play and a `sim` exercise (`grade: {"mode": "reported"}`, `task.params` picks the level);
- one in every chapter at least (or `map.noGame` says why); there is no share of games to reach — the other activities are the
  engine that fits each idea best;
- no engine models the world → `noema_request_engine` (what it must compute, inputs, outputs, sources), and build the game on the
  closest engine meanwhile;
- build it on the **game kits** (`"kits"`, references/INTERACTIVE_GAMEKIT.md): `game` (NoemaGame: loop, input, theme colours, levels,
  score), `physics2d` (planck.js: things that push, fall, swing, collide), `three` + `physics3d` (a 3D world; Jolt Physics, cannon-es
  where Jolt cannot start; a 2D view where WebGL is missing) — start from `--from balance-beam` (2D physics) or `--from block-tower` (3D);
- a **3D model** (an organ, a machine part, a molecule) only when the game needs a real-looking object (shapes built in code
  otherwise): `python3 scripts/model_new.py work/<id> <activity-id> <key> recipe.py --what "…"` makes it in Blender as a DRAFT and draws
  it (`models/<key>.v<N>/sheet.png`). **You MUST show the learner that sheet and say what the model is (parts, sizes, what moves, the
  source you checked it against), then STOP and wait for their answer.** Every change they ask for is a new run (version N+1): tell
  them "version N+1 is ready for review" with its new pictures. Only on their explicit yes to version N:
  `python3 scripts/model_approve.py work/<id> <activity-id> <key> N`. make_pack.py and the app refuse a model that is not approved
  in exactly its current version — never approve one yourself, never on a guess of what the learner wants.

**And every pack — every Roadmap node on its own — uses a heterogeneous mix of engines, each chosen as the best fit for its idea**
(rule `pack.engines`, Q9 of CONTENT_SPEC.md; make_pack.py and every upload refuse a pack that fails it):
1. **First read the FULL list of engines** — references/ENGINES_CATALOGUE.md (every engine and runtime — the library, the circuit,
   thermal, pid, rf and twin engines, Python, H5P, mini-apps, WASM, outside pages — each in its chapter's own words) and
   references/INTERACTIVE_LIBRARY.md, then the whole chapter of every engine you consider for an idea (its section of
   references/LIBRARY_ENGINES.md, or its references/INTERACTIVE_*.md) — and `python3 scripts/audit.py work/<id>`, which names the library engines that fit each chapter.
2. **For each idea where playing teaches, pick the engine that models that idea best** (a process over time → ode or des, chance →
   prob, a network → graph, a shape → geom, inheritance → genetics, events in time → timeline, a place → map, an argument → logic,
   rhetoric, philo or law, a diagnosis → clinic or med, a crowd → agents, a field → field…), never the familiar one out of habit.
   Plan the pack's games across its chapters before writing.
3. **Spread the uses**: each interactive block and each `sim` exercise is one use of every kind of engine its activity runs on;
   ≥ 5 kinds (the floor, not the target: aim for 8 or more, one per idea whose best engine differs), no kind over 35 % of the uses, the uses spread over ≥ 4 kinds in effect (1 / Σ share²). One engine almost everywhere
   plus four token uses is refused. A kind is a `sim-spec@1` engine, an engine a mini-app or a part uses, `wasm-module@1`, or a
   runtime with no engine of its own (a mini-app without engines, `py-module@1`, `h5p@1`, `external-embed@1`).
4. No engine fits an idea → `noema_request_engine`.

Each one goes where the learner learns by **playing**: a cause to feel, a trade-off to balance, a process to steer, a fault to hunt,
a decision with consequences. Never for a fact or a static diagram.
```bash
python3 scripts/activity_new.py work/<id> <activity-id> --from newton-cannon   # A MINIGAME (also the default without --from): a canvas world on ode@1, drag to aim and fire, 3 levels, a number panel, tests.json — change the world, the engine's model, the levels
python3 scripts/activity_new.py work/<id> <activity-id> --from cheapest-route  # a minigame on graph@1 (an SVG map, a route to choose)
python3 scripts/activity_new.py work/<id> <activity-id> --from balance-beam    # a minigame on the game kits: NoemaGame + 2D physics (planck.js), drag blocks onto a lever
python3 scripts/activity_new.py work/<id> <activity-id> --from block-tower     # a 3D minigame: three.js + 3D physics (Jolt, cannon-es fallback), a 2D side view without WebGL
python3 scripts/activity_new.py work/<id> <activity-id> --runtime sim-spec@1   # rarely, an explorer (rc-lowpass): spec.json, strings, tests.json, a fallback picture — only where reading the plot itself is the skill
python3 scripts/activity_new.py work/<id> <activity-id> --from rc-transient     # a circuit (circuit-mna@1): a netlist, R and C on sliders, a scope trace
python3 scripts/activity_new.py work/<id> <activity-id> --from led-bench        # a fault-finding bench: a hidden fault, multimeter/scope/logic, a diagnosis graded by checks
python3 scripts/activity_new.py work/<id> <activity-id> --from py-filter        # Python (py-module@1, numpy): main.py step() feeds a spec's controls and plots — only when numbers need real numerics (17–37 MB download, website only)
python3 scripts/activity_new.py work/<id> <activity-id> --from heatsink        # or pid-tune, lora-link, sensor-node: heat (thermal@1), a control loop (pid@1), a radio link (rf@1), an IoT node twin (twin@1)
python3 scripts/activity_new.py work/<id> <activity-id> --from wasm-oscillator # rarely: a spec whose model is a WebAssembly module (wasm-module@1); activity_lint checks the module
python3 scripts/activity_new.py work/<id> <activity-id> --from alias-lab   # an older plain mini-app (sliders, no game): only as a starting point for code, never as the finished activity
python3 scripts/activity_new.py work/<id> <activity-id> --runtime h5p@1 --from item.h5p   # an existing H5P package (drag and drop, blanks…), unchanged; translate its content.json
python3 scripts/activity_lint.py work/<id>                 # the same rules as make_pack.py (also what an H5P package, a WebAssembly module or an outside page may be)
python3 scripts/activity_test.py work/<id>                 # in a real browser with the app's runtime: every language, tests.json cases (right AND tempting wrong)
python3 scripts/activity_preview.py work/<id> <activity-id>  # light, dark, 360 px, fallback screenshots: look at each one
```
Use it as a theory block `{"t": "interactive", "activity": "<id>"}` (explained in detail right after it) and/or a `sim` exercise
(`task.params`; `grade: {"mode": "checks", "checks": [{"expr": "err <= tol", "label": "checkFc"}]}` on a sim-spec — the app checks
the values itself, also on Python's outputs — or `{"mode": "reported"}` on a mini-app or an H5P item (the score H5P reports); hints that lead to the idea, never the answer; add `"sim"` to the map's
`fits.types`; a bench is graded on `correct` and `measurements`, its fault set by `task.params.fault` — INTERACTIVE_AUTHORING.md
"A good fault-finding bench"). Every word from the string tables (a spec names keys; a mini-app calls `noema.t(key)`), one table per language of
the pack (an H5P item instead: `activities/<id>/content.<locale>.json`, its content.json translated, one per language of the pack;
its `item.h5p` travels beside the pack and `noema_finish_upload` asks for it — INTERACTIVE_AUTHORING.md "When to use H5P"); a
fallback picture + text that teaches the same An outside page (`external-embed@1`: PhET, GeoGebra, Desmos — only
the providers in `scripts/embed_allow.json` with status allowed; `activity_lint.py` checks the URL) goes only in a theory block, never a
`sim`; the theory must stand without it (it is off unless the site enables it, and needs the network) — INTERACTIVE_EMBED.md.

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

## 3c. Knowledge map — before writing each chapter (CONTENT_SPEC "Quality rules Q0–Q11")
For every chapter, before any theory or exercise, write `work/<id>/map/chNN.json` (format in CONTENT_SPEC):
0. **The concept ladder (Q0) first.** `concepts`: every concept the chapter introduces, in the order it will teach them,
   each with `terms` (every word, unit and symbol the learner will meet: `["current", "ampere"]`, `units: ["A"]`,
   `symbols: ["I"]`; a trailing `*` is a stem for inflected languages, `ρεύμα*`), `in` (the section that introduces
   it), `def` (its definition) and `needs` (the concepts it is built on — each must come earlier). `known`: every
   concept the chapter uses without introducing it, `from` an earlier chapter (`ch02`), an earlier Roadmap step
   (`@circuits_from_first_principles`, from `noema_roadmap_map`) or `everyday` — and nothing the learner has not met. A
   quantity comes before its unit, a unit before the battery label that uses it. The sections follow the ladder: one
   section per idea, ≤ 3 new concepts each.
1. `points`: **every** knowledge point and concept of the chapter's pages — exhaustive, never a selection — each with
   its `level` (foundation / core / advanced), `cite`, and categories (`cats`: pitfall, confusable, falsefriend, detail,
   sequence, multipart, nomenclature, acronym, formula, edge, recent, hard-understand, hard-remember — one pass per
   category; `with` for the other side of a confusable pair). A point an earlier step of the Roadmap already taught gets
   `taughtIn` and is not taught again.
2. `learnables`: what the learner must be able to do, each grouping points (`kp`), ordered foundation → advanced.
3. `fits` / `unfit`: every exercise type, focus tag and paradigm (`mode`) either fits the chapter or has a reason why not.
4. `sourceQuestions`: **every exercise / question / problem / worked example of the sources, none left out**, full
   text. `answerFrom: "source"` when the source solves it: take its result as correct (no second check) but rewrite the
   explanation in your own words, more detailed, insightful and explanatory. `answerFrom: "claude"` when it does not:
   solve it twice, independently, compare, and say how in `check`. **Never leave a source exercise out to meet a quota**
   (see "Quotas without dropping source exercises" below).
5. Plan the facades: each learnable becomes several exercises of different types (the same idea as mcq, tf, calc,
   cloze…). About 300 exercises per chapter is a mild target, never a cap.
   The critical-thinking types make the deeper facades: `flaw` (the wrong line of a worked solution + why), `case`
   (one situation, 2–4 parts), `predict` (commit, then `outcome`), `tree` (decision tree), `inquiry` (which test tells
   the most, `scores` 0–3) and `debate` (any side, then its strongest objection). Schemas: CONTENT_SPEC.md "Types".

## 4. Write the chapters
> **Q0 before everything** (above): each section introduces only its rung of the ladder, after what it needs, says its one
> idea in `focus`, and teaches it in depth (≥ 400 words in short blocks, the term in **bold** where it is defined or in a
> `terms` block, a `reveal`). Each exercise and card sits in a section and uses only what that section and the earlier
> ones taught — check the question, every option, the explanation and the answer unit. A summary table shows only
> quantities already taught. Read each section back as a learner who knows only the earlier sections.

> **ADHD-friendly first — it shapes everything you write** (CONTENT_SPEC.md rule 0): 1–3 short sentences per paragraph,
> one idea per block, a concrete example or analogy for every abstract idea, lists and tables over prose, a `reveal`
> "think first" before the key point, a `hook` per section, short question stems, no block over ~60 words.

**Every chapter, checked by `make_pack.py` (the rules in `references/CONTENT_SPEC.md` and `references/PIPELINES.md` §4): every
exercise type and focus tag that fits the chapter ≥ 3 times** (its map's `fits`; every other value has a reason in
`unfit`; `spotbug write` need code, `calc` math, the picture types a picture), every paradigm that fits ≥ 2 times,
**difficulty ≈ 20 / 25 / 55 %, recall ≤ 25 %, apply or higher ≥ 40 %**, every learnable ≥ 2 exercises in ≥ 2 types.
Sizes are only a guide, never a target. Plan the exercises as a grid (learnables × types) before writing them.

**Honest difficulty and exam traps (CONTENT_SPEC Q4–Q4c, 2026-12-18) — the mix stays, every label is earned.**
- Difficulty is the reasoning **beyond the lesson text**, not the format: 1 = the answer stands in the lesson almost word
  for word; 2 = one step beyond it; 3 = two or more steps or transfer to an unseen situation, named in
  `"beyond": ["step 1", "step 2"]`. Reach the 20 / 25 / 55 % mix by writing exercises that really are harder, never by
  raising a label.
- A `predict`, `case` or `scenario` whose answer is a sentence of the lesson is difficulty 1. Before you rate an exercise,
  find the sentence of the lesson that answers it: if there is one, it is 1 (`exercise.restates` checks it by word stems).
- `exam` (shown as "🎓 exam trap") only for a distractor built on a **documented misconception** the lesson does not
  already answer word for word, with `"trap": {"option": i, "misconception": "…", "evidence": "…"}`. A warning the lesson
  itself gives is a `pitfall`. The ≥ 3 `exam` exercises of a chapter are each such a trap: research the field's documented
  misconceptions (studies, examiners' reports, textbooks' common-error lists) to find them.

**A cloze whose blanks may come in any order says so.** When several blanks of a `cloze` are right in any order (the parts
of a sum, the members of a list: `nucleotide = [[sugar]] + [[base]] + [[phosphate]]`), list them in
`"anyOrder": [[0, 1, 2]]` — 0-based blank indices in the order of the text, ≥ 2 a group, as many groups as the text needs,
no blank in two. Without it the learner who writes them in another order is marked wrong. Read every cloze back and ask:
could these blanks be swapped and still be right? `make_pack.py` checks the groups (CONTENT_SPEC.md "Types").

**Quotas without dropping source exercises.** Every source exercise stays in, so when they tip the mix (too much recall,
too easy, too few types, focus tags or paradigms), meet the quotas with two tricks:
1. **Add your own exercises on top** of the source ones, in the types, focus, difficulty and kinds of thinking that are
   short, until every quota holds.
2. **Lightly adjust some source exercises**: ask one as another type, focus or difficulty (an mcq asked as `calc` or
   `cloze`, a recall question asked as an apply or `case` exercise, an easy one taken one step further).

Guards: never drop a source exercise; an adjusted one keeps its substance (the same situation, data, code and idea) and
its answer, changes only a little (framing, type, one step more), and keeps its `cite.sq`; every `sourceQuestions` entry
keeps ≥ 1 exercise that is recognisably that exercise. Prefer adding over adjusting when a change would be more than small.

`work/<id>/chapters/chNN.json`, one per chapter, exactly as `CONTENT_SPEC.md` says: theory blocks
(short, concrete, one idea each), comparisons side by side, **all three kinds of table** (`kind`:
`compare` = a comparative matrix, `summary` = a table that categorises or sums up the concepts, `breakdown` = related
concepts broken down across columns of different parameters; CONTENT_SPEC.md Q2b), `ask` blocks and `debug` playbooks for
everything diagnostic, pitfalls, 20–50 flashcards, ≥ 5 exercises per section (every type several
times, ≥ 30 % tagged pitfall/debug/exam — every `exam` a real trap), explanations that teach why the right answer is right and
why the tempting one is wrong. Write chapters with Python scripts (json.dump) rather than by hand.
Keep a coverage checklist (`coverage/chNN.md`) and close every gap.
**Q1–Q8 apply to every line you write**: nothing points at a source (no "Q2", pages, "the source", source order) —
write the question or example out in full, lineage goes in `cite`; every exercise has `lr`, `think`, and where it fits a
`mode`; difficulty ≈ 20 / 25 / 55 %, each earned (`beyond` at 3), real exam traps (`trap`), recall ≤ 25 %, apply or higher ≥ 40 %, every fitting paradigm in ≥ 2 exercises;
every learnable and every categorised point ≥ 2 exercises of ≥ 2 types; `explain` ≥ 2 sentences and `why` on every mcq option.

**Exercises test the idea, not the lesson's example** (CONTENT_SPEC Q5b). Never ask about the specifics of a theory
example (its numbers, rows, outcome) as something to learn by heart, and never point at it ("the example above", "in the
lesson's example"). Every exercise is also shown on its own later (reviews, drills, the Mistakes gym), so when it uses an
example it **writes the example out in full** (data, code, table) and then asks a question that needs thinking about it.
Only an example that is an interesting case in itself (a famous incident, a classic counterexample) may be tested as
such. ✗ the bad case in Q5b: "Athens total_sales = ?" after a `groupBy("city")` cell, with neither code nor table in the
exercise, a trivial look-up that cannot be answered alone. ✓ the rows and the code in `q`, then "which city comes first,
and why can it change between runs?" (a tie at 200).

**Explain every picture** (Q7b): right after each `figure` and `diagram`, a `p` / `list` / `callout` says in detail what
it shows (parts, axes, symbols, arrows, colours), how to read it and what it teaches. A caption is never enough.

**`img_sequence` seldom on graph diagrams** (Q5c): a flowchart, pipeline, DAG or cycle already shows the order with its
arrows, so tapping its parts in order copies them. Use it where the order is not drawn (a photo, a map); on an arrow
diagram only rarely, when tracing teaches something (arrows hidden, a path to choose), with the reason in
`map.sequenceWhy[<media id>]`; otherwise ask about the diagram (what breaks without a step, which step a symptom points
to) and give `img_sequence` a reason in `unfit`.

## 4a. Videos and an explained animation in every chapter (mandatory — flow step `media`; `MEDIA_SCOUT.md`)
Follow **`MEDIA_SCOUT.md`** (the skill noema-media-scout, shipped here) for EVERY chapter, before the checks:
1. **Search for videos** that teach the chapter's hardest ideas (YouTube first, then Vimeo, open courseware, open media
   collections), check each candidate with `python3 scripts/media_scout.py oembed <url>`, keep only those that really help
   (watched first, correct, at the chapter's level, `start`/`end` on the part that teaches) with
   `python3 scripts/media_scout.py add work/<id> --id … --url … --title … --alt …`, and place them as
   `{"t": "media", "media": "<id>", "display": "frame" | "inline"}` blocks or an exercise's `"attach": ["<id>"]`.
2. **Always record the search** in `map/chNN.json` `mediaSearch` (`queries`, `verdict` `used` | `none`, `why`, `used`),
   even when nothing fits (rule `pack.mediaSearch`).
3. **At least one animation** where seeing it move teaches (`scripts/svgkit.py` `Anim` or `frames()`), as
   `{"t": "animation", "media": "<id>"}` followed **directly** by a `p` / `list` / `callout` of ≥ 200 characters explaining
   what moves, what to watch and what it shows (rule `pack.animations`).
`python3 scripts/media_scout.py audit work/<id>` must pass (`pipeline.py check work/<id> media` runs it). Format, kinds,
display and privacy: `references/MULTIMEDIA.md`.

## 4b. Solve blind, then review (mandatory — `review/chNN.json`)
1. Answer every exercise of the chapter **without looking at its key**; list each disagreement in `blind.mismatches`
   and fix the key or rewrite the exercise until it is unambiguous (`fixed: true`).
2. Review ≥ 15 learnables (all of them if fewer) in `rubric`: are their exercises self-contained, deep enough, with real
   distractors and teaching explanations? Rewrite what is not. If you can start a sub-agent, let one that has not read
   the sources do it.
3. **No answer leaks** (docs/ANSWER_LEAKS.md, CONTENT_SPEC Q8b): fix every `[leak.*]` issue of the checks, then run
   `python3 scripts/audit.py work/<id>` and rewrite the questions each flagged bot (⚠) wins — give the wrong options the
   same length, care and terms as the key — until no bot is flagged. Read the audit's suspects first with an options-only
   pass (can you pick the key without the question?), then the leak rubric; record it in `leaks` of `review/chNN.json`.
   This is mandatory: `make_pack.py` runs the upload's own check, bots included (`[leak.bots]`), and writes no package while
   a leak error stands — and the upload would refuse it the same way. Fix lines marked `UPLOAD WILL REFUSE` before uploading.

## 4c. Glossary, acronym appendix and ontology map — mandatory (flow step `glossary`; references/GLOSSARY.md, CONTENT_SPEC Q11)
After the chapters and their review, before the translations, write `work/<id>/glossary.json` and `work/<id>/ontology.json`.
**Fewer, better cards** (user rule 2026-12-17): one card per idea — an acronym and its spelled-out name, a singular and a
plural, two words for one concept are ONE card (the other words its `aliases`, every concept id in its `concepts`;
`[glossary.merge]` refuses two). **Not every capitalised string is a card** (user rule 2026-12-18, `[glossary.notword]`): the EXAMPLE sequences a text
shows (`GATC`, `CGCG`, `TTAGGG`, `GGGTTAGGGTTAGGG`, `5′-ATG-3′`, `Gly-Ala-Ser`) and bare numbers never go into the term list,
the maps' concepts or a terms block, and get no card and no research — that only spends credits. A sequence that has a NAME
and a use of its own gets its card under that name (TATA box, Shine-Dalgarno sequence, Kozak sequence, CpG island,
telomeric repeat), the sequence in its explanation; so does a specific gene or protein (`BRCA1`, `p53`: kind `term`).
Kind `acronym` only when the letters stand for words — say what each letter stands for; if none does, it is not one.
A **chemical compound** gets its card under the compound's NAME (sodium chloride, carbon dioxide), kind `term`, its formula
(`NaCl`, `CO2`) an alias, and the card teaches the compound: what it is, its structure, and a table of its key values
(molar mass, melting and boiling point, density, solubility…) from a reference (Wikipedia's chemical infobox, PubChem) in
its `refs`. A unit or a constant is a `symbol`; a Roman numeral (complex IV) or a code is no acronym.
**You write what needs research; a script writes the drills**: per card `short`, `explain`, `refs` in glossary.json and its
kit in `work/<id>/glossary.kit.json` (gist, wrongGists, does, wrongDoes, example, wrongExamples, nearTerms, cue, and for an
acronym wrongExpansions — `python3 scripts/glossary_drills.py --help`); then `python3 scripts/glossary_drills.py work/<id>
--write` builds ≥ 6 balanced drills per card and runs the leak checks; rewrite the kit field each NOTE or LEAK names and run
it again until it prints none (never hand-edit the drills). A translation: `translations/<locale>/glossary.kit.json` and
`--locale <locale>`. Then:
- **Two steps, two models.** Flow step `ontology` (Opus): the term list — one entry per idea with `id`, `kind`, `term`,
  `aliases`, `concepts`, the acronyms' `expansion` and `parts` — and the whole `ontology.json`; check it with
  `pipeline.py check work/<id> ontology`. Then (after the model handoff stop) flow step `glossary` (Sonnet): research and
  write every card's words and drills by the rules below; `pipeline.py check work/<id> glossary`.
- **a card for EVERY term, acronym and symbol the lessons use**: every `map.concepts` entry, every `map.known` one from an
  earlier step (`@id`), every terms-block term, every acronym of the text, every `subject.authoring.known` term the chapters
  use. Each card: `id`, `kind` (term · acronym · symbol), `term` (the whole word the learner reads — never a stem such as
  `πουριν*`), `aliases`, `short` (30–320 characters: what the drills test), `explain` (≥ 60 words: what it is, why it
  matters, how it works, real sizes or an example, what it is confused with), `category`, `concepts` (the map ids it stands
  for), `related`, `confusedWith [{id, why}]`, a `mnemonic` where one helps, **≥ 6 drills of its own** `[{q, a, options?,
  why}]` (built by `glossary_drills.py` from the kit) that test the card independently of the lesson — **at least half of them choices** with ≥ 3 options (the answer
  and plausible wrong ones), a typed answer of **at most 3 words**, each asking something different, and none that gives
  its answer away (the answer-leak checks of the lessons' exercises apply to them: never the answer in the question, no
  option twice, no "all of the above", the right option never the longest, the only careful one or a copy of the card) —
  and `refs [{title, url}]`;
- **reuse the cards the app's own glossary already has — FIRST, before writing any card** (references/GLOSSARY.md §3b):
  set subject.json `field` to the pack's field (an id from `noema_vault_fields_find`), then call `noema_glossary_lookup`
  with `items` = every term, acronym and symbol of the term list, each `{term, qid}` with the Wikidata item of its meaning
  when you know it (an item found is THE match: nothing else to read), and `subject_id`. A term without an item gets every
  meaning its word has, one line each (entry id, expansion, [field], short definition, uses), the one in this pack's field
  marked *likely*: read them for this pack and decide. Run the `curl` it gives (→ `work/<id>/glossary.lookup.json`), then
  `python3 scripts/glossary_shared.py work/<id>` (what it would copy) and `--write`: it takes the item's entry, the entry
  copied before and the likely meaning; any other word with meanings needs `--pick TERM=<entry id>` or `--skip TERM` (this
  pack writes its own card, which joins the glossary when the pack is saved; `--skip` a likely one that is another idea).
  Each copy is in this pack's language, keeps this pack's id and concepts, and gets a link `shared: {id, hash}` (the app
  keeps one memory per idea). Adapt a copy's words where this pack needs, keep the link; write only the cards still empty,
  each with its `wikidata` item when you know it. If the lookup finds nothing although older packs use these terms, call it
  with `action: "backfill"` (again with the cursor it gives, until done) and look up again;
- **research every term yourself, online — not only from the sources or the lesson.** A card TEACHES the concept whatever
  the lesson says of it (a lesson that only names a term still gets a card that explains it in full, like a good
  encyclopedia). Look each term up (web search: textbooks, review articles, encyclopedias, standards, the field's reference
  ontology and its definitions), write the card from that research, check it against the sources (say so where they
  disagree), and list where you read it in `refs` (≥ 1 that is not one of the pack's sources). Never "in this lesson" or
  "this chapter" in a card. With sub-agents, give each a batch of terms and this instruction;
- **every acronym expanded part by part**: `expansion` and `parts [{part, stands, what, ref}]` for every part; a part that is
  itself an acronym or a term gets its own card, linked with `ref` (CMG = Cdc45–MCM–GINS → cards for CMG, Cdc45, MCM, GINS);
- **ontology.json — a classification of the FIELD as its experts make it, never of the pack.** Chapters, units and lessons
  are how the pack teaches, not how the field is organised: none of them is ever a node (the app's per-chapter view shows
  each chapter's cards inside the field's own hierarchy). First find the reference ontology or classification of the domain
  and follow its classes, relations and definitions — OBO Foundry / Gene Ontology / Cell Ontology / ChEBI for biology,
  SNOMED CT or MeSH for medicine, ChEBI and IUPAC for chemistry, MSC for mathematics, ACM CCS for computing, FIBO or JEL
  for economics and finance, WordNet for language, CIDOC CRM or the Getty vocabularies for history and art, BFO / SKOS for
  anything else — or design one in that style where none fits (references/GLOSSARY.md §1). Then:
  - a `root` (the science or discipline) and the broader ideas as `nodes`, each with a genus–differentia `def`
    ("a *broader class* that *what sets it apart*", ≥ 8 words) and `synonyms` where the field has them;
  - **a branched hierarchy**: every card under the class it is a kind of (`is_a`), the whole it is part of (`part_of`), or
    what it is an example or member of (`instance_of`, `member_of`), up to the root; **≥ 3 levels** below the root
    (root → branches → classes → terms, subclasses where the field has them); **≤ 12 children** directly under one class
    (more: add the intermediate classes the field uses); no `is_a` circle; a term may have two parents;
  - **interconnected**: **≥ 5 kinds of relation** and cross-links beyond the hierarchy for **≥ half the cards** — `occurs_in`,
    `located_in`, `participates_in`, `has_input`, `has_output`, `precedes`, `requires`, `produces`, `catalyzes`,
    `regulates` / `positively_regulates` / `negatively_regulates`, `activates`, `inhibits`, `binds`, `implies`,
    `contrasts_with`… (the kinds this field needs; `related_to` only as a last resort; a part written from the part);
- then translate the cards with the chapters: `translations/<locale>/glossary.json` (same ids and order, the words only;
  `nodes [{id, label, def}]` for the broader ideas in that language).
`python3 scripts/pipeline.py check work/<id> glossary` lists every term without a card and every rule of the map's shape
(`[ontology.hierarchy|domain|relations]`, `[glossary.research]`), and fails while one stands; `make_pack.py` lists the same
lines as `UPLOAD WILL REFUSE`, and the upload refuses the pack until they are fixed.
- **An older step** (no glossary — the app then shows "no glossary yet" and derived cards — or a flat map whose terms sit
  under chapters): repair it like any refused pack (below: `noema_get_pack_url` → `unpack.py … --repair`), rewrite its
  `glossary.json` and `ontology.json` by these rules, translate them, `make_pack.py`, and upload it again with the same id.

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

## 6. Save it to the user's noema-lite account
Upload as usual. **Only if the upload fails** (an edge case: the network blocks it) does the flow go on without it, and
everything waiting goes up together at the end (below).
(Running inside the noema-lite app through the API? Then just copy the package `<id>.noema.zip` to `$OUTPUT_DIR` — the app imports it with its source files.)
- **With the noema-lite connector** (tools `noema_*` are available):
  1. `noema_start_upload(subject_id)` → run the returned `curl` command on `work/<id>/build/<id>.json`;
  2. `noema_finish_upload(subject_id)` → it checks the pack, then **asks for the source files** packaged in it:
     run the commands it returns (a `curl` per file — each part of a split PDF; a file over 45 MB comes as a `split`
     command plus one `curl` per part: no size limit), then call
     `noema_finish_upload` again. The subject is saved only when every packaged file is in the account (right size).
  3. Then each bridge with `noema_save_bridge` (see *Language help* below).
  Small packs (≤ 1.5 MB) can use `noema_save_pack` instead of step 1 (step 2's file uploads still apply).
  The subject appears in the user's noema-lite picker (cloud account) with its files — tell them.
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
- **The hosts** your sandbox must reach: the learner's storage `noema-api.4kq.net` (every download and upload
  link) and `noema-lite.netlify.app` (the connector, library packs, pictures) — docs/CLAUDE_CONNECTOR.md "Network". A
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
  them: *noema-lite → subject picker → 📥 Import subject pack* (choose the .zip — the source files come with it).

## 0c. Grow a Roadmap in parts (new material for a Roadmap that exists)
Courses are not known ahead: the learner brings the next lectures week by week. New material for a Roadmap that exists
(the same course or subject area, or the learner says *add this to my Roadmap* — the app's ⋮ → *Add a part with Claude*
message) **grows that Roadmap by a new part — never a second Roadmap** (flow 9: `pipeline.py detect --grow`).
1. `noema_roadmap_map(curriculum_id)`: every step in study order with its **`@id` — its permanent connection point** —
   its state, its chapters and the parts so far. Note what the map already teaches.
2. Read every new file (pages, outline), as in §0b.
3. `noema_extend_roadmap(curriculum_id, plan_json)` with only the NEW steps: `{ "part": "Week 5 — Thermodynamics",
   "summary": "…", "steps": [{ "ref": "n1", "title": "…", "role": "…", "prerequisites": ["@heat_and_work"],
   "files": ["week5/lecture9.pdf pp. 1–30"] }, { "ref": "n2", …, "prerequisites": ["n1"], "before": ["@exam_revision"] }],
   "files": [{ "path": "week5/lecture9.pdf", "pages": 30 }] }`. The one canonical way to name a connection: **`"@<step id>"`**
   — in `prerequisites` for what a new step builds on, in `before` for a step on the map (not prepared yet) that must come
   after it; plain refs (`n1`) name the part's own steps. A topic the map already has is linked, never added again; every
   part is joined to the map (`independent: true` only when it truly builds on nothing there). Fix every listed problem and
   send the whole part again. Nothing already prepared changes; the new steps are queued for you in study order.
4. Go on as in *Curricula* below: `noema_curriculum_task` hands you the chapter plans of the new steps, then each step. In
   each new step's knowledge map, points the map already teaches go to `taughtIn` (exhaustive, never re-taught).
5. Translate the new steps' titles and summaries with `noema_save_roadmap_translation` (the tool's answer lists them).
6. A missing link between two steps that are **already on the map** (e.g. the new material shows an older step builds on
   another): `noema_link_roadmap_steps(curriculum_id, links_json)` with `{ "links": [{ "from": "@prerequisite", "to":
   "@dependent", "why": "…" }], "remove": [{ "from": "@a", "to": "@b" }] }` (`remove` optional, for a wrong link). Prepared
   steps may be the `to` side: only the map changes (order, arrows), never a subject or the learner's progress.
7. **🪜 Levels.** A part may bring the next level (`"levels": "semester:3"` adds `s3` at the top; the ladder keeps its kind)
   and each new step its `"level"` (`noema_roadmap_map` lists the ladder and every step's level). When the levels of what is
   already there should change — the learner's syllabus moves a topic to another semester, a step spans two levels, two
   small steps of one level belong together, or a Roadmap without levels should get them — propose it with
   `noema_restructure_levels(curriculum_id, plan_json)`: `{ "why": "one or two sentences for the learner", "levels"?,
   "steps": [{ "step": "@id", "level": "s3" }], "chapters": [{ "step": "@id", "chapter": "c4", "level": "s3" }],
   "split": [{ "step": "@id", "parts": [{ "title": "…", "level": "s1", "chapters": ["c1", "c2"] }, { "title": "…", "level":
   "s2", "chapters": ["c3"] }] }], "merge": [{ "into": "@id", "steps": ["@other"] }], "links"?, "unlink"? }` — only what
   changes. It is a **proposal**: nothing changes until the learner (in a shared Roadmap its owner) approves it in the app;
   say so, and that `action: "status"` shows the decision. Ids are kept, so the learner's progress, translations and
   bridges follow the material; the learner's own subjects are never rewritten.

## Curricula: steps, maps and chapter plans (noema-lite connector)
A noema-lite **curriculum** is a map of steps; every step becomes a subject pack. When the learner asks you to work on one
(“prepare the next step of my curriculum…”, or the prompt *Work on my noema-lite curriculum*):
1. A new Roadmap from the learner's own material: `noema_create_roadmap` (§0b); new material for one that exists: a new part (§0c). `noema_curricula` shows what waits; `noema_curriculum_task(curriculum_id)` returns the next task as complete instructions.
2. **Map / chapter-plan tasks** (agents of the curriculum): think it through, then `noema_curriculum_submit(curriculum_id,
   task_id, result_json)` with ONE JSON object matching the task's schema. It is checked like the app's own agents — fix
   every listed problem and submit again. Then ask for the next task. A chapter-plan task for steps with the learner's
   files gives you their links: download them and READ the pages of each step before planning (`pdf_text.py`), so every
   chapter follows what those pages really contain and names its pages in `material`.
3. **Step tasks**: build ONE pack exactly as this skill describes, with the given `subject_id` (start_subject.py with that id),
   one chapter per planned chapter (same order and titles), from the learner's files when the task gives download links
   (`curl` them into `work/<id>/sources/`; when only some pages belong to the step, split those pages out) — otherwise
   researched from authoritative sources. Save it with `noema_start_upload` → `noema_finish_upload` (the learner's own
   files are recognised by their SHA-256 and not uploaded again). The step then appears ready on the learner's map.
   Only if the network blocks the upload: `pipeline.py defer` it, go on with its translations and bridges, and upload
   everything waiting together at the end (§6).
4. One step per chat unless the learner asked for more; after each saved step — or a step whose upload waits —
   `noema_curriculum_task` again if so, and retry every waiting upload together at the end (`pipeline.py pending work`).
Without the connector the learner gives you a step bundle (`TASK.md` + `files/` + this toolkit): follow TASK.md and hand
back `<subject_id>.noema.zip`.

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

## Updating an existing subject (additive only)
Get the current pack (`noema_get_pack_url`, or the package / file the user gives you), then
`python3 scripts/unpack.py PACK.noema.zip|PACK.json work` (a package gives back its source files too; from a .json
the existing sources keep the files the learner already has, and only NEW sources must bring theirs). **Never change or delete existing ids** (progress is keyed
by them). Add new chapters (next `chNN`) or `patches/*.json` with `appendBlocks` / `appendExercises`
(reserve a fresh id range, e.g. `chNN-e7NN`), register the new source in `sources.json` (its file in `work/<id>/sources/`), rebuild, save.

## Improving a lesson from a chat with the tutor (a request `lu…`)
The learner pressed *Use this chat in a lesson* in the app and pasted a message naming a request. With the connector:
`noema_lesson_update_task(request_id)` gives the chat (the turns the learner saw, their files), the chapter it is about and
the other chapters as they are, every language of the pack and the format `noema-lesson-update`; answer with
`noema_lesson_update_submit(request_id, update_json)`. Without the connector the message itself is the whole brief: answer
with ONLY the JSON, in one code block. The update is ADDITIVE and puts each piece in the chapter whose topic it is (one
entry of `parts` per chapter that gets something; usually the chapter of the chat, but what it says about a later or
earlier topic goes there, and never uses what a later chapter teaches): clearer explanations, examples, the misconceptions the learner hit, new exercises
(`lr`, `think`, `cite: {"src": "chat:<request id>"}`), cards, pitfalls and the knowledge-map entries they need, every text
in the pack's language and in each of its translations (same structure), bridge entries for new words. Every rule of the
pack still holds (Q0 first: a term is never used before the section that teaches it; one focus per section, ≤ 3 new
concepts; Q1–Q11 — a new term, symbol or acronym brings its glossary card with the op `glossary`; recall ≤ 25 %). A section already full or an addition that repeats the lesson is a `choice` for the
learner (options with their own ops, one `recommended`), never decided silently. Refused problems come back to fix; the
learner approves the result in the app (docs/LESSON_UPDATES.md).

## Translations — every pack in English, Greek, Russian, German and French (flow step `translate`)
A pack is written in one language (`subject.language`). **Every new pack also gets full translations into English, Greek,
Russian, German and French — each of them that is not its own language** (the learner's rule; the pack rules' `languages`,
`references/PIPELINES.md` §4b). A learner whose app speaks one of them sees it, everyone else sees the original with a
small language tag. Other languages only when the user asks. `pipeline.py check work/<id> translate` says which chapters
— and which names — are still missing. **Translate everything the learner sees of the pack**: the chapters (terms in
brackets too), its name and tagline, and in a Roadmap everything its step's panel shows.
- **Name and description (required for each translation)**: in `subject.json` add `"i18n": { "el": { "title": "…",
  "appTitle": "…", "description": "…", "hero": {…} } }` (also `searchExamples`, `tutor` — only fields the subject has).
  `make_pack.py` puts it in each translation file (`"subject"`), so `noema_save_translation` gives the pack's card, title
  and tagline in that language. Without it the card stays in the original language. Locale codes: `el ru fr de it es-ES pt-PT sq
  tr ar-EG hi ja zh-Hans zh-Hant en` or a bare language (`es`, `pt`).
- **Chapters**: `translations/<locale>/chNN.json` = the whole chapter (as built: base + patches) translated, with the
  SAME ids, sections, blocks, exercises, cards, playbooks, pitfalls and answers — only the words change. Translate
  naturally for learners of that language, keep `$…$` math and code unchanged. A chapter you do not translate stays in
  the original language. Updating a translated pack: add the new items to every translation too.
- `make_pack.py` validates both (same ids/structure/answers/code) and builds the pack with `"v": 3`; each translation is
  its own file, `build/<id>.tr.<locale>.json` (and `translations/<locale>.json` in the package). `noema_finish_upload`
  asks for each one with ready `curl` commands; `noema_save_translation` adds one later. `unpack.py` gives the
  translations back in `translations/`. Contract: `references/CONTENT_SPEC.md` → "Packs in several languages".
- **A step of a Roadmap**: the Roadmap is translated with its packs, into the same languages. With the pack's
  translations, translate the step's own words on the map — everything its panel shows: title, summary, learning goals
  (one per goal, same order), domains, and every chapter's title, teaching goals and coverage (by chapter ref) — and save
  them with `noema_save_roadmap_translation` (curriculum_id, locale, `{ "nodes": { "<step id>": { "title", "summary",
  "learningGoals": [...], "domains": [...], "chapters": { "<ref>": { "title", "goals": [...], "coverage": [...] } } } } }`). A new
  Roadmap (`noema_create_roadmap`) gets its title, goal and every step's title and summary translated right away.
  `noema_finish_upload` / `noema_save_translation` print the exact texts still untranslated.

## Language help — 文A bridges: every pair of en, el, ru, de, fr → en, el, ru, ar, de, fr (flow step `bridges`, after `translate`)
A bridge is one pair: the language the learner READS → their native language. The learner may read the pack's own
language or one of its translations, so every new pack gets **every pair**: from its own language into each of en, el, ru,
ar, de, fr other than it, AND from each translation into each of en, el, ru, ar, de, fr other than that translation's language
(an English pack: en→el/ru/ar/de/fr, el→en/ru/ar/de/fr, ru→en/el/ar/de/fr, de→en/el/ru/ar/fr, fr→en/el/ru/ar/de: 25 pairs), **everyday words included** (≥ 90 % of the content
words and ≥ 80 % of the everyday ones; `python3 scripts/bridge.py require <pack>` checks every pair). A translation's
bridges are made from **the translation's words**, so after it: the same steps with `--from <locale>` (files in
`bridges/from-<locale>/`; the translation is `translations/<locale>/` or `build/<id>.tr.<locale>.json` beside the pack, or
`--translation FILE`), saved with `noema_save_bridge(subject_id, native, source: "<locale>")`. Other languages when the
user asks.
For a learner who studies the pack in a language that is not their own ("my student is Russian, the pack is Greek"): a
**bridge** gives the pack's words, in the meaning they have IN the pack, in the learner's language. It is a sidecar; the
pack is not changed. Contract and rules: `references/BRIDGE.md` (or `noema_bridge_guide`).
1. Get the pack (`noema_get_pack_url`, or your own `work/<id>/build/<id>.json`) and make `bridges/` beside it.
2. `python3 scripts/bridge.py todo <pack.json> --chapters ch01` → the content words to cover, most frequent first.
3. Write `bridges/core.json`: content words only (never articles, prepositions, conjunctions, pronouns, auxiliaries),
   their forms, part of speech, band (1 everyday · 2 academic · 3 the field's term), senses as used in this pack (a
   `gloss` each), `keep` for names, `sections` key words. Per source language (BRIDGE.md §2.2): Greek and Russian — the
   lemma plus every inflected form the pack uses; Arabic — the word without clitics or article (`سلسلة`, never
   `السلسلة`; و ف ب ل ك ال are recognised by themselves), broken plurals as forms; German — the lemma (nouns capitalised as written) plus every form the pack uses, a
   compound as one entry (`Replikationsursprung`, form `Replikationsursprüngen`); French — the word without its elision
   (`hélicase`, never `l'hélicase`; l' d' qu' … are recognised by themselves), plurals and feminines as forms. Any pair
   works (en, el, ru, ar, de, fr into each other are tested).
3b. A word with two meanings in the pack: two senses, each with `cues` (words of the sentence that mean it), then
   `python3 scripts/bridge.py senses <pack.json> --word order` (every place and its sense) and
   `python3 scripts/bridge.py anchor <pack.json>` (anchors from the cues; write an anchor by hand where cues cannot tell).
3c. `python3 scripts/bridge.py terms <pack.json>` → the key words of every section ("Before you read") from the text;
   replace a list by hand where it misses what the section is about (yours are kept on the next run).
4. Write `bridges/<native>.json`: one translation per sense (the term the learner's own lectures would use, a plain
   explanation in brackets when needed), a 2–4 sentence preview per section, `"status": "draft"`.
5. `python3 scripts/bridge.py check <pack.json>` (0 errors) and `coverage`; chapter by chapter, complete each.
6. `python3 scripts/bridge.py build <pack.json> --native ru` (writes `bridges/<id>.ru.bridge.json` — one file per pair, so
   nothing is overwritten while the uploads wait for the end) → save it with
   `noema_save_bridge` (if the pack's upload is waiting, at the end with it, §6):
   call it with `subject_id` + `native` only, run the `curl` upload it returns (it names that file), then call it again
   (never paste a bridge into the call: they are 50–150 KB). Or the learner imports the file with 📥. Learners' *Report a mistake* notes come back in `noema_bridge_guide`.
7. Then each translation: steps 2–6 with `--from el` (`bridge.py todo <pack.json> --from el` …, `build … --from el --native
   ru` → `bridges/from-el/<id>.el.ru.bridge.json`, `noema_save_bridge` with `source` "el"). `bridge.py require <pack>` passes once every pair is in.
   The connector's prompt `language_help` runs these steps.

## Quality bar (check before saving)
- **Q0 first**: nothing is used before it is taught (theory, exercises, cards, units, acronyms); one focus per section,
  ≤ 3 new concepts; ≥ 400 words of teaching text per section; the map's `concepts` and `known` complete (make_pack.py checks it).
- Every source detail is taught **and** tested; nothing invented; obvious source errors corrected and noted.
- ADHD-friendly throughout: short paragraphs, one idea per block, examples, think-first reveals.
- Every type and focus tag that fits ≥ 3 times per chapter, the difficulty and `think` mix, every learnable in ≥ 2 types (make_pack.py checks it).
- Pictures: only those that teach, from all three places, each verified, licensed, sharp, ≥ 3 exercises each, each
  explained in detail right after it (Q7b); `img_sequence` rarely on a diagram whose arrows show the order (Q5c).
- No exercise tests or points at a lesson's example; an example it needs is written out in it (Q5b).
- Q1–Q8: no exercise or theory points at a source; every source question is an exercise, solved twice; the map is
  exhaustive; difficulty, `think` and paradigm mix as above; blind solve and review done (`review/chNN.json`).
- Every file the user gave is in the package (or all of its parts), each its own source, cited by the chapters that use it.
- The pack builds with zero errors; tell the user the counts (chapters, exercises, visual, pictures, source files).
