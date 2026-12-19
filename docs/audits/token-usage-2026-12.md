# Token audit, December 2026: where agents spend tokens they don't need to

Status: **Phase 1 (inventory and plan). No doc has been changed.** Phase 2 waits for the owner's approval of §5.

Generated companions (by `python3 tools/doc_directives.py`, never typed by hand):
- [`toc.md`](toc.md): the table of contents of every doc in scope, with size, tokens, who loads it and when, and the steps that name it.
- [`directives.json`](directives.json): the register. Each directive has a stable id, file and lines, a hash, its first 12 words, its topic, rule ids, dates and steps. The sentence itself stays in its doc.
- [`risky.md`](risky.md): the 30 riskiest directives, meaning short rules inside long paragraphs.
- [`directives_review.json`](directives_review.json): the review's corrections, given as ids only.

Tokens ≈ characters / 4. A "typical pack" here has about 10 chapters, about 150 glossary cards and 2 translations, built through flow 4 with handoff stops (4 model segments, so 4 chats).

## 1. What is read, and when (verified)

| When | What | Size |
|---|---|---|
| Every turn of a connector session | 55 tool descriptions (37.2k chars), their input schemas (33.7k), server instructions (15.1k) | ≈ 21.5k tokens |
| Once per chat, when the skill triggers | `skill/noema-pack-builder/SKILL.md` | 79k chars ≈ 20k tokens |
| When the agent reads it | the skill's `references/` (1.46 MB). `LIBRARY_ENGINES.md` alone is 670k chars ≈ 168k tokens | up to ≈ 365k tokens |
| Per pipeline step | `pipeline.py next`: one step, about 300 chars, plus its `doc:` line | small |

The per-step mechanism already exists and is cheap. The cost comes from three places. The skill tells the agent to read everything first (`SKILL.md:28` "Read both files before writing any content", and `SKILL.md:190` "First read the FULL list of engines"). A step's `doc` names a whole file, not a section. And with handoff stops each new chat starts over.

## 2. Ranked findings (tokens per typical pack)

| # | Where | What passes through the model today | How often | Cheaper pattern | Saving per pack |
|---|---|---|---|---|---|
| 1 | `SKILL.md:28-31`, `:190`; `protocol.ts` INSTRUCTIONS ("FIRST read the full list of engines") | CONTENT_SPEC + VISUAL + INTERACTIVE + AUTHORING + LIBRARY + **LIBRARY_ENGINES (168k)** + CIRCUIT + ENGINES + PYTHON + H5P ≈ **245k tokens** | each chat that follows the text, up to 4 per pack | a generated **engine catalogue** (one line per engine: what it models and when it fits, ≈ 2k tokens). `audit.py` already names the engines that fit each chapter. Read only the chosen engine's chapter, and only the doc section of the current step | **≈ 0.5–0.9M input tokens** |
| 2 | `src/connector/tools/authoring_guide.ts:36` | default `part` = `all`: workflow + content + visual + interactive = **1.12M chars ≈ 280k tokens** in one answer (`interactive` alone is 917k). The INSTRUCTIONS and the `create_subject` prompt tell the agent to call it with no part. Clients cut answers this big, so **rules are silently lost**, which is a correctness bug as well as a cost | per call, at least once per chat without the skill | default answer = an index of sections (id, title, size). Add `section` to fetch one section by id. The toolkit zip already gives the files in the sandbox | **≈ 250k+ per call** |
| 3 | `noema_save_translation` `translation_json` (≤ 1.5 MB inline), `save_bridge`, `save_pack`/`check_pack` `pack_json` | the agent writes the whole file a second time as tool **output**. A Databricks-size pack is 2.2 MB of chapters, so one translation is ≈ 400k tokens | per translation (2), per bridge | always use the upload URL that already exists (`curl` from the sandbox). Allow inline only below ~50 kB | **up to ≈ 0.8M output tokens** when agents take the inline path |
| 4 | tool definitions + INSTRUCTIONS | ≈ 21.5k tokens on every turn | every turn (≈ 100–300 per pack; cached, but they fill the context) | description = purpose + one pointer. The how-to goes into the tool's own answer or the step. INSTRUCTIONS become a short router | ≈ 12k × turns (≈ 1–3M, mostly cache reads) |
| 5 | `SKILL.md` (20k) loaded again in every handoff chat | 4 × 20k | per chat | `SKILL.md` as a router (≈ 4k): the flow, the hard rules, where each step's doc is | ≈ 64k |
| 6 | `steps.json` `doc` names whole files (`references/CONTENT_SPEC.md` for `map` and `write`, per chapter) | 20k per chapter step, for each subagent | per chapter (×10, ×2 steps) | the step names **sections** (`CONTENT_SPEC.md#q0`), and `pipeline.py next` prints that section's path and its rules card | ≈ 300k with subagents |
| 7 | `noema_check_pack` default `limit` 300 | up to 300 issue lines (≈ 15–60k chars) | per call | default 40, then counts per rule and "… N more" (upload refusals already use 60) | ≈ 10k per call |
| 8 | `tutor_profile`, every `tutor_session resume` | the whole tutor SKILL (20k chars ≈ 5k tokens) each time, even when the skill is installed | per resume | `rules: "full" / "card"` (default card: the seven rules + a pointer) | ≈ 5k per resume |
| 9 | `noema_bridge_guide` | `BRIDGE.md` (20k chars) + lists, every call | per bridge (≈ 10 per pack) | the guide once, then `list_only` | ≈ 40k |
| 10 | Model choice (`steps.json` tier) | `blind_solve` and `review` on Opus, per chapter | per chapter | **proposal only**: these are judgement steps and moving them costs quality. Kept as they are | — |

