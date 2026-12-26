# ADR 061 · Claude's draft of a lesson plan, for review: a proposal that a person approves by publishing it

* **Status:** accepted (2026-12-24); phase 3 of docs/plan/INSTITUTIONS_PLAN.md, plan PD2-AI (context C5); changed
  2026-12-24 (phase-3 review S3-08: who publishes Claude's draft).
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
- **A proposal, marked:** the plan is a draft whose `aiRef` is its own draft ref, `plan:<plan id>` (`draftRefOf`), made by
  the server; the handler hands it to the oversight guard (`HandlerOutput.oversightRef`), so the review item names the
  same ref. Never the call's correlation id: the client chooses that (`X-Correlation-Id`), and an agent that kept one
  for a session gave several drafts, and other operations' items, the same ref (phase-3 review S1-02, S2-03). The
  database holds every mark to the plan's own ref (`lesson_plans_ai_ref_own`, 038). The mark is never taken off (the
  trigger); a person's edits keep it. A person who calls `plan.draft_with_ai` (a screen that asks Claude) gets a marked
  draft too, without a queue item. **Every** operation by which an agent makes or changes a plan leaves a review item
  under the plan's ref (`humanOversight: 'review'`: `plan.draft_with_ai`, `plan.create_lesson_plan`,
  `plan.update_lesson_plan`, `plan.set_pedagogy`, `plan.apply_template`, `plan.declare_variant`;
  `PLAN_REVIEW_OPERATIONS`, `inst.plan_review_operations()`), one per draft and person: a change while the item waits
  queues no second one (changed 2026-12-24, phase-3 review S1R2-08: only `plan.draft_with_ai` was queued, so an agent
  that chose the other operations escaped the managers' queue, and a manager's rejection depended on which operation it
  chose). An agent's change of another person's draft keeps that draft's own item; its call is queued under its
  correlation id, which settles nothing.
- **A review item cannot be forged (changed 2026-12-24, phase-3 review S1R2-02).** A review item of a plan or an
  assignment that names a draft ref (`plan:<id>`, `assignment:<id>`) is queued only by the person who made that draft
  (`inst.oversight_item_insert`, 038, with `inst.ai_draft_made_by`; the memory adapter alike), and its `created_at` is
  the database's. Publishing, discarding and a manager's rejection match the item by tenant, operation, ref **and
  requester = the draft's maker** (`lesson_plan_ai_settle`, `oversight_rejects_plan`, `assignment_ai_draft_settle`,
  `inst.ai_review_rejected`): another member's item naming the ref, or a backdated one, decides nothing. Each function
  is defined once, in the file that made it (033, 018), so re-running any one file keeps the final version. Items that
  named no draft of their requester when 038 ran are closed as rejected by the migration (the app is unreleased).
- **Upgrades (2026-12-24, phase-3 review S1R3-01, S1R3-05).** The migrate Job runs every file in order on every deploy
  (ADR 014 §Migrations), so each function's definition is in force as its newest file has it: the plan's guard and
  `plan_review_operations` as `041_plan_archive.sql` has them. Re-running one older file alone (018, 033, 038) is not
  how a database is migrated.
- **A copy of Claude's draft only once it is published (changed 2026-12-24, phase-3 review round 3: S2-3-01, S2-3-02,
  S2-3-03, S1R3-04, S3R3-01, S2-3-11, S1R3-09).** This supersedes the sentence above that a copy of Claude's draft not
  yet published stays Claude's draft. A copy made by the person who copies it had them as its author, so a manager who
  may not publish a teacher's draft (S3-08) published the copy; a copy queued no review item, so a manager's rejection
  of the original missed it; and a copy of a discarded draft was a plain plan with Claude's texts. The simplest rule
  that closes all three: `plan.duplicate_lesson_plan` (1.1.0) refuses Claude's draft that is not published — pending
  review, discarded or rejected — with the rule `ai_draft_unpublished` (a rejected one keeps `ai_draft_rejected`),
  audited as denied: publish or discard it first, a copy is no way around the review (`copyRefusal`,
  src/features/planning/domain/lesson/plan.ts). Claude's published plan was approved by the person who published it,
  so a person's copy of it is a plain plan of theirs; an agent's copy stays marked and queued, as above. A published
  plan never changes, so the check made when the source is read cannot go stale before the copy is made. The editor's
  ⋮ menu offers no Duplicate on such a draft: in its place "Duplicate: publish first" says why.
