# ADR 045 · The gradebook: categories, scales as plugins, entries and locked periods

* **Status:** accepted (2026-12-23); phase 2 of docs/plan/INSTITUTIONS_PLAN.md, plan G1-BOOK (PR 16, first part).
* **See:** ADR 020 (plugins), 037 (rubric grades), 024 (the technical file), 033 (notifications)

## Context

Schools grade in different scales (0–20 in Greece, 0–10, percent, A–F, ECTS, words of their own) and weigh kinds of
work differently. The plan asks for a gradebook whose final grade is always worked out, never stored, periods that
lock, corrections that leave a trace, and progress on learning outcomes against the teacher's mastery threshold
(decided 2026-12-22: 0.75–0.95, 0.85 unless set).

## Decision

- **Basis points.** Every grade is kept as basis points (0–10 000) with what the teacher wrote (`raw`). A scale only
  reads and writes grades: numbers from a minimum to a maximum (written `17`, `17,5` or `17/20`), or bands of labels
  from their lowest basis points, a label standing for the middle of its band. Converting goes through basis points
  (`grade.convert`).
- **Scales as plugins.** `gr20`, `gr10`, `percent`, `letter_af` and `ects` are built in
  (src/features/gradebook/domain/scales.ts); a tenant's teachers and managers add their own (`grade.define_scale`,
  ids `gs_…`, `inst.grade_scales`), read by every member. A new built-in scale is one entry in that list.
- **A class's gradebook** (`grade.define_categories`, `inst.gradebooks`, `022_gradebook.sql`): categories with
  relative whole-number weights, the scale and the mastery threshold, set by the class's teachers or the tenant's
  managers, read by every member of the tenant. A category with grades cannot be dropped; changing the scale reads the
  same entries in the new one.
- **Entries** (`grade.record`, `inst.grade_entries`): written in the class's scale or taken from the learner's newest
  rubric grade on an assignment of the class (final points over the rubric's most, ADR 037), tagged with learning
  outcomes. Never changed (no update grant): a correction is a new entry that replaces one of the same learner, class
  and category, once, with a reason. The audit names corrections and grades for locked periods by codes
  (`correction`, `locked_period`), never the reason's words; the reason stays on the entry.
- **Locking** (`grade.lock_period`): work dated before the lock is recorded only with a reason; a lock never moves back
  (a trigger run as the caller, with the owner's bypass for the erasure).
- **Worked out, never stored** (src/features/gradebook/domain/book.ts): the entries that count are those no later
  entry replaced; a category's mean is the mean of its entries; the final grade is the weighted mean of the categories
  that have entries (their weights rescaled), rounded to a basis point. `grade.get_gradebook` returns it per learner
  with each category, in basis points and in the class's scale, and whether it passes.
- **Outcomes** (`report.get_outcome_progress`): per learner and outcome, the mean of the entries tagged with it,
  mastered at or above the class's threshold.
- **Who reads:** a class's teachers and the tenant's managers everyone's; a learner their own; a guardian their
  child's (the relation `guardian_of`). Row-level security keeps the same rules.
- **Erasure:** the learner's entries go; who recorded others' entries, set a gradebook or made a scale stays,
  anonymised. Events (`GradeCategoriesDefined`, `GradeScaleDefined`, `GradeRecorded`, `GradesLocked`) carry ids only.

## Consequences

- The gradebook evaluates learning outcomes (AI Act Annex III point 3(b)) but is no AI system: every number is the
  teacher's or a mean of them. The technical file says so; a function that proposes grades would get its own section.
- A tenant's scale is never changed or deleted once made, so old conversions stay true; a new one is made instead.
- Screens come in UI-2 (PR 19); the pending-work board is the second part of PR 16. The screens of UI-2 (src/features/gradebook/ui/inst-*.ts, #/inst/grades/class/…) show the gradebook per class, record and correct a grade with a reason code and a note (kept as "<code>: <note>" in the entry's reason), set up categories, the scale and the threshold, make a tenant's own scale, lock a period, and show a learner's grades and outcome progress.
- Phase 2 review, round 1: a group's grade on an assignment is each member's (docs/adr/039), so `grade.record` from an
  assignment takes the newest grade whose submission is the learner's or names them among its members.
- A numeric scale rounds a value once, to its decimals, and decides passing on that shown value: a label and its
  verdict never disagree ("10.0 / 20 · not passed" cannot happen).
- A correction keeps the date of the entry it corrects unless it names another, so it stays in that entry's period.
- A lock covers entries, not the weights and the scale: the final grade is always worked out with the current ones, so
  changing them after a lock moves the finals of the locked period too; the audit marks such a change `locked_period`.
- A period is locked once it is over: `grade.lock_period` refuses a time after now (`lock_future`).
- Outside the class's teachers and the managers, a gradebook is read only for a learner of the class or one who has
  grades in it (the person themselves, or a guardian's child); the database still lets every member read a
  gradebook's categories and scale, which are no secret.
- Phase 2 review, round 2 (R2-S2-09, R2-S3-08): `grade.get_gradebook` names, for each learner, the published
  assignments of the class the teacher excused them from (`excusedFrom`), and carries the class's title
  (`classTitle`) for anyone it answers, a guardian included (read through the board's read model, as a guardian reads
  no class otherwise).