**Correctness findings, found along the way.** Steps name docs the skill doesn't ship. `shape`, `dag`, `audit`, `expand`, `plan`, `next`, `import` → `docs/CURRICULUM.md`. `read_map`, `grow` → `docs/FROM_SOURCES.md`. `media` → `references/MEDIA_SCOUT.md`, but the zip has it at `MEDIA_SCOUT.md`. The Phase 2 loss test will fail on any step doc that doesn't exist.

## 3. The register: counts, topics, and how none was skipped

- **139 files, 2.11M characters, 15,671 units** (sentences, list items, table rows, code lines, headings).
- **7,148 directives** (7,067 distinct). 770 carry a rule id (Q0–Q12, D1–D29, R1–R3, A1–A9, `pack.*`). 237 carry a date of a user rule. 52 are repeated word for word in several files. **490 directives are longer than 400 characters**, which means several rules sit in one sentence.
- Where they are read: 284 always (tool texts), 585 when a skill triggers, 4,676 in references, 76 in pipeline steps, 30 in prompts, 1,497 in repository docs that aren't shipped to agents.
- Topics: interactive activities & engines 3,059 · language courses 1,293 · roadmaps 375 · translations 329 · gradual introduction (Q0) 277 · sources & RAG 274 · tutor 240 · glossary & ontology 219 · exercises & quality rules 214 · bridges 172 · pictures 154 · media 115 · other 239.

**How I made sure none was skipped:**
1. The script splits **every** unit of every doc, not only the directives. It proves coverage by checking that the units put back together contain every non-space character of each doc. The result is 0 uncovered characters.
2. A unit is a directive if it has a directive word (never, always, must, only, first, before, refuse…, not, no, every, each, ≥, ≤, at least/most…), an imperative opening (write, use, call, read…), a rule id or a date.
3. Review: I read every unit of `SKILL.md`, `CONTENT_SPEC.md` and `protocol.ts` that the script did **not** mark. That found 63 normative sentences with no trigger word (e.g. "A chapter without a picture that teaches has none."). They are added by id in `directives_review.json`. It also fixed two splitter bugs (list numbers, rule ids like `Q5c`).
4. **Not done:** a full read of all 2.1M characters (≈ 530k tokens). That read happens per doc family in Phase 2, before its PR.
5. **Because a heuristic can still miss a declarative rule, the loss test protects every unit, not only the flagged ones.** Moving verbatim keeps every hash, so a missed rule can't be lost silently. The directive flag only decides what goes on the "must / never" cards.

