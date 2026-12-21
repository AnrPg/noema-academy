# A corpus of indexed sources → one Roadmap with proven coverage

A learner with a large corpus (several books, papers and notes on one field, already in the index of sources, docs/RAG.md)
asks for ONE Roadmap that teaches it. No context holds the whole corpus, so the work is split: workers read each source once
and leave a small digest on the server; the planner reads only outlines and digests; the server measures the map's coverage
page by page and refuses every step whose check fails. Tool: `noema_corpus` (one tool, an `action` per step). Flow: `10` in
`noema_pipeline`. Skill: `skill/noema-corpus-roadmap/`. Code: `src/features/corpus/domain/` (pure), `src/connector/services/corpus.ts`
(storage), `src/connector/tools/corpus.ts`; the gates also sit in `noema_source_job`, `noema_create_roadmap`,
`noema_extend_roadmap`, `noema_curriculum_task` and `noema_pipeline`.

Each section below is one step of flow 10 (`tools/pipelines/steps.json` names it in `doc`). Open only the section of your step.

## 1. Scope first (the learner's own words)

Before any work the learner answers ONE question: teach **everything** in the sources, or only what **they** describe as
relevant. While the corpus has no stored scope, every entry point answers with that question alone (`noema_corpus` create and
every action, `noema_pipeline` detect / resume / next with `corpus_id`, `noema_source_job` with `corpus_id`,
`noema_create_roadmap`, `noema_extend_roadmap` and `noema_curriculum_task` for a corpus Roadmap). Put it to the learner word
for word and stop.

- The scope is stored only by `noema_corpus` action `scope` with `learner_reply`: the learner's message, verbatim. The server
  keeps it with the record and shows it in the report. An empty reply, a bare "yes" to the question, or words about the
  learner ("the user wants…", "assume…", "just do it") are refused.
- **relevant:** restate the reply as a scope statement and, for every source, what it keeps (`include`: `"all"`, `"none"` or
  page ranges `["12-30"]`), show it, then store the learner's yes with `confirm: true` and that yes as `learner_reply`. You may
  suggest; the learner decides. Everything outside is recorded as out of scope with their statement as the reason; a source
  set to `"none"` is excluded, never silently skipped.
- A later change (`change: true`, or `add_sources`) is a new question and reopens the gates it touches (digests of the
  sources it changes, the coverage of every Roadmap).
- No person in the chat (a scheduled run, a subagent, a handoff chat that never saw the question): stop with "scope needed".

## 2. Inventory: the corpus record

`noema_sources_indexed` (mine: true) resolves every source the learner names; tell them about any that is not indexed yet
(noema-sources skill). Then `noema_corpus` action `create` with a `title`, the `sources` (ids or sha256) and the `background`
ones (they only fill prerequisite gaps). A corpus holds at most 120 sources; its state per source is outlined → read →
digested, per Roadmap drafted → audited → approved (`status`).

## 3. Survey: read every source once, write its digest

One worker per group of sources, in parallel (Sonnet; Claude Code: the pinned role `corpus-surveyor`). Per source:

1. `noema_corpus` action `outline` with `source` (and `depth`, `from`): the headings with page and chunk ranges, built from
   the stored chunks, no model. Without `source` it is a compact table of the top level of every source.
2. A reading job: `noema_source_job` with `corpus_id` and `mode` `whole` (or `range` for the pages a relevant scope keeps). It
   has no subject and is not a pack's job, so the 20-page gate of uploads is not involved.
3. Every chunk with `noema_source_read` (job_id), decided in `noema_source_ledger`: `covered` (target: the outline part it
   goes into) or `out_of_scope` with a reason (front matter, index, references…). Close the ledger.
4. `noema_corpus` action `digest_save` with `digest_json`: `{ outline: [{ chunks: "a-b", title, concepts?, out_of_scope? }],
concepts, prerequisites, level, kind, overlaps, caveats }`, at most 30,000 characters. Summaries only: a small budget per
   100 pages.

**Read gate:** a digest is refused until the source's job (at the corpus's current revision) received every chunk and every
chunk has a disposition, and until its outline parts account for every chunk in scope (a part left out names its reason;
more than 40 % left out is flagged in the answer).

## 4. Synthesis