- **Archiving Claude's draft (decided 2026-12-24, round 3 S2-3-14).** Claude's draft is not archived while its review
  waits (`plan.archive_lesson_plan` 1.1.0, rule `ai_draft_unpublished`, `archiveRefusal`): a person publishes,
  discards or deletes it, and each settles its review item, so the managers' queue never holds an item of a plan the
  lists hide. One archived before this rule is still unarchived. The editor's ⋮ menu offers no Archive on it.
- **The draft review, round 3 (S3R3-04, S3R3-07, S3R3-11, S3R3-14).** "Compare with" lists only the person's own drafts
  of the draft's class (`plan.list_lesson_plans` with `mine`), never a published plan or another teacher's, and sets
  none beside the draft by default unless one is for the same lesson taught again (`reteachId`); the offer to archive
  the plan compared with is made only for a draft of the person's own. A manager on another teacher's draft is told who
  publishes it (`inst.plan.ai.notYours`), never "until you publish it", and its last step is "Back to the plan". The
  review saved on the device is kept with the draft's revision: a draft changed since by anyone else is reviewed again,
  and the person's own changes on the plan's page carry the mark to the revision they made. While the review waits the
  plan's head says "review" once (its main button and one line); the note keeps its link only once reviewed.
- **Round 4 of the phase-3 review (changed 2026-12-24).** These supersede the sentences above where they differ.
  - **A discarded draft is never copied, and nobody is told to discard it to copy it (R4-07).** Claude's draft pending
    review is refused with `ai_draft_unpublished`, whose message asks only to publish it: "copied only once a person
    has published it". A discarded one is refused with a rule of its own, `ai_draft_discarded`
    (`plan.duplicate_lesson_plan` 1.2.0), because discarding never makes it copyable. The editor's ⋮ menu offers no
    Duplicate, and no "Duplicate: publish first", on a discarded draft of Claude's.
  - **The draft review compares with the person's own published plans too (decided, R4-10).** A draft for a lesson
    taught again replaces a plan that was taught, which is published, so "Compare with" lists the person's own
    published plans of the draft's class beside their own drafts, every page of them (`minePlans`), and still never
    another teacher's plan or another draft of Claude's. The default is still only the plan for the same lesson
    taught again (`reteachId`). The offer to archive the plan compared with stays for a draft of the person's own: a
    published plan was taught, so it is not offered for archiving here (archiving it stays on its own page).

## Consequences

- The gate `tests/draft_review.js` (in `tests/run_e2e.sh`) shows that a draft waits in the queue, that the class's
  learners read nothing of it, that Claude cannot publish it, that a manager who is not its author cannot either
  (`ai_draft_author`), that a draft failing its check is not published even by a person, and that a person's
  publishing approves it, names them and settles the item.
- The class of the task is "not high-risk" (RISK_MAP.md PD2-AI): a draft neither evaluates nor steers a learner by
  itself; the person who publishes decides.
- When the review screens come (UI-3), the plan page marks Claude's draft and its publish button says it approves it, as
  the assignment page does (ADR 041).
- **The review is not skipped (changed 2026-12-24, phase-3 review S3-01).** On the plan page, a draft of Claude's that
  was not yet reviewed has no publish button: its main button opens the review beside the person's plan; "Approve and
  publish" appears once the review was saved there (or found nothing to decide), recorded on the device per person,
  tenant and plan. Every publish, Claude's or not, first asks in place: who will see the plan ("The learners of Maths B
  will see this plan"), that publishing approves Claude's draft as the person's own, and that a published plan can be
  neither changed nor taken back — there is no unpublish: a published plan never changes (ADR 060), so a correction is a
  new plan. The server's rule stays the same: any person who may publish approves by publishing (for an AI draft, its author or
  a teacher of its class: S3-08 above); the review mark on the device is the screens' guard, not a record (the audit log
  names who published, ADR 060).

## Alternatives considered

- **A table of drafts beside the plans (`inst.plan_drafts`, adopted into a plan).** Rejected: it would repeat the
  plan's checks and storage; a marked draft plan with the queue's item is the same proposal with one path to learners.
- **The server calls an LLM itself.** Rejected: the LLM is the teacher's agent over MCP, which only writes text; the
  structure is the server's fixed rules.
- **Let a manager's approval in the queue publish the plan.** Rejected: approving is publishing, by a person who runs
  the class, after the check passes; the queue's item follows that decision.
- **Let any manager publish another teacher's AI draft (phase-3 review S3-08).** Rejected: the screens counted and
  listed other teachers' drafts as the manager's own "to review", and publishing one approved AI work for a class the
  manager does not run. A manager keeps the queue's Reject and Discard; publishing stays with the author or the class's
  teacher.
