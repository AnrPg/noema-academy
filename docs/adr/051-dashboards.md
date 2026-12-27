# ADR 051 · The dashboards per role: tiles that name their source, no number under five learners

* **Status:** accepted (2026-12-23); phase 2 of docs/plan/INSTITUTIONS_PLAN.md, plan G1-DASH (PR 18).
* **See:** ADR 010 (contracts), 045 (the gradebook), 046 (the pending-work board)

## Context

Learners, guardians, teachers and the managers of a small practice each want one page of numbers: how am I doing,
how is my child doing, how is my class doing, how is the practice doing. The plan asks that every number say where it
comes from, that a guardian see only what they may, and that no number stand on fewer than five learners.

## Decision

- **One operation, a part per role** (`report.get_dashboard`, like the board): `own` (each class the person learns
  in now, and each with their grades or work: a class left or finished with nothing of theirs is no longer theirs to
  read, phase 5 review 1 S2-17), `wards` (each learner they are the guardian of), `teaching` (each class they teach; every class for a manager)
  and `tenant` (a manager's, when no class is asked). A part appears only for the ways the person stands in the tenant.
- **Tiles that name their source** (src/features/analytics/domain/dashboard.ts): each tile carries the operation and
  input that show the records behind its number (`grade.get_gradebook`, `report.get_outcome_progress`,
  `report.get_pending_work`, `class.list_spaces`), the formula (`count`, `mean`, `share`, `final_grade`,
  `mastered_of`) and how many records it counts. The screens open that operation when a number is tapped; the gate
  checks that calling it gives the same number.
- **Tiles:** a learner's (and their guardian's) final grade, outcomes mastered of those tested, and work to grade,
  open, late and missing; a class's learners, graded learners, mean final grade, share passing, each outcome's share
  mastered and its work; the tenant's classes, learners, mean final grade and work. Grades and shares are basis points.
- **Small cells:** a mean or a share about fewer than five learners carries no number (`missing: small_cell`); counts
  of learners and of work items stay, since the same readers see those one by one already.
- **Nothing stored:** the dashboard is worked out from the gradebook's entries and the board's facts on each read, as
  the person named in the unit of work, so row-level security keeps the readers and a correction shows at once. No SQL
  of its own, no event, no audit (a read).
- The gradebook port gains `entriesOf(tenantId, learnerId)`: a learner's entries in every class, for their own and a
  guardian's part (a guardian sees no class space, so the classes come from the entries and the board).

## Consequences

- The learning log's numbers (time studied, streaks) are not on a guardian's dashboard: they enter only through the
  learner's share contract, in a later part, as a tile with its own source.
- Screens come in UI-2 (PR 19): each tile is a number, its label in the UI languages and a link to its source. The dashboard is the home of the grades area (#/inst/grades, src/features/gradebook/ui/inst-dashboard.ts); a tile whose source has no screen of its own (the tenant's class list and gradebook) shows its number with ⓘ naming the formula and the records.
- Phase 2 review, round 1: holding back a tile counted over fewer than five learners is a rule about display, not
  access: its source gives the same reader every learner's record anyway, and the DPIA's G1-DASH says so. The class picture's
  misconception map names only options whose own cells are shown and counts the others (`hiddenOptions`).
