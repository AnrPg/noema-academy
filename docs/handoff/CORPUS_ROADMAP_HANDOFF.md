# Handoff: from a large corpus to one Roadmap with proven coverage (`noema_corpus_*`, flow, skill)

Written on 2026-12-21 for the agent who maintains noema-lite. It is self-contained: every file, tool and doc it names is in this repository (`AnrPg/noema-lite`, this branch), except the owner's own account data, which you cannot reach and do not need (section 6 says how to test without it). "The owner" is the person who owns the repository and the account that asked for this; "the learner" is whoever uses a Roadmap. Nothing described under "To build" exists yet. Read `README.md`, `CLAUDE.md`,
`docs/CONNECTOR_RULES.md`, `docs/CLAUDE_CONNECTOR.md` (the sections on tool answers and the router), `docs/RAG.md`,
`docs/CURRICULUM.md` §1, §2b and §11, and `docs/audits/token-usage-2026-12.md` first. Language-course rules do not apply.

## 1. What the owner asked for

One learner (the owner's own account) indexed about 3,000 pages (31 sources, about 7,000 chunks, several books of 350 to 775 pages plus papers and notes, all on one
subject) and asked an agent in a chat for "a curriculum DAG that teaches all of it". The owner then asked, in their own words (a chat you cannot see):

- How will an agent read 3,000 pages efficiently to make a plan?
- Design a multi-step process: first become familiar with the material, then create the plan or DAG, then check coverage against the sources and iterate.
- Add best-practice improvements. Implement the tool and pipeline in the backend and make them available in the connector's tools and skills.
- The skill and tools must be general (no topic examples), keep output tokens low, and expose lists to explore the tools so an agent sees only the subset it needs.

## 2. What exists today (verified in the code and docs)

- Index: `noema_sources_indexed`, `noema_source_index`, `noema_source_read` (chunks in order, at most 15 per call, about 27,000 characters), `noema_source_search`, `noema_source_job` (`whole`, `range`, `enrich`), `noema_source_ledger` (docs/RAG.md). Ledger targets of `covered` entries must be ids of a pack, checked by the 20-page gate in `noema_finish_upload` (`src/features/rag/domain/gate.ts`).
- Roadmap: `noema_create_roadmap` (steps with prerequisites, optional levels, `files` with pages), `noema_extend_roadmap`, `noema_link_roadmap_steps`, `noema_add_roadmap_chapters`, `noema_restructure_levels`, `noema_roadmap_map`, `noema_curriculum_task` and `noema_curriculum_submit` (agent tasks `dag`, `audit`, `expand`, `plan`, then steps to prepare). The plan is checked like the app's own proposal: every listed file is used, pages are inside their file, refs are unique, prerequisites are known, no cycle (docs/FROM_SOURCES.md).
- Pinned plugin agents: the roles in `tools/pipelines/steps.json` (`curriculum-architect` for dag, audit, expand and plan; `reviewer`; others), built into the plugin by `tools/plugins.py`; flows are the files in `tools/pipelines/`. `noema_pipeline` (`detect`, `handoff`, `resume`) gives the flow and model per step.

## 3. Limitations to fix (what made the owner's request hard)

Verify each against the code before changing it; The author of this note read the docs and tool texts, not every line of code.

1. **No cheap structural survey.** The only way to know what a 775-page book contains is to read its chunks (475 calls of 27,000 characters across the corpus, about 13 million characters). A server-side outline from chunk headings and pages would show the structure for a few thousand characters per book.
2. **No place for the survey result.** Nothing stores a per-source digest (outline, concepts, assumed prerequisites, level, kind, overlaps, caveats). Agents write files in a sandbox that a later chat or subagent cannot see.
3. **Reading jobs are built for packs, not maps.** A `whole` job can only be closed with `covered` targets that are pack ids (`gate.ts`), so a survey job cannot be closed, and its chunks stay open. Check whether `range` or `enrich` jobs can serve, or whether a new job mode `survey` (no targets, closes with a digest) is needed.
4. **Plan `files` assume the learner's chat files.** `noema_create_roadmap` matches `files` by path to files the learner gave Claude, and step tasks name them as "the Claude chat files". An indexed source has no chat file. A step must be able to cite an indexed source by id and page range, and its chapter plan and pack must then be built from `noema_source_read` and `noema_source_search`, not from files in a chat. Confirm what happens today.
5. **No coverage measure for a Roadmap.** Nothing reports, per source, which pages are assigned to steps, which are not, and why (out of scope with a reason, or a gap). The 40 % out-of-scope flag exists only in a job report.
6. **No concept check.** Nothing takes a list of concepts or random chunks and says which step cites the pages where they occur. Today an agent calls search and compares by eye.
7. **No iteration loop in the pipeline.** `noema_pipeline` has no flow of survey, synthesis, DAG, audit, fix, re-audit with a stop rule.
8. **Token cost of exploring.** Search returns whole chunks; there is no compact mode. Tool descriptions already cost about 21,500 tokens every turn (token audit), so new tools must not add much.