## 4. What I intend to do with each doc (plain words)

- **`SKILL.md` (pack builder):** keep it as the entry point but make it short: the flow, the hard rules (Q0 first), and a table "step → the file and section to read". The long sections (pictures, activities, glossary, translations, bridges, roadmaps, languages) **move word for word** into `references/steps/<step>.md`.
- **`CONTENT_SPEC.md`, `INTERACTIVE*.md`, `GLOSSARY.md`, `VISUAL.md`, `PIPELINES.md`:** they keep their text and get stable section anchors so a step can name one section. A section split into its own file only where one step needs one part (e.g. Q11 for `glossary`).
- **`LIBRARY_ENGINES.md`:** no change to the text. Add a generated catalogue so that nobody reads all 670k characters to choose.
- **Connector:** `authoring_guide` returns an index plus one section on request. Tool descriptions are cut to purpose + pointer, and **the sentences removed from them are moved** into the tool's answer or into the step's doc, never dropped. INSTRUCTIONS become a router.
- **Riskiest to move or shorten:** the 15k-character INSTRUCTIONS string (one line holding Q0, Q1–Q11, the upload, engines and glossary rules), the long lines of `SKILL.md` (up to 2.5k characters), the language briefs (one-line rules such as "English is only the language the master is written in"), and the 490 multi-rule sentences. See `risky.md`.

## 5. Options

| Option | Correctness (no lost nuance) | Tokens | Effort |
|---|---|---|---|
| a. **Split** big docs by topic and step, moved verbatim, with an index; `pipeline.py next` names the file for the step; `SKILL.md` as router | high: text unchanged, the loss test proves it | large saving | medium |
| b. **Reword / condense** | **low**: every rewording risks nuance, and 7k directives would each need approval | largest saving | high |
| c. **Rules card per step**: a generated file per step that quotes its directives from the register (one source of truth) | high: generated, never retyped | small extra cost (the card), large gain in salience | low, once the register exists |
| d. **Load on demand from the connector** (a tool returns one section by id) | high | large, and it works without the skill | medium |
| e. **Hybrid a + c + d** | high | large | medium |

**Recommendation: e (a + c + d), never b.**
1. **Move, don't reword.** Split by step and topic, verbatim, one PR per doc family, with the loss test in CI. The test checks every unit's hash and that every doc a step names exists.
2. **Make the rules stand out with generated cards.** `pipeline.py next` prints the step's file and section plus its generated rules card: the "must / never" directives of that section, quoted from the doc, each with its id. Each split file starts with the same generated card, and the step ends with a checklist of the card's ids. Nobody retypes a rule, and an edit to the doc updates the card.
3. **The connector serves the same sections:** `noema_authoring_guide` gives the index by default and `section: "<id>"` gives one section. Its default "all" goes away, which ends the silent truncation of finding 2.
4. **The code fixes that don't touch doc wording come first, as their own PRs:** findings 2, 3, 7, 8, 9 and the engine catalogue.

Rewordings: none are planned. If one ever seems needed, it is listed in its PR for your approval.

## 6. Phase 2 order (after approval and after #116 merges)

1. Connector answers: `authoring_guide` index + section; inline limits on translation, bridge and pack; `check_pack` default limit; tutor rules card; `bridge_guide` list mode. Unit tests on answer size and content.
2. Loss test (`tests/doc_directives.py` in CI) + the missing step docs fixed.
3. Engine catalogue + `SKILL.md:190` pointing to it (moved text stays in the references).
4. `SKILL.md` router + `references/steps/*` (verbatim move) + rules cards in `pipeline.py next`.
5. Tool descriptions and INSTRUCTIONS cut down, with the removed sentences moved into answers and docs (register-checked).
