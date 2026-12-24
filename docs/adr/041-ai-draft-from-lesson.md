# ADR 041 · Claude's draft of an assignment from a lesson, approved by publishing it; grades in the learner's log

* **Status:** accepted (2026-12-23); phase 2 of docs/plan/INSTITUTIONS_PLAN.md, plan A1-ASG (PR 14, last part).
* **See:** ADR 018 (share contract), 024 (human oversight), 035 (assignments), 037 (rubrics and grades)

## Context

A teacher asks Claude, over MCP, to turn today's lesson into homework. Claude may write the draft, but what reaches
learners must be a person's decision (AI Act art. 14; ADR 024: `review` waits for a person before a learner sees the
result). The plan also wants an assignment's grade to count in the learner's own learning log, like the Claude tutor's
grades, but only as far as the learner agreed to share with the class (ADR 018).

## Decision

- **Drafting** (`assign.draft_from_lesson`, oversight `review`): a class's teacher or a tenant's manager, or Claude as
  their agent, drafts an assignment from a lesson, a chapter of a study pack (a section of it or chosen exercises
  optional), with instructions. The checks are those of `assign.create_from_pack`. An agent's draft carries its own
  ref, `assignment:<id>` (`draftRefOfAssignment`), made by the server and handed to the oversight guard, which leaves a
  review item that names the same ref. (Until the phase-3 review it was the call's correlation id, which the client
  chooses; one id kept for a session named several drafts' items, and publishing one settled them all: S1-02. The
  database now holds the ref to the assignment's own id, `assignments_ai_draft_own` in 038.) Event
  `AssignmentDrafted` (ids only). A person who calls it makes an ordinary draft, with nothing to approve.
- **Approving is publishing**: an agent's or a service's `assign.publish` of an agent's draft is refused (`auth.forbidden`,
  reason `ai_draft`) and audited. A person who runs the class publishes it; the database names them as its approver
  (trigger of `018_ai_draft.sql`) and settles the review item of the drafting call, that one only (`assign.draft_from_lesson`'s, at most one row).
  A draft whose review item a manager rejected in the oversight queue is never published: the database refuses it
  (rule `ai_draft_rejected`, 038; the memory adapter alike), phase-3 review S1-03. The audit entry of the publish
  says `ai_draft_approved`. Learners do not see who approved it; the class's teachers do.
- **Erasure:** who approved a draft stays as evidence of human oversight, anonymised.
- **Grades in the learner's log:** `assign.get_feedback`, read by the learner about their own work, carries the grade
  that counts as a `tutor.exercise_graded` event (subject the pack, item `assign:<id>`, score the share of the points,
  right from half on, stamped at the grading time, one id per grade) when one of their accepted share contracts with the
  class names `tutor.exercise_graded` and covers the pack at that time. The device appends it to the learner's log.
  Without such a contract, nothing; a teacher reading a learner's feedback never gets it.

## Consequences

- Drafting is not a high-risk use (it neither evaluates nor steers a learner by itself): the person who publishes
  decides.
- The device appends the event with the screens of UI-2 (PR 19).
- Since UI-2 the assignment page marks Claude's draft and its publish button says it approves it; the learner's page
  appends the event with NoemaCore.learning.recordOnce (once by its id, on the learner's day of the grading, stamped by
  the device's log).
