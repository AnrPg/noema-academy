# Handoff — glossary, acronym appendix, term drills and ontology map

Branch: `claude/project-thread-4khtsz` (paused 2026-12-16 at the owner's request; resumed and finished the same day: items 1–7
of §4 are done and a pull request into `main` is open; item 8, the backfill, is the owner's call after the merge).

## 1. What the owner asked (the goal)

The owner (GitHub `AnrPg`) wrote, in short:

1. **Every curriculum (every subject pack, so every Roadmap step) must have a glossary** of the terms each lesson deals with
   **and a separate section where every acronym is expanded and explained** — vital for chemistry, biology, genetics,
   physics, medicine, economics, maths.
2. **A strict rule, enforced both by the deterministic quality checks and by the skills / MCP (connector) tools**: every
   acronym and term mentioned in a lesson is in the glossary / acronym appendix.
3. **UI**: at the start of each lesson a new **button that shows the list of its terms/acronyms**; **the first occurrence of
   each term in the lesson is a hyperlink to its glossary card, and hovering it shows that card in a scrollable popover**.
4. **The quality checks must ensure there are exercises/activities to learn the terms and acronyms by heart, as concepts,
   independently from the lesson.** The owner learns by testing: they want to **choose specific terms and be bombarded with
   test questions until mastered** (errors shrink over time).
5. **Every curriculum also has a map of its ontology** (may be broader than the pack, covering its science domain, but focused
   on what the pack deals with), **viewable in several ways** (compact, graph, …).

The motivating case: in the owner's Roadmap "DNA replication (advanced)", node 1 names **CMG** and later says it comes from
**Cdc45-MCM-GINS** without explaining any of them. A card must explain CMG, each of its letters, and give Cdc45, MCM and GINS
their own cards. (That Roadmap lives in the owner's cloud account, not in this repo; it is NOT backfilled yet — see §4.)

Read first if you are new: `README.md` (layout, commands), `tools/CONTENT_SPEC.md` (the pack contract, quality rules Q0–Q10),
`docs/PIPELINES.md`, `src/features/content/domain/rules.ts` (THE rule set), `src/features/content/domain/pack.ts` (checkPack).

## 2. Design (as built)

**Data** (new schema `src/contracts/schemas/noema.glossary.v1.schema.json`; referenced from `noema.pack.v3` as `pack.glossary`
and `pack.ontology`, and from `noema.translation.v1` as `glossary`):

- `glossary.json` in a subject folder → `pack.glossary = { entries: [card] }`. A card: `id`, `kind` (term · acronym · symbol),
  `term`, `aliases`, `short` (summary the drills test, 30–320 chars), `explain` (≥ 60 words, Markdown), `category`,
  `concepts` (ids of map.concepts / map.known it stands for), `related`, `confusedWith [{id, why}]`, `mnemonic`,
  `drills [{q, a, options?, why}]` (≥ 3), `domain` (a broader field idea). An acronym also has `expansion` and
  `parts [{part, stands, what, ref}]`.
- `ontology.json` → `pack.ontology = { root?, nodes: [{id,label,kind?,note?}], relations: [{from, rel, to, note?}] }`. Every card
  is a node by its own id; `nodes` holds only the broader ideas. Relation kinds: `RELATIONS` in `glossary_model.ts`
  (is_a, part_of, instance_of, member_of are the outline's tree; plus located_in, precedes, causes, produces, … related_to).
- A translation file may carry `glossary: {entries: [{id, term?, short, explain, parts?, drills?, …}]}` (same ids/order).
- A pack WITHOUT a glossary (all existing packs, Gemini-made packs) gets one **derived in the app** from its knowledge maps
  (`deriveGlossary`: map.concepts + defs, map.known not "everyday", terms blocks; ontology = chapters + `needs`).

**Rule `pack.glossary`** (`QUALITY.glossary` in `rules.ts`, `since: 2026-12-16T14:00:00Z`): errors for packs built since then
through the connector (`requireQuality`) or made by Claude/Gemini; warnings otherwise. Only runs for packs with
`subject.authoring.rules >= 2`. Sub-checks (each message starts `[pack.glossary] [<check>]`), in `glossary.ts`:
`glossary.present`, `glossary.cards`, `glossary.coverage` (every map.concepts, every map.known whose `from` is `@step`, every
terms-block term, every acronym the text uses — detected like Q0's `concept.undeclared` — and every `subject.authoring.known`
term the chapter uses), `glossary.acronyms` (expansion + parts; an acronym inside the expansion/parts, e.g. MCM, GINS, needs its
own card), `glossary.drills` (≥ 3, no answer inside the question, answer among options), `ontology.map` (every card in a
relation, known relation kinds, endpoints exist, ≥ 2 broader nodes, one connected map). Translation check: `checkTrGlossary`
(`[glossary.translated]`, errors when `fresh`).

Side change: the roman-numeral filter of acronym detection was `^[IVXLCDM]+$`, which silently skipped **MCM, CD, DC, MD, CV**.
Now `ROMAN = /^X{0,3}(?:IX|IV|V?I{0,3})$/` (`termmatch.ts`), used by Q0 and the glossary. This makes Q0 stricter.

## 3. Done (all committed on the branch)

Content checks (pure TypeScript, `src/features/content/domain/`):
- `termmatch.ts` — term matching moved out of `gradual.ts` (fold, Greek endings, `termRe`) + `ROMAN`.
- `gradual.ts` — exports `chapterAcronyms(chapter, check)` and `chapterText(chapter)` (shared `learnerTexts`/`acronymsIn`).
- `glossary_model.ts` — types, `RELATIONS`, `lexiconOf(pack, tr?)`, `deriveGlossary`, `translateEntries`, `firstIn`,
  `entriesIn`, `relationsOf`, `ontologyNodes`, `labelOf`.
- `glossary.ts` — `checkGlossary(pack)`, `checkTrGlossary(t, pack)`.
- `pack.ts` wires `checkGlossary` (after pack.games); `translation.ts` wires `checkTrGlossary`.
- `rules.ts` — `Quality.glossary` + `QUALITY.glossary` + a note.
- Tests: `glossary.test.ts` (incl. the CMG case) — all content tests pass.

Study app (`src/features/study/`):
- `domain/termdrill.ts` — question generator (define, name, spell, recall, expand, acronym, part, relation, own drills) and the
  `TermDrill` session (mastered after `need` right in a row, a miss → streak 0, need+1 (≤ 4), comes back 2–3 questions later;
  recognise first, recall as the streak grows), `typedOk` (fuzzy). Test: `termdrill.test.ts` (passes).
- `domain/ontology-layout.ts` — deterministic rings + force layout, `neighbourhood`.
- `ui/app.ts` — `app.lexicon`, `app.termPicks`, `termBox/termDue/termNew`; long-term memory = flashcard FSRS under key `gl:<id>`
  (event `card.reviewed`).
- `ui/host.ts` — `StudyHost.lexicon`; `engine/app/study.js` passes `Noema.pack.glossary/ontology` and `Noema.glossaryTr`;
  `engine/app/library.js` keeps a translation file's `glossary` and sets `Noema.glossaryTr`.
- `ui/glossary.ts` — card template, popover (hover/focus, first tap on touch, Esc, scrollable), `linkFirstUses` (first use per
  lesson becomes `a.glink`), terms button + sheet (acronyms first), `termIndex` (which sections use which card).
- `ui/screens/section.ts` (📖 button in the lesson head + links), `chapter.ts` (button + ⋮ entries), `home.ts` (row of buttons,
  menu entries, due badge).
- New screens/routes: `#/glossary[/<id>][?due=1]` (`screens/glossary.ts`), `#/termdrill` (`screens/termdrill.ts`, timed mode
  20 s), `#/ontology[/<id>][?view=outline|graph|relations|chapters]` (`screens/ontology.ts`). Routes in `route-table.ts` and
  `routes.ts` (`termdrill` is locked like other practice while a Roadmap step is locked).
- Styles: `src/features/study/ui/css/glossary.css`.
- i18n: 87 keys `engine.gl.* / engine.td.* / engine.onto.*` in `i18n/engine/en.arb`, drafts in `drafts/el|ru|fr.arb`,
  `engine.gl.kind_*` in `dynamic_keys.txt`. `node tools/i18n/check.js` → 0 errors.
- `npx tsc --noEmit` clean; eslint clean on src/features/study and src/features/content (at last run).

## 4. Pending (in order) — status 2026-12-16 evening

Done since the pause: (1) checked in Chromium at 1280 px and 360 px with `tests/fixtures/demo-physics` (which now has a
glossary.json, ontology.json and a French translation of the cards); fixed the drill's long-term result (FSRS 4/3/2/1 by
misses), the first tap on touch (it left the lesson), the terms sheet layout, the relation tables, the graph's start zoom on
phones, and the accessibility findings (tests/a11y.js now audits the glossary and the four views). (2) build tools:
`noema_lib.load_glossary`, build.py, make_pack.py, unpack.py, start_subject.py, new_subject.py. (3) the lesson update op
`glossary`. (4) the connector's instructions and tool texts, the pipeline step `glossary` (+ its check, and translate asks
the cards' translations), SKILL.md 4c, CONTENT_SPEC Q11, docs/GLOSSARY.md, README, PIPELINES.md. (6) npm run check, build.py,
tests/pipelines.py and the browser suites that touch packs. Still open: (5) the Gemini generator's own glossary step
(optional; its packs get the derived glossary), and (8) the backfill below.


1. **Verify in a real browser** (`npm run dev`, Playwright's preinstalled Chromium): add a small `glossary.json` +
   `ontology.json` to a test pack (or a fixture) and check the 📖 button, the links + popover (hover and touch), the glossary
   page, a full drill to the end, the four ontology views, RTL and phone width. Run the a11y suite (`npm run test:a11y`).
   Nothing has been seen rendered yet.
2. **Build tools** — `skill/noema-pack-builder/scripts/make_pack.py`: load `glossary.json` / `ontology.json` from the subject
   folder into the pack (and into `pack['version']`'s hash), and `translations/<locale>/glossary.json` into each translation file
   (`tools/noema_lib.py translation_file` gets a glossary argument). `unpack.py`: write them back out. `tools/build.py` (library
   packs) the same. `start_subject.py` / `tools/new_subject.py`: start empty `glossary.json` / `ontology.json`.
3. **Lesson updates** (`src/features/lesson-updates/domain/model.ts, apply.ts, brief.ts`, docs/LESSON_UPDATES.md): an update
   that adds a new term is checked with `checkPack(requireQuality)`, so for a pack built after the rule date it would be refused
   with no way to add a card. Add an op `{op: 'glossary', entries, nodes?, relations?, i18n?}` (new ids only, merged into
   pack.glossary / pack.ontology and each translation's glossary) + shape check + brief text + diff display.
4. **Connector / skill / docs** (the "strict rule in skills and MCP tools" part): add the rule to
   `src/connector/protocol.ts` INSTRUCTIONS, `tools/authoring_guide.ts`, `curriculum_task.ts`, `lesson_update_task.ts` /
   `_submit.ts` descriptions (and mirror them in `src/contracts/schemas/noema.mcp-tools.v1.schema.json` if a test compares —
   see commit 0fadb22 for how pack.games was threaded through); `tools/pipelines/*.json` + `steps.json` (a "glossary" step with
   its check); `skill/noema-pack-builder/SKILL.md` (a step: write glossary.json and ontology.json after the chapters, before
   translations; translate them); `tools/CONTENT_SPEC.md` new **Q11** + "Built pack" fields; `docs/PIPELINES.md`; a new
   `docs/GLOSSARY.md` (referenced from code comments already; must be written) and a line in `README.md`.
   Optionally `noema_quality_audit` (`domain/audit.ts`) reports glossary coverage.
5. **Gemini generator** (`engine/packgen.js`): packs it makes have no `authoring.rules`, so the rule does not run and the app
   shows the derived glossary. Optional follow-up: a Gemini step that writes glossary + ontology.
6. **Full checks**: `npm run check` (contracts, typecheck, lint, prettier, unit tests, migrate check), `python3 tools/build.py`
   (validates the library pack `library/subjects/databricks` — the stricter ROMAN filter may surface new Q0 warnings there;
   they must stay warnings), the relevant Playwright suites (`tests/*.js`, e.g. `node tests/deep.js`, pass `--trace off`).
7. **Commit, push, open the PR** (PR body must start with the two attribution lines the project requires; assign `AnrPg` and
   request their review), then tell the owner.
8. **Backfill** (after merge, owner's call): give the owner's existing Roadmap packs, starting with "DNA replication
   (advanced)", real glossaries via the connector (lesson-update op from item 3, or a rebuild).
