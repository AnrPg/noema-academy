# ADR 037 · Rubrics, grades worked out from them, and comments anchored in the work

* **Status:** accepted (2026-12-23); phase 2 of docs/plan/INSTITUTIONS_PLAN.md, plan A1-ASG (PR 14, first part).
* **See:** ADR 010 (contexts: C7), 023 (retention and erasure), 033 (notifications), 035 (assignments), 036 (submissions)

## Context

A teacher grades handed-in work against criteria the class knows in advance, comments on the exact place in the work,
and sometimes changes their mind. A learner must see the same criteria before they start, and the grade must be the
same whoever adds it up again. Grading learning outcomes is a high-risk use under the AI Act (Annex III, point 3): the
grade must stay a person's decision.

## Decision

- **Rubric** per assignment (`assign.set_rubric`): up to 30 criteria, each with 2 to 10 levels worth points in halves.
  A class's teachers and the tenant's managers set it, in their own name, and may set it again until a submission was
  graded with it; then it stays as it is (a trigger). A learner reads it once the assignment is published to them
  (`assign.get_rubric`, also over MCP).
- **Grade** (`assign.grade_with_rubric`): one level for every criterion, a comment on each and one on the whole. The
  points, the most the rubric gives, the late penalty (ADR 035, kept on the submission, ADR 036) and the final points
  are always worked out from the rubric and the levels picked, never typed in; on the assignment's own scale too when
  it has points. Only handed-in work is graded. Grading again adds a grade: the newest counts, the older ones stay on
  record for the teachers. The learner is told once (notification kind `assign.graded`, e-mail by default).
- **Comments** (`assign.comment_inline`) are anchored: a stretch of the text (characters), a region of a photo or a
  page (fractions of its width and height), or a moment of a recording or video. At most 500 on one piece of work.
- **Reading** (`assign.get_feedback`): the learner their own (rubric, the grade that counts, comments); a class's
  teachers and the tenant's managers any learner's, with the earlier grades.
- Row-level security keeps the same rules (cloud/sql/institutions/015_feedback.sql): rubrics, grades and comments are
  only added by a class's teachers or managers in their own name; a grade is never changed.
- **Retention and erasure:** grades and comments go with their submission (retention `submissions`, an erasure of the
  learner). An erasure of a teacher keeps what they gave for the learner, anonymised.
- No system ever grades: AI may later draft feedback, but a person always picks the levels (TECHNICAL_FILE, X1-GATE).

## Consequences

- Resubmission with versions (PR 14, second part) builds on these grades: a new version is graded on its own.
- Group work and peer review (PR 14, third part) reuse the rubric; the gradebook (PR 16) reads the grade that counts.
- The screens come in UI-2 (PR 19).
- Since UI-2 the teacher sets the rubric on the assignment's page and grades on #/inst/assign/c/…/work/<learner>: one
  level per criterion, a comment on a stretch of the text selected by hand; the learner reads the feedback on their
  assignment's page.
- Since ADR 038 grades and comments name the version of the work they are on, and the learner is told of a grade
  once for each version.
