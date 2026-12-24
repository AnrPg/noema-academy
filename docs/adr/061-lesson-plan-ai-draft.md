# ADR 061 · Claude's draft of a lesson plan, for review: a proposal that a person approves by publishing it

* **Status:** accepted (2026-12-24); phase 3 of docs/plan/INSTITUTIONS_PLAN.md, plan PD2-AI (context C5).
* **See:** ADR 019 (learning agents: the LLM writes only text), 024 (AI Act decision records and oversight), 041 (an
  assignment drafted from a lesson), 060 (lesson plans)

## Context

A teacher wants Claude to draft a lesson plan: the phases and their texts, the items, outcomes and catalogue terms.
The owner's rule for the AI Act is that nothing produced by AI reaches a learner without a teacher's approval. ADR 041
already settled how an AI draft of an assignment waits for a person (oversight `review`, a mark that names the
drafting call, publishing as approval that settles the queue's item); ADR 019 that the LLM only writes text while
structure is decided by fixed rules. Lesson plans (ADR 060) already refuse an agent's publish.

## Decision

- **`plan.draft_with_ai`** (command, oversight `review`, not high-risk, over MCP): Claude, as a teacher's agent, sends
  the plan it wrote — title, minutes, phases with their texts and items, outcomes, terms per axis and optionally a
  template. The server makes the draft through the same use case as `plan.create_lesson_plan` (who may plan, the class,
  the outcomes, the release; `application/lesson.ts` gives `application/draft.ts` its `PlanKit`), so nothing is checked
  twice or differently. The pedagogy is decided by fixed rules (`domain/draft/draft.ts`): the template's terms first,
  then each proposed axis as `plan.set_pedagogy` checks it — an unknown term, a myth, a term off its axis, a term on a
  locked or outside a restricted axis is refused with the same rule codes (a variant stays a person's declaration);
  the template's own terms proposed again are accepted. The lesson plan check (ADR 060) is answered with the draft.
  Event `DraftProduced` (ids only). The texts are kept as written; the server writes none.
- **A proposal, marked:** the plan is a draft whose `aiRef` is the drafting call's correlation id, the id the oversight
  guard's review item names. The mark is never taken off (033's trigger); a person's edits keep it. A person who calls
  `plan.draft_with_ai` (a screen that asks Claude) gets a marked draft too, without a queue item.
- **Approval is a person's publishing:** `plan.publish_lesson_plan` refuses an agent or a service (`person_publishes`,
  audited) and a plan whose check has errors (`check_failed`); a person who publishes a marked plan approves it — the
  database names them (`published_by` from the session's person) and settles the pending review item whose
  `result_ref` is the plan's `aiRef` (`inst.lesson_plan_ai_settle`, owner's rights, as `018_ai_draft.sql`; the memory
  adapter alike); the audit entry says `ai_draft_approved`. A class's learners read a plan only once it is published.
- **`plan.get_draft`** (query): the draft, its check and its review — `awaiting_approval` (with the queue item when the
  caller sees it) or `approved` (by whom, when) — for its author, the teachers of its class and the managers; never a
  learner; a plan without the mark is no draft (`state.not_found`).
- **No new table:** a draft is a lesson plan with its mark; the review is the oversight queue's item and the plan's
  publishing. No DecisionRecord of ADR 024 is made: those record a learning agent's choices on the learner's device;
  here the decision is the teacher's, recorded in the audit log and the queue.

## Consequences

- The gate `tests/draft_review.js` (in `tests/run_e2e.sh`) shows that a draft waits in the queue, that the class's
  learners read nothing of it, that Claude cannot publish it, that a draft failing its check is not published even by a
  person, and that a person's publishing approves it, names them and settles the item.
- The class of the task is "not high-risk" (RISK_MAP.md PD2-AI): a draft neither evaluates nor steers a learner by
  itself; the person who publishes decides.
- When the review screens come (UI-3), the plan page marks Claude's draft and its publish button says it approves it, as
  the assignment page does (ADR 041).

## Alternatives considered

- **A table of drafts beside the plans (`inst.plan_drafts`, adopted into a plan).** Rejected: it would repeat the
  plan's checks and storage; a marked draft plan with the queue's item is the same proposal with one path to learners.
- **The server calls an LLM itself.** Rejected: the LLM is the teacher's agent over MCP, which only writes text; the
  structure is the server's fixed rules.
- **Let a manager's approval in the queue publish the plan.** Rejected: approving is publishing, by a person who runs
  the class, after the check passes; the queue's item follows that decision.
