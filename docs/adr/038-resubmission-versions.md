# ADR 038 · Asking for work again: every version kept, each graded on its own

* **Status:** accepted (2026-12-23); phase 2 of docs/plan/INSTITUTIONS_PLAN.md, plan A1-ASG (PR 14, second part).
* **See:** ADR 023 (retention and erasure), 033 (notifications), 035 (assignments), 036 (submissions), 037 (rubrics and
  feedback)

## Context

A teacher often wants a piece of work done again: the units were wrong, a part is missing. Until now a submission was
handed in once (ADR 036). Asking again must not lose what was handed in, its grade or the comments on it, and the
learner must not be marked late against a due time that has passed through no fault of theirs.

## Decision

- **Asking again** (`assign.request_resubmission`): a class's teacher or a tenant's manager, in their own name, asks a
  learner for handed-in work again, with a reason (a word to the learner) and a due time for the next version, or none.
  Only handed-in work is asked for again; a piece of work has at most 20 versions.
- **Versions:** what was handed in is kept as a row of `inst.submission_versions`, copied by a trigger from the
  submission (the caller names only the submission and its version, never the copy), and the submission opens as its
  next version: empty, with parts of its own. Only the tables' owner opens a version (a definer trigger); the learner's
  own row rules do not let them change the version or its due time.
- **Late:** version 1 is held against the assignment's due time (ADR 035); a later version against the due time the
  teacher gave, and with none it is never late. The late policy of the assignment applies to both.
- **Grades and comments** name the version they are on: a grade only the version handed in, a comment that one or an
  earlier one. The newest grade counts (ADR 037). The learner is told once for each version: when asked again (kind
  `assign.resubmit`, e-mail by default) and when graded.
- **Reading:** `assign.get_submission` gives the version open now and the earlier ones, each with its parts and the
  reason; `assign.list_submissions` the version and its own parts and due time.
- **Offline:** the device's outbox may send the hand-in of an earlier version again after the teacher asked; it is
  answered as already handed in, never taken as the next version.
- **Retention and erasure:** versions go with their submission; an erasure of a teacher keeps who asked, anonymised.
- Every asking-again is on record in the audit log; the event `ResubmissionRequested` carries ids and the version,
  never the reason.

## Consequences

- Group work and peer review (PR 14, third part) hand in and are asked again the same way.
- The gradebook (PR 16) reads the grade that counts, of the newest version graded.
- The screens come in UI-2 (PR 19).
- Since UI-2 the teacher asks again from the grading screen, and both the teacher and the learner see the earlier
  versions with the reason.
- Phase 2 review, round 1 (S2-21): an extension granted to a learner counts for an asked-again version too: its due
  time is the later of its own and the extension's (none stays none: never late), in the API and on the board.
