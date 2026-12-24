# ADR 039 · Group work: one submission per group, read and graded for every member

* **Status:** accepted (2026-12-23); phase 2 of docs/plan/INSTITUTIONS_PLAN.md, plan A1-ASG (PR 14, third part).
* **See:** ADR 023 (retention and erasure), 035 (assignments), 036 (submissions), 037 (rubrics and feedback), 038
  (asking for work again)

## Context

Teachers set work for groups: a lab report, a project. The group hands in one piece of work, every member must see it
and its feedback, and the grade belongs to each of them. Submissions so far were one per learner, read by that learner
alone.

## Decision

- **Groups** (`assign.form_groups`): a class's teachers and the tenant's managers, in their own name, form an
  assignment's groups of the learners it is for, by hand (a name if they like) or at random of about a size (sizes
  within one of each other; the app shows a group without a name as "Group <number>" in the reader's language). A
  learner is in at most one group of an assignment, a group has 1 to 10 members. Forming them again replaces them; an
  empty list ends group work. Once work on the assignment has started the groups stay as they are (a trigger). Learners
  in no group work on their own.
- **One submission per group:** any member starts it (as its learner) and it carries the group and its members; any
  member sends parts and hands it in, once. The database checks that a learner in a group starts only the group's, one
  per group. The due time, extension and late penalty are those of the member who hands it in.
- **Reading:** the members are copied onto the submission and onto its parts, versions, grades and comments (a
  trigger), and the row rules let every member read them, as the learner who started it.
- **Grading:** a grade is given once, to the group's submission, and goes to every member; every member is told. Asking
  for the work again (ADR 038) opens the group's next version and tells every member.
- **Erasure:** a member who is erased leaves their groups; the group's work stays with the others, as the next member's,
  with the parts they sent. Work of a group with nobody left goes like a learner's own.
- Every forming is on record in the audit log; the event `GroupsFormed` carries the ids of the groups.

## Consequences

- Peer review (PR 14, fourth part) assigns reviewers to submissions, a group's included, never to its own members.
- The gradebook (PR 16) gives a group's grade to each member.
- The screens come in UI-2 (PR 19).
- Since UI-2 the teacher forms groups at random of about a size, or ends group work, on the assignment's page; no
  operation reads the groups back, so the page shows those it formed.
- Phase 2 review, round 1 (S2-09): starting a submission takes the same advisory lock as forming groups, so a learner
  never ends up with their own work and a group's when both happen at once.
