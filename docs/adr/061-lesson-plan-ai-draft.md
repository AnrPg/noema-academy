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
- **Superseded for upgrades (2026-12-24, phase-3 review S1R3-01, S1R3-05).** Production and staging never run an applied
  file again (ADR 014 §Migrations): the final definitions of `lesson_plan_ai_settle` (and its trigger),
  `assignment_ai_draft`, `assignment_ai_draft_settle` and `ai_review_rejected` are in `042_upgrade_v2.sql`, those of the
  plan's guard and `plan_review_operations` in `041_plan_archive.sql`. The newest file that defines a function wins, and
  an older file (018, 033, 038) is never run again alone, only every file in order.
- **Approval is a person's publishing:** `plan.publish_lesson_plan` refuses an agent or a service (`person_publishes`,
  audited) and a plan whose check has errors (`check_failed`); a person who publishes a marked plan approves it — the
  database names them (`published_by` from the session's person, `published_at` from its clock: the API's role writes
  neither) and settles the pending review items its maker's agent calls left under the plan's `aiRef`, those only
  (`inst.lesson_plan_ai_settle`, owner's rights, as `018_ai_draft.sql`; the memory adapter alike); the audit
  entry says `ai_draft_approved`. A class's learners read a plan only once it is published. A class's plan is published
  (and changed) by a teacher of the class now or a manager, its author only while they teach it (phase-3 review S1-10).
- **Who approves Claude's draft (decided 2026-12-24, phase-3 review S3-08):** a manager (owner, admin) may read, review
  and change another teacher's AI draft, but **may not publish it**: only its author (who asked Claude for it) or a
  teacher of its class now publishes an AI-marked plan (`mayPublishPlan`, src/features/planning/domain/lesson/plan.ts).
  The approval belongs to the person who runs the lesson with that class: a manager publishing it would put another
  teacher's AI work one tap away from their learners, without the review being theirs. A manager's own AI draft, or one
  of a class they teach, is theirs to approve; a plan without the mark keeps the rule above. `plan.publish_lesson_plan`
  (1.2.0) refuses with `auth.forbidden`, reason `ai_draft_author`, audited as denied; the rule is the use case's (no port
  changed, so no adapter and no database function did). A manager who disagrees with a draft rejects its review item in
  the oversight queue (below) or discards it (`plan.discard_draft`). The plan page shows no Approve and publish to such a
  manager, with a line that says who publishes it.
- **A manager's rejection stops the draft (phase-3 review S1-03):** rejecting the review item in the oversight queue
  marks the plan (`aiRejected`, by the trigger `inst.oversight_rejects_plan`, owner's rights; the memory adapter alike);
  `plan.publish_lesson_plan` refuses it (`ai_draft_rejected`, audited as denied) and so does the database. A person's
  edit does not take the mark off: the draft is discarded and, if wanted, drafted again.
- **`plan.discard_draft` (phase-3 review S1-11):** its author (while they may change it) or a manager discards a draft
  from the revision read: status `discarded`, never published, out of the lists of plans unless asked for (it stays as
  a record). Discarding an AI draft settles its pending review item as rejected by that person, so abandoned drafts do
  not wait in the managers' queue for ever. A person's decision: an agent's call is refused (`person_discards`). Event
  `LessonPlanDiscarded` (ids only).
  Round 2 (S1R2-09, S1R2-11): it is not an MCP tool (every MCP call is an agent's, which it always refuses); version
  1.1.0 answers `{ plan, already }`, and a retry from the revision read of a plan it discarded answers the first
  discard (`already: true`, the event's id `ev_plan_discarded_<plan>`, nothing written again), as
  `plan.publish_lesson_plan` does; `plan.publish_lesson_plan` declares its concurrency (`If-Match`) like its siblings
  (S1R2-10).
- **`plan.get_draft`** (query, 1.1.0): the draft, its check and its review — `awaiting_approval` (with the queue item
  when the caller sees it), `approved` (by whom, when), `rejected` (a manager rejected it) or `discarded` — for its author, the teachers of its class and the managers; never a
  learner; a plan without the mark is no draft (`state.not_found`).
- **No new table:** a draft is a lesson plan with its mark; the review is the oversight queue's item and the plan's
  publishing. No DecisionRecord of ADR 024 is made: those record a learning agent's choices on the learner's device;
  here the decision is the teacher's, recorded in the audit log and the queue.
- **A copy, a deletion and the plan compared (changed 2026-12-24, phase-3 review S3-05).** A person's copy of a plan
  (`plan.duplicate_lesson_plan`, docs/adr/060) is theirs: it never carries the source's review items or its reteaching
  lesson. A copy of Claude's draft that is not yet published stays Claude's draft, marked with the copy's own ref, so
  the review comes first on the screen and its publisher approves it, as for the original (a copy is no way around the
  review); a copy of a published plan is a plain plan of the person's; an
  agent's copy is its writing, marked with the copy's own ref and queued for review (the operation is one of
  `PLAN_REVIEW_OPERATIONS` and `inst.plan_review_operations()`). A draft a manager rejected is not copied
  (`ai_draft_rejected`), so a rejection is not undone by a copy. Deleting an AI draft (`plan.delete_draft`) settles its
  maker's pending review items as rejected by the person, as discarding does (`041_plan_archive.sql`). Once the review
  of Claude's draft is saved, its screen offers in place to archive the person's plan it was compared with ("Archive
  <title>", `plan.archive_lesson_plan`), so the two do not both stay in the lists, the Teaching tiles and the coverage.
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