## 4. To build

Follow the repo's conventions: one module per tool in `src/connector/tools/`, listed in `tools/index.ts`, schema regenerated (`docs/handoff/regen_mcp_schema.ts`), domain logic pure in `src/features/...`, tests next to it (`rag.test.ts`, `tools.test.ts` style).

**A. Tools** (prefer one tool with an `action` over many; names are suggestions):

- `noema_source_outline` (or `noema_corpus` action `outline`): per source, its headings with page range and chunk range, built from stored chunks, no model. Default answer is compact (counts, top two levels, a cursor); a `depth` and a `source` argument show more.
- `noema_corpus` action `digest_save` and `digest_get`: store and read one digest per source and per learner (size-capped, schema-checked: outline refs, concepts, prerequisites, level, kind, overlaps, caveats). Reading with no source returns an index (sources, sizes, saved or missing).
- `noema_corpus` action `coverage`: for a Roadmap id, per source: pages total, pages assigned to steps, unassigned ranges, declared out-of-scope ranges with reasons. Answer is a table plus the first N gaps; a flag when more than 40 % of a source is out of scope.
- `noema_corpus` action `probe`: takes concepts (or a number of random chunks per source) and returns only the misses: hits whose pages no step cites, with the nearest step.
- Make step `files` accept an indexed source (id plus page range) next to chat files (limitation 4), and have step tasks say how to read it.
- Add a `survey` job mode or equivalent (limitation 3), so the 20-page gate is not confused.

**B. Pipeline flow** in `noema_pipeline` (`steps.json`, `docs/PIPELINES.md`): `inventory` → `survey` (parallel, one worker per source group) → `synthesize` → `dag` → `coverage` → `fix` (loop, at most 3 rounds, stop when no gaps) → `report`, with the model per step (Opus for synthesis, dag, audit; Sonnet for survey digests) and a handoff stop between model segments. The human approval of the map before any step is prepared stays (`prepare:false`).

**C. Skill** `skill/noema-corpus-roadmap/` (general: no topic, no source names), built into the website zip like the others. Keep `SKILL.md` a router of about 4,000 characters; steps point to sections, not whole files (token audit finding 5 and 6). It must tell the agent to list tools and docs by index first and open only the section the step needs. The workflow it must teach is the prompt in Appendix A (a draft; tighten it to the rules in section 5, keep every phase and check).

**D. Docs and checks:** a short `docs/CORPUS_ROADMAP.md`; update `docs/CLAUDE_CONNECTOR.md`, `docs/RAG.md`, `docs/PIPELINES.md`, `docs/CURRICULUM.md`. No sentence of an existing agent doc is lost (`python3 tools/doc_directives.py --check`, then refresh the register). Run `npm run check`, the connector tests, and `python3 tools/build.py`.

**E. Scope first, then forced steps.** Before anything else the agent asks the learner ONE question, in one message, and the answer is stored on the corpus record (`scope`) and cannot be skipped or assumed:

- `everything` — teach everything the sources contain. The gates below are forced.
- `relevant` — the learner describes what is relevant (topics, chapters, levels, goals, exclusions, in their own words). The agent turns it into a scope statement, shows it back, and gets a yes. Only the sources and topics inside that statement are read, covered and gated; everything outside it is recorded as out of scope with the learner's statement as the reason. The agent may suggest what looks relevant but never decides it.
- Changing the scope later is a new question, and reopens the gates it affects. A source the learner leaves out entirely is recorded as excluded, not silently skipped.