From the digests only (`digest_get` with no source: the index; with `source`: one digest): one deduplicated concept
inventory, a topic × source × pages matrix, and 8–14 domains (fewer for a small corpus). Save it with `synthesis_save`
(`synthesis_json`: `{ domains: [{ name, sources, concepts }], inventory, notes }`). Refused until every source in scope is
digested; every main source must appear in a domain. A new digest, source or scope asks for a new synthesis.

## 5. The draft map

`noema_create_roadmap` with `corpus_id` and `prepare: false`, so the learner reviews the map before any step is built. Every
step has acyclic prerequisites, a level, and exact page ranges from one to three sources in its `files`:
`"rag:<source id> pp. a–b"` (a unique prefix of the id is enough). The plan's top-level `files` lists every source in scope
as `{ "source": "<id>" }`; a source a step cites must be listed there, so its pages are checked against its length.

**Draft gate:** refused until the synthesis is saved, and until the plan's files name every source in scope (the existing
"every file is used by a step" check then puts each one in a step). A Roadmap made for these sources without `corpus_id` is
refused too.

## 6. Coverage audit and fixes (at most 3 rounds)

- `noema_corpus` action `coverage` (with `out_of_scope`: ranges set aside, each with a reason): computed by the server from
  the stored map. Per source: pages in scope, pages cited by steps, pages set aside and why, and the gaps (the first 20, then
  "… N more"). More than 40 % set aside is flagged.
- `probe`: concepts (≤ 15; default 10 sampled from the digests) and random chunks per source (default 3) are searched; only
  the misses come back, each with the nearest step.
- Fix every gap and miss with `noema_extend_roadmap` (new steps that cite the missing pages, joined to the map by `@<step id>`)
  and `noema_link_roadmap_steps` — never by recreating the Roadmap — or set a range aside with its reason. A fresh-context
  reviewer (the `audit` task of `noema_curriculum_task`) checks the prerequisite order.

**Coverage gate:** the Roadmap is `audited` only when every page in scope is cited or set aside with a reason and the last
probe found no miss. Each coverage call with gaps is a round; after 3 rounds only the learner can waive what is left
(`waive` with their verbatim `learner_reply`), and the waiver is stored with the gaps it waived.

## 7. Report and the learner's approval

`noema_corpus` action `report`: levels, steps, coverage per source, changes per round, the scope and the learner's words,
risks, and what to approve. Show it as it is. The learner approves the map in the app (the review of the map,
docs/CURRICULUM.md §2b: a step reviewed or queued), or in the chat: action `approve` with their verbatim `learner_reply`. A
later change of the map (a step, a link, a level) asks for a new audit and a new approval.

**Prepare gate:** `noema_curriculum_task` hands out chapter plans and steps to prepare only for an audited and approved
Roadmap. A step's plan must cite pages inside its step's indexed sources, and its pack is built from `noema_source_read` /
`noema_source_search` over those pages (the task text says how).

## 8. The forced order (`noema_pipeline` action `next`)

`noema_pipeline` action `next` with `corpus_id` names the first step whose check fails, and refuses a later `step` while an
earlier one fails, naming what is missing. A handoff to another chat or model carries the stored scope; a corpus whose scope
was not stored from a learner's reply is treated as unset.

## 9. Asking through the client (MCP elicitation) — not used

MCP lets a server ask the user a question through the client (`elicitation/create`). Tested on 2026-12-21: Claude Code
2.1.353 declares the `elicitation` capability (form and url) in `initialize`, but the connector's transport is stateless JSON
over HTTP (no session, no stream), so it cannot send a request to the client in the middle of a call. The Claude app on the
web and on Mac could not be tested from the build machine. So elicitation is not used anywhere; the scope is always asked in
the chat and stored with the quoted `learner_reply` (docs/CLAUDE_CONNECTOR.md, "Asking the user through the client").

## 10. What it costs to read

A full read of a corpus of about 3,000 pages is about 13 million characters. In this flow each chunk is read once, by the
survey workers, in parallel contexts of their own (one group of sources each); the planner reads only outlines (a few
thousand characters per source), digests (at most 30,000 each, usually far less), the synthesis (≤ 30,000) and compact
coverage answers — a few hundred thousand characters, a few percent of the full read, in any one context. In relevant
mode the workers read only the pages in scope. The end-to-end test (`src/connector/tools/corpus.test.ts`, four synthetic
documents of 14 pages and 20,279 characters) measured 84,832 characters in all: 25,796 of source chunks read by the
workers and 45,818 in the orchestrator's context. On a corpus that small the fixed tool answers dominate; they do not grow
with the pages.
