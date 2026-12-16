# Glossary, acronym appendix, term drills and the ontology map

Every pack (every Roadmap step) has a **glossary** of the terms its lessons use and a separate **acronym appendix** in which
every acronym is expanded and each of its parts explained, and a **map of its field** (the ontology) that places every term
among the broader ideas of the field. They matter most where the vocabulary is the subject: chemistry, biology, genetics,
physics, medicine, economics, mathematics. The rule is `pack.glossary`, quality rule **Q11** of `tools/CONTENT_SPEC.md`.

The case it was made for: a Roadmap step on DNA replication named **CMG** in its first node and later said it comes from
**Cdc45–MCM–GINS**, explaining none of them. Under Q11 the pack has a card for CMG with its expansion and every part, and
Cdc45, MCM and GINS each have their own card, linked from CMG's parts.

## 1. The files

A subject folder has two more files, next to `subject.json`:

```
glossary.json                          → pack.glossary   (src/contracts/schemas/noema.glossary.v1.schema.json)
ontology.json                          → pack.ontology   ($defs/ontology of the same schema)
translations/<locale>/glossary.json    → the translation file's "glossary" (same ids and order, the words only)
```

`tools/new_subject.py` and the skill's `start_subject.py` start them empty; `tools/build.py` (library packs), the skill's
`make_pack.py` and `unpack.py` carry them into the pack, its version hash and each translation file, and back out.

### A card (`glossary.json` → `entries[]`)

```json
{ "id": "cmg", "kind": "acronym", "term": "CMG", "aliases": ["CMG helicase"],
  "expansion": "Cdc45–MCM–GINS",
  "parts": [ { "part": "C", "stands": "Cdc45", "what": "…", "ref": "cdc45" },
             { "part": "M", "stands": "MCM", "ref": "mcm" },
             { "part": "G", "stands": "GINS", "ref": "gins" } ],
  "short": "The replicative helicase of eukaryotes: Cdc45, the MCM2–7 ring and GINS, assembled at origins in S phase.",
  "explain": "≥ 60 words of Markdown: what it is, why it matters, how it works, real sizes or an example, what it is confused with",
  "category": "Replisome", "concepts": ["cmg"], "related": ["origin"],
  "confusedWith": [ { "id": "mcm", "why": "MCM alone is loaded in G1 but does not unwind; CMG is the active helicase" } ],
  "mnemonic": "…",
  "drills": [ { "q": "…", "a": "…", "options": ["…"], "why": "…" } ] }
```

* `kind`: `term`, `acronym` or `symbol`. `short` is the summary the drills test (30–320 characters); `explain` the whole
  card. An acronym has its `expansion` and **every part** (`part`, `stands`, `what` — or `ref`, the part's own card). A part
  that is itself an acronym or a term needs its own card.
* `drills`: at least 3 questions of the card's own that test the card **independently of the lesson** (never the answer
  inside the question; a choice question has its answer among its options). The app makes many more from the cards.
* `concepts`: the ids of `map.concepts` / `map.known` the card stands for (else it is matched by its words).
* `domain: true` marks a card that is a broader idea of the field rather than a term of the lessons.

### The ontology (`ontology.json`)

```json
{ "root": "molecular-biology",
  "nodes": [ { "id": "molecular-biology", "label": "Molecular biology", "kind": "science" },
             { "id": "replisome", "label": "Replisome", "note": "the machine that copies DNA" } ],
  "relations": [ { "from": "cmg", "rel": "part_of", "to": "replisome" },
                 { "from": "mcm", "rel": "part_of", "to": "cmg" } ] }
```