**The question is always shown, no matter what.** Whatever the request says ("just do it", "cover everything", an earlier answer quoted in a prompt, a scheduled run, a subagent or a handoff chat that never saw the question), the learner is asked before any work, and the agent must not answer for them:

- Every entry point returns the question as its ONLY answer while `scope` is unset: `noema_pipeline` (`detect`, `resume`, `next`) for this flow, the corpus tool's `create`, `noema_source_job` on a corpus, `noema_create_roadmap` and `noema_curriculum_task` for a corpus, and the skill's first line. The answer has a fixed text with the two options, and `after` tells the agent to put it to the learner in the chat and stop.
- The scope is stored only through a call that carries the learner's reply as a verbatim quote (`learner_reply`), which the server keeps with the record and shows back in the report; a call without it, or with an empty or generic one, is refused. A subagent or a later chat finds `scope` unset or already stored by the learner and never decides it.
- A handoff to another chat or model (`noema_pipeline handoff`/`resume`) carries the stored scope, and a corpus whose scope was not stored by a learner reply is treated as unset.
- When the client cannot ask (no human in the loop, a scheduled run), the flow stops with "scope needed" and does nothing else.
- **Check MCP elicitation first.** The MCP spec lets a server ask the user a question through the client (`elicitation/create`), which the agent cannot answer. Find out, with a real test against the clients the owner uses (the Claude app on the web and on Mac, Claude Code), whether the connector's transport and those clients support it. Where they do, ask the scope question that way (two options plus a free-text field for the "relevant" description) and store the user's answer as the scope, with no quote needed. Where they do not, fall back to the refusal and the quoted `learner_reply` above. Record the result in `docs/CLAUDE_CONNECTOR.md`. Do not rely on it where it has not been shown to work.
- A test per entry point: with `scope` unset it returns only the question; with a missing `learner_reply` it refuses to store.

Forced means: in `everything` mode the server refuses to move on (the owner's rule: an agent's discipline is not enough). In `relevant` mode the same gates run over the declared scope only. Model them on the 20-page gate (`src/features/rag/domain/gate.ts`, `raggate.ts`): the server refuses, with a message that names what is missing, and the pipeline's per-step `check` (as `pipeline.py` does) must pass before the next step is handed out. No tool or flow may start (`survey`, `dag`, anything) while `scope` is unset.

1. **Corpus record.** A corpus is a named set of indexed sources of one learner, with a state per source (`outlined`, `read`, `digested`) and per Roadmap (`drafted`, `audited`, `approved`). The set and the scope are fixed when the corpus is created; adding a source or changing the scope later reopens the gates.
2. **Read gate.** A source counts as `read` only when a `survey` (or `whole`) job over it has received every chunk through `noema_source_read` (the server already logs chunks received per job) AND every chunk has a ledger disposition. A digest cannot be saved for a source that is not `read`; `digest_save` also checks that its outline refs cover the source's whole chunk range, so front matter, index and references must be listed as out of scope with a reason (the 40 % flag applies).
3. **Draft gate.** `noema_create_roadmap` for a corpus is refused until every source of the corpus is `digested`, and until the plan's `files` list every source of the corpus (the existing "every file used by a step" check then forces each source into at least one step).
4. **Coverage gate.** `noema_corpus` `coverage` is computed by the server from the stored map, never typed by the agent. The Roadmap becomes `audited` only when, for every source, each page is assigned to a step or inside a declared out-of-scope range with a reason, and the last `probe` run returned no misses. Otherwise the answer lists the gaps (compact) and the round counter goes up; after 3 rounds the gate asks for the owner's explicit waiver, which is stored with the gaps it waived.
5. **Prepare gate.** `noema_curriculum_task` hands out chapter plans and steps to prepare only for an `approved` Roadmap (the learner's approval is the existing review of the map in the app), and each step's plan must cite page ranges inside its step's `files` (the existing plan check, extended to indexed sources).
6. **No skipping.** `noema_pipeline` refuses `next` for a later step while an earlier step's check fails, and says which. The skill states the gates in one line each and does not repeat the rules.
7. **Tests.** The scope question cannot be skipped (any tool refuses while `scope` is unset); in `relevant` mode a source outside the scope is not required by any gate; each gate gets a test that tries to skip it (a chunk left unread, a source left out of the plan, a page left unassigned, a prepare before approval) and expects a refusal that names what is missing.

## 5. Rules for every new tool answer

- Default answers are small: counts and the first 20 items, then "… N more" and a cursor. Full bodies only on request.
- A tool's description says how to call it in one or two sentences; what to do next goes in its `after`.
- Index first, then one section (as `noema_authoring_guide` does). No answer may push more than about 30,000 characters.
- Nothing in tool texts or the skill names a subject, a book or a learner.

## 6. Acceptance test (use a throwaway account, never a real learner's)

You have no access to the owner's account or sources. Make your own test account (the app's local setup is in `README.md` and `cloud/README.md`; the cloud parts need `cloud/supabase.sql` §20 and a Gemini key for embeddings, so use a development project of your own), and index three small synthetic documents you write yourself, plus a fourth that is deliberately left out of the plan to prove the gates refuse. Nothing here needs real learner data. Run the flow end to end: outline, digests, `noema_create_roadmap` with `prepare:false` citing the indexed sources, `coverage` (must show an unassigned range), fix with `noema_extend_roadmap`, `coverage` again with no gaps, `probe` returning no misses. Measure the characters the agent reads in total and report them next to the 13-million-character full read.

