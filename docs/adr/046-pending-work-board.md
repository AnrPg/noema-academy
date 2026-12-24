# ADR 046 · The pending-work board: a read model read when asked, one board per person

* **Status:** accepted (2026-12-23); phase 2 of docs/plan/INSTITUTIONS_PLAN.md, plan A1-BOARD (PR 16, second part).
* **See:** ADR 010 (modular monolith), 035 (assignments), 036 (submissions), 037 (rubrics and grades), 038 (versions),
  039 (group work), 040 (peer review), 045 (gradebook)

## Context

Teachers need one place that says what waits for them: work handed in and not graded, learners who are late, work that
will not come any more. Learners need the same for their own work, and guardians want to know whether their child is
behind. The plan asks for a board per role, updated within 5 seconds of a hand-in, as a CQRS read model in the analytics
context (C19), additive and hidden when a tenant is switched off.

## Decision

- **A read model with no copy.** The board is read from the assignments' own tables when asked
  (`cloud/sql/institutions/023_pending.sql`, `inst.pending_work`): one row per published assignment and learner it
  addresses (the class's current learners, those it names, and the authors of work already started), with the learner's
  own due time (an asked-again version's, else an extension's, else the assignment's plus the variant's extra days),
  where the work stands and the newest version that has a grade. Nothing is copied, so nothing lags: a hand-in shows at
  the next read, inside the same database. No projection table means no table to fill again, erase or keep in step;
  two indexes serve the reads. The analytics context reads these tables through its own port (`PendingWorkStore`) and
  never writes them (ADR 010).
- **Where work stands** is worked out by the domain at the time of the read (src/features/analytics/domain/pending.ts),
  with the late policy's own Strategy (ADR 035): `to_grade` (handed in, its version not graded), `open` (not handed in,
  not due yet, or an asked-again version with no due time), `late` (past due, still taken) and `missing` (past due, no
  longer taken). Graded work leaves the board. A group's one hand-in is one item naming its members.
- **One board per person** (`report.get_pending_work`, scope `report:read`), with a part for each way they stand:
  `teaching` per class they teach (every class, for a manager): the counts of each kind and the items to act on (to
  grade, the oldest hand-in first; missing and late, the earliest due first); `own`: their own work and the peer reviews
  they still have to write; `wards`: for each learner they are the guardian of, where that learner's work stands. Each
  list holds at most 200 items; the counts are always whole. `classId` narrows it to one class.
- **Who reads what.** `inst.pending_work` runs as the caller, so row-level security of the assignments' tables decides,
  as everywhere else: a class's teachers and the tenant's managers the class's work, a learner their own (the API asks
  for the caller's own rows only). A guardian may read no assignment or submission, so `inst.pending_ward_work` (a
  security definer) answers only a guardian of the learner (the relation `guardian_of`, in an active membership), with
  the assignment's title, due time and where the work stands: never the work's ids, text, files or grade.
- **Switched off** (the plan's rollback): once a tenant is switched off only its managers read the board; the data stays.
- Reading the board writes nothing: no audit entry and no event.

## Consequences

- The acceptance (under 5 s from a hand-in) holds by construction; the gate `tests/pending_board.js` measures it with a
  class of 30 learners and 40 assignments, and checks every kind, role and refusal over the bus. The contract
  (src/ports/contract/pending.contract.ts) runs on memory and on PostgreSQL as the API's role.
- A guardian now sees the titles and due times of their ward's assignments and whether each was handed in, late or
  missing. The DPIA records it; a tenant that does not want it removes the guardian relation.
- If the reads ever grow too slow for a whole school, a projection table fed by the outbox can replace the function
  behind the same port without changing the operation.
- Screens come in UI-2 (PR 19); the dashboards per role (G1-DASH) build on this board. The board's screen is #/inst/grades/board (src/features/gradebook/ui/inst-board.ts), with a part per way the person stands.
- Phase 2 review, round 1: the board forgets. Work due more than 60 days ago (`PENDING_WINDOW_DAYS`) and never handed in
  is no longer late or missing; work waiting for a grade stays until it is graded. `inst.pending_work` takes the window
  (`p_since`) and reads only assignments due in it, extended into it, or with work handed in or asked again, so a read
  no longer scans the tenant's whole history; the newest graded version is a lateral read by its index.
- A teacher excuses a learner from an assignment with `assign.set_variant_for` (`excused`): the work is then not
  pending for them (not open, late or missing); work they hand in anyway is graded as usual, and their own list shows
  `excused`.
- A guardian's part of the board and of the dashboard names the ward's classes with their titles
  (`inst.ward_classes`, security definer: only the learner's guardian, only the classes they are enrolled in now, only
  id and title), since a guardian reads no class otherwise.
- The board and the dashboards read the person's standing in all classes at once (`ClassroomStore.standings`), not
  two queries per class; `class.list_spaces` does the same.
- Phase 2 review, round 2 (R2-S2-02, R2-S2-15): the window bounds the rows read, not only the assignments. An
  assignment is read when the learner's own due time can fall in the window (the assignment's, an extension's, a
  variant's extra days), when an asked-again version is due in it, or when work handed in waits for its grade; of
  those, a row is returned only when its learner's own due time is in the window or their work waits for its grade.
  Work handed in and graded long ago no longer keeps its assignment, and its roster, on every read (`032_features_r2.sql`).
- Phase 2 review, round 2 (R2-S2-09): excused work is no longer dropped without a trace. It is listed with `excused:
  true` (its kind says where it would stand) and counted apart, under `counts.excused`, never under open, late or
  missing; every item says whether it is excused.