Every card is a node by its own id; `nodes` holds only the broader ideas of the field (≥ 2: the science, its branch, the
classes its terms are kinds or parts of). The map may be broader than the pack, but stays focused on what the pack teaches.
Relation kinds (`RELATIONS`, `src/features/content/domain/glossary_model.ts`): `is_a`, `part_of`, `instance_of`, `member_of`
(these four draw the outline's tree), `located_in`, `precedes`, `causes`, `produces`, `consumes`, `requires`, `enables`,
`catalyzes`, `regulates`, `activates`, `inhibits`, `binds`, `loads`, `measures`, `unit_of`, `property_of`,
`contrasts_with`, `related_to`… Every card is in at least one relation and the map is one connected piece.

## 2. The rule (`pack.glossary`, Q11)

`checkGlossary` (`src/features/content/domain/glossary.ts`) runs inside `checkPack` for packs with `authoring.rules ≥ 2`.
Each message starts with its check:

| Check | What it asks |
|---|---|
| `[glossary.present]` | the pack has its glossary and its ontology |
| `[glossary.cards]` | unique ids, a kind, a term, `short` 30–320 characters, `explain` ≥ 60 words, links that exist |
| `[glossary.coverage]` | a card for every `map.concepts` entry, every `map.known` one from an earlier step (`@id`), every terms-block term, every acronym the text uses (found like Q0's `concept.undeclared`) and every `subject.authoring.known` term the chapters use |
| `[glossary.acronyms]` | an acronym's expansion and parts; an acronym inside the expansion or a part (MCM, GINS) has its own card |
| `[glossary.drills]` | ≥ 3 drills of its own, none with its answer in the question, a choice's answer among its options |
| `[ontology.map]` | every card in a relation, known relation kinds, ends that exist, ≥ 2 broader ideas, one connected map |

`checkTrGlossary` (`[glossary.translated]`) asks every card in each translation (short and explain at least, the same parts
and drills).

**Errors** for packs built since `QUALITY.glossary.since` (2026-12-16 14:00 UTC) through the connector (`requireQuality`:
`noema_finish_upload`, `noema_check_pack`, a lesson update) or made by Claude or Gemini; **warnings** for older packs and
learner-made ones. `make_pack.py` lists them as `UPLOAD WILL REFUSE` (like every pack rule but the answer leaks, which stop it), the
pipeline's `glossary` step fails on them, and the upload refuses the pack; `tools/build.py` makes them errors once a
library subject has its `glossary.json` (warnings before). The pipeline has a step `glossary` (after `review`, before
`translate`; `pipeline.py check <dir> glossary`), and `translate` asks `translations/<locale>/glossary.json` too.

Acronym detection skips roman numerals with `ROMAN = /^X{0,3}(?:IX|IV|V?I{0,3})$/` (`termmatch.ts`). The older filter
`^[IVXLCDM]+$` silently skipped real acronyms such as MCM, CD, DC, MD and CV; Q0 and the glossary share the new one.

## 3. Where Claude is told

The connector's instructions (`src/connector/protocol.ts`), the tool texts of `noema_authoring_guide`,
`noema_curriculum_task`, `noema_finish_upload`, `noema_lesson_update_task` and `noema_lesson_update_submit` (mirrored in
`src/contracts/schemas/noema.mcp-tools.v1.schema.json`), the pipeline step `glossary` (`tools/pipelines/steps.json`), the
skill's step 4c (`skill/noema-pack-builder/SKILL.md`), CONTENT_SPEC Q11 and this file (the skill's `references/GLOSSARY.md`).

A **lesson update** (docs/LESSON_UPDATES.md) that brings a new term brings its card: the op
`{"op": "glossary", "entries": [cards], "nodes": [...], "relations": [...], "i18n": {"<locale>": [cards translated]}}` adds
new cards only, grows the pack's glossary and ontology and each translation's glossary, and is listed in the review.

## 4. In the app

* **📖 terms button** at the start of every lesson and chapter: a sheet of the cards it uses, acronyms first, each opening
  to its whole card; *Drill these terms* starts a drill of them.
* **First use, linked**: the first occurrence of each card's term (or alias) in a lesson is a link to its card; hovering or
  focusing it shows the card in a scrollable popover; on a touch screen the first tap shows it, a second opens the card.
  Code, formulas and headings are never linked.
* **Glossary** (`#/glossary[/<id>]`): the acronym appendix and the terms, searchable, by chapter, *to drill* (due today)
  and *never drilled*; tick cards and drill them. Each card shows its five mastery dots.
* **Term drills** (`#/termdrill`): the cards picked, again and again until each is known — what a term is, which term a
  summary describes, how it is spelt, what an acronym and each of its letters stand for, where it sits in the field, and
  the card's own drills; choices first, typing as a card's streak grows (`src/features/study/domain/termdrill.ts`). A card is
  known after `need` right answers in a row (2 at first); a miss sets the streak to 0, asks one more (≤ 4) and
  brings the card back 2–3 questions later. ⏱️ timed mode: 20 s a question. At the end each card's result goes to its
  long-term memory (FSRS, key `gl:<id>`, event `card.reviewed`: 4 right every time, 3 right after extra questions, 2 one
  miss, 1 two or more), so the glossary shows when it is due again.
* **Ontology map** (`#/ontology[/<id>][?view=…]`) in four views: **outline** (the tree of kinds, parts, examples and
  members, the other relations beside each), **graph** (a force layout: zoom, pan, select a node to see its card and
  neighbourhood, focus on it), **relations** (every relation grouped by kind) and **by chapter** (the cards each chapter
  uses).
* A pack **without** a glossary (every pack made before the rule, Gemini-made packs) gets one derived in the app from its
  knowledge maps (`deriveGlossary`: `map.concepts` with their definitions, `map.known` that is not everyday life, terms
  blocks; the ontology from the chapters and the concepts' `needs`), so every feature above works on older packs too.
* A translation's `glossary` is shown when the app reads that language.

Code: `src/features/content/domain/{glossary,glossary_model,termmatch}.ts` (the rule and the model),
`src/features/study/domain/{termdrill,ontology-layout}.ts`, `src/features/study/ui/glossary.ts` and
`ui/screens/{glossary,termdrill,ontology}.ts`, styles `engine/src/38_glossary.css`. Tests: `glossary.test.ts`,
`termdrill.test.ts`, `src/features/lesson-updates/application/update.test.ts`, `tests/a11y.js` (the glossary and the four
views of the map on `tests/fixtures/demo-physics`, which has a glossary of its own).