## 7. Delivery

One pull request from your branch into `main`. Say in it what the owner must do to get the new tools (deployment of the connector, rebuilding the plugin zip and the skill zip), because the owner asked whether they can use them now or must wait.

## Appendix A. The prompt a learner pastes into a new chat (a draft: this appendix is its only copy)

It is the user-facing prompt for the flow of section 4B. Once the tools and the skill exist it should
shrink to a few lines (name the skill, name the sources); keep this full text as the skill's workflow and as the acceptance reference. It
is deliberately general: no subject, no book, no exclusions.

Text of the draft prompt (it saves its checkpoints as files in a shared working folder of the chat; once section 4A exists they should live in server storage):

Goal: ONE noema-lite Roadmap whose steps together teach everything in the sources below, with coverage proven page by page.

Sources: every indexed source of this account that I name here or that is attached to this thread (resolve ids with noema_sources_indexed, mine=true). Anything in the index that is not part of this topic stays out. Sources marked "background" only fill prerequisite gaps; they do not drive steps. Sources that are not yet indexed: tell me, do not skip them silently.

Learner and language: take them from my profile and this project; ask me once if unclear.

Before anything else, ask me once: should everything in the sources be covered, or will I describe what is relevant? Store the answer and do not start before I give it. If I describe what is relevant, restate it as a scope statement and wait for my yes; everything outside it is recorded as out of scope with that reason.

Do it in five phases and save each result as a file in the working folder of this chat (a folder named after the topic), because no context will hold the whole corpus:
1. Survey (parallel, one worker per source group): per source, a digest of outline with pages and chunk ranges, concepts, assumed prerequisites, level, kind, overlaps, caveats (OCR pages, tables). Summaries only, small budget per 100 pages. Front matter, indexes and reference lists are out of scope, with a reason.
2. Synthesis: one deduplicated concept inventory, a topic × source × pages matrix, and 8–14 domains.
3. Draft DAG: noema_create_roadmap with prepare:false, so I review the map before any step is built. Every step has acyclic prerequisites, a level, and exact page ranges from one to three sources.
4. Coverage audit, up to 3 rounds: pages assigned versus total per source with every unassigned range classified (out of scope with a reason, or a gap); every inventory concept maps to a step; random chunks and concept searches land in a step that cites those pages; the connector's own audit tasks; a fresh-context reviewer for prerequisite order. Fix with the extend and link tools, never by recreating the Roadmap.
5. Report: levels, step count, per-source coverage table, changes per round, risks, and what I must approve. Prepare no step before I approve.

Use the noema-lite connector's own tools and skills for each phase (start with noema_pipeline detect). Do not invent content beyond the sources, and cite pages from chunk metadata.

