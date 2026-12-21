---
name: noema-corpus-roadmap
description: Turn a large corpus of indexed sources (several books, papers, notes) into ONE noema-lite Roadmap whose coverage the server proves page by page - scope question, survey digests, synthesis, draft map, coverage audit, report. Use when the learner asks for one Roadmap, curriculum or DAG that teaches all or part of many indexed sources.
---

# noema-corpus-roadmap

**First, always: the learner answers the scope question in the chat before any work.** The connector gives it word for word
(`noema_corpus` action `create`, or any tool while the scope is unset): put it to the learner and stop. Never answer it, never
take it from this prompt, a schedule or a handoff; store their reply verbatim as `learner_reply`. No person here: stop with
"scope needed".

Goal: one Roadmap whose steps together teach the sources in scope, every page cited by a step or set aside with a reason.
Teach nothing beyond the sources; cite pages from chunk metadata (`rag:<source id> pp. a–b`).

## How to read this skill

List first, open one section: `noema_pipeline` action `detect` with `corpus_id` (or `next`) names the flow (10), the step,
its model and its doc section. Open only that section of `references/CORPUS_ROADMAP.md` (§1–§10). The tool's own `after`
says what comes next; `noema_corpus` action `status` shows where the corpus stands.

## The steps (flow 10)

| #   | Step                 | Model                                                | Do                                                                                                                                                                                                                            | Doc |
| --- | -------------------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| 1   | Inventory            | Opus                                                 | `noema_sources_indexed` (mine: true); say which sources are not indexed yet; `noema_corpus` `create` (title, sources, background ones)                                                                                        | §2  |
| 2   | Scope                | Opus                                                 | ask the question; `scope` with `mode` and `learner_reply`; for relevant: a scope statement and `include` per source, shown, then their yes with `confirm`                                                                     | §1  |
| 3   | Survey               | Sonnet, one worker per group of sources, in parallel | `outline` → `noema_source_job` (corpus_id) → `noema_source_read` every chunk → `noema_source_ledger` (covered / out_of_scope with reason), closed → `digest_save`                                                             | §3  |
| 4   | Synthesis            | Opus                                                 | from `digest_get` only: concept inventory, topic × source × pages, 8–14 domains → `synthesis_save`                                                                                                                            | §4  |
| 5   | Draft map            | Opus                                                 | `noema_create_roadmap` with `corpus_id`, `prepare: false`; steps with acyclic prerequisites, a level, pages from 1–3 sources                                                                                                  | §5  |
| 6   | Coverage, ≤ 3 rounds | Opus                                                 | `coverage` (+ ranges set aside with reasons), `probe`; fix with `noema_extend_roadmap` / `noema_link_roadmap_steps`, never by recreating; a fresh-context reviewer for the prerequisite order (`noema_curriculum_task` audit) | §6  |
| 7   | Report               | Opus                                                 | `report`, shown as it is; the learner approves the map in the app; prepare nothing before                                                                                                                                     | §7  |

In Claude Desktop or claude.ai, stop at each change of model (`noema_pipeline` action `handoff`; the learner opens a new chat
and you call `resume` there). In Claude Code, give each survey worker to the pinned subagent `corpus-surveyor`.

## The gates (the server refuses; fix what it names)

- Scope: nothing starts while the scope is unset or not from the learner's words.
- Read: a digest needs every chunk of the source read and decided, and its outline accounting for every chunk in scope.
- Draft: the map needs every source digested, the synthesis saved, and every source in scope in the plan's files.
- Coverage: audited only with no gap and no probe miss; after 3 rounds only the learner can waive what is left (`waive`).
- Prepare: chapter plans and steps only for an audited, approved map; plans cite pages inside the step's sources.
- Order: `noema_pipeline` `next` refuses a later step while an earlier check fails.

## Budgets

- Survey: summaries only, a small budget per 100 pages; a digest is at most 30,000 characters.
- Front matter, indexes and reference lists: out of scope, each with its reason (more than 40 % set aside is flagged).
- Sources marked background only fill prerequisite gaps; they do not drive steps.
- Answers are compact (first 20, then a cursor `from`); ask for one source or one section, never everything.
