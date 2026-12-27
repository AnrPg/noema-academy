# ADR 086 · Homework load across a learner's classes, and a short oral check instead of proctoring

* **Status:** accepted (2026-12-26); plan task S1-ASG of phase 4 (docs/plan/INSTITUTIONS_PLAN.md, codes Ε8, Ε9); the
  owner's decisions for phase 4 (the school sets load limits per year group, a unit only lowers them; the load is counted
  across all of a learner's classes from the estimated time and the due dates; work over a limit is not refused: a warning
  before publishing, publishing takes an explicit acknowledgement, and that it went over is recorded with an event;
  authenticity without proctoring, camera, voice or AI detection verdicts: the teacher flags work for a short oral check,
  schedules it, records notes after the talk, and the outcome is the teacher's judgement with a reason; nothing goes to the
  family without a person's action) and the owner's choices for the screens (A: the warning before publishing; B: a
  calendar per class and per learner, and the list of open checks with their state; C: a heat map per year group, and
  "after the talk: notes").
* **See:** ADR 010 (contexts: C7 assignments, C8 submissions), 013 (outbox), 016 and 039 (the switches), 023 (retention,
  erasure, export), 073 (the tenant's own words for class and unit), 075 (units, the closure table and the roles given in
  them), the assignments of A1-ASG (src/features/assignments).

## Decision

### Extending the assignments, not a parallel system

- An assignment gains `estimatedMinutes` (1–600, or none) and `workKind` (`homework` or `test`), set when it is made or
  with `assign.set_estimate` (any time; a teacher of the class or a manager). Work with no estimate counts 0 minutes and
  is shown as not estimated. A copy from the school's library starts with no estimate (the teacher of the new class sets
  it).
- The load is read from the assignments that exist: published work addressed to the learner (all of the class, or the
  learner named), not excused (a variant's `excused`), counted on the learner's own due time (a variant's extra days, an
  extension) — in the tenant's time zone, a week from Monday to Sunday — across every class the learner is in now
  (`inst.learner_load`, security definer: a teacher of one class weighs the learner's work in the others, which they may
  not read).

### Limits

- `inst.load_limits`: per unit of the school's tree (S1-HIER) and scope, any of `minutesPerDay` (≤ 1440),
  `minutesPerWeek` (≤ 10080), `testsPerDay` (≤ 20), `testsPerWeek` (≤ 50); at least one set. Scope `school`: the school's
  defaults for that unit (a year group, a section), set by a manager. Scope `unit`: the unit's own, set by whoever holds
  `unit.manage` there (or a manager), and **only lower**: never above any limit on the unit's `school` row or on any unit
  above it (`limit_raises`). The domain refuses it (`raises`) and the database refuses it again (trigger
  `inst.load_limit_check`, whoever writes, a manager too).
- What holds in a unit is the lowest of every limit on it and above it, measure by measure, with where each comes from
  (`assign.get_load_limits`). What holds for a learner is the lowest over every unit of their classes.
- Every member of the school reads the limits; `assign.clear_load_limits` removes a unit's own (back to what holds above).

### The warning, and publishing over a limit

- `assign.check_workload` (screen A): for the work and every learner it goes to, the minutes and tests of its due day and
  week with the work added, against their limits; every learner, day and measure it takes over a limit (only the measures
  the work adds to: a test does not count against the minutes it does not take).
- `assign.publish` weighs the work again. Over a limit it is **not refused**: without `acknowledgeOverLimit: true` it
  answers `input.constraint` with rule `over_load_limit` (how many learners, on how many days); with it, the work is
  published, the audit entry carries `over_load_limit`, `inst.load_overrides` keeps the record (counts, days and measures,
  no learner named), and the event `AssignmentPublishedOverLimit` is emitted besides `AssignmentPublished`.
- The switch `workload` off: nothing is weighed and publishing is as before; the views answer `switched_off`.

### The views (screens B and C)

- `assign.get_class_load`: the class's learners, each with their days (minutes, tests, pieces not estimated, the
  measures over, each piece of work) and weeks, and their limits. Its teachers, a manager, or whoever oversees the class's
  unit (a role there or above that allows `learner.view`). Work of another class shows by its class, minutes and kind
  only; its title and id only to whoever teaches that class or manages.
- `assign.get_learner_load`: one learner across their classes: the learner themselves, a manager, or a teacher of one of
  their classes. Guardians do not read load views.
- `assign.get_unit_load` (the heat map): for each class below the unit and each day, how many learners go over a limit,
  the most and the median minutes and the most tests — counts only, nobody named — and the work published over a limit
  there. A manager, or whoever oversees the unit.
- A span is 1 to 42 days; at most 2000 learners in one view.

### The short oral check (authenticity)

- No proctoring, no camera, no voice recording, no AI detection and no verdict by a machine. A teacher of the class (or a
  manager) **flags** handed-in work for a short talk with a reason (`assign.request_oral_check`; `not_handed_in`
  otherwise; one open check per piece of work, `oral_check_open`), **schedules** it (`assign.schedule_oral_check`: a time
  ahead, 5–30 minutes, a place; moved while scheduled), and **after the talk** records notes and their judgement —
  `explained`, `partly` or `not_explained` — with its reason (`assign.record_oral_check`; not before the time,
  `talk_in_past`). An open check may be called off (`assign.cancel_oral_check`). States: flagged → scheduled → done, or
  cancelled; each change in the name of whoever makes it, at the revision it was read (`expectedRevision`).
- Before the talk the teacher may read how the work came together (`assign.get_writing_history`): when it was started,
  its files, when it was handed in, by which clock, offline or late, how long its text was — facts, never the text and
  never a score of authenticity.
- `assign.list_oral_checks` (screen B: the open checks with their state) and `assign.get_oral_check`. The learner sees their
  own check only once it is scheduled, and then only when, how long and where — never why it was asked, the notes or the
  judgement. The app tells nobody: the teacher tells the learner; **nothing goes to the family** (no notification, no
  guardian read).
- `inst.oral_checks` and its trigger `inst.oral_check_check` keep the same rules in the database (handed-in work of the
  same class, assignment and learner; one open per piece of work; the states; what it is about and why it was asked never
  change; the revision grows by one).
- The switch `oral_checks` (default on) holds every operation of it.

### Events, audit, retention

- Events (ids only, never what was written): LoadLimitsSet, LoadLimitsCleared, AssignmentEstimateSet,
  AssignmentPublishedOverLimit, OralCheckRequested, OralCheckScheduled, OralCheckRecorded, OralCheckCancelled. Every
  command is audited; a refused raise of a limit is audited with its rule.
- Retention: a new category `oral_checks` (default 365 days, 30–1825), counted from the day a check was closed; an open
  check stays. A check goes with the work it is about (the foreign key's cascade, so the category `submissions` bounds it
  too).
- Erasure: a learner's oral checks go with their notes; what a person did as staff (asked, scheduled, recorded, called
  off a check; set a limit; published over a limit) stays for the school, anonymised. Export: the oral checks of the
  person's work are a part of their export (`oral_checks`); limits and the over-limit records are staff's acts and name no
  learner.

### The contract

- Migration 050_workload.sql: the assignment's two columns, `inst.load_limits`, `inst.load_overrides`, `inst.oral_checks`,
  their triggers, `inst.learner_load`, the features `workload` and `oral_checks` added to the list of switches; row-level
  security generated from `TABLE_POLICIES` (090).
- Port `WorkloadStore` (src/ports/workload.ts) and `AssignmentStore.setEstimate`, with memory and Postgres adapters and the
  contract src/ports/contract/workload.contract.ts. A rule a trigger raises by name (`RAISE … CONSTRAINT`) reaches the
  caller as that rule: the driver names it `constraint_name`, which src/adapters/postgres/errors.ts now reads.
- Operations (none over MCP: limits, estimates and checks are a person's acts): assign.get_load_limits,
  assign.set_load_limits, assign.clear_load_limits, assign.set_estimate, assign.check_workload, assign.get_class_load,
  assign.get_learner_load, assign.get_unit_load, assign.request_oral_check, assign.schedule_oral_check,
  assign.record_oral_check, assign.cancel_oral_check, assign.list_oral_checks, assign.get_oral_check,
  assign.get_writing_history; assign.publish takes `acknowledgeOverLimit`.
- Words: i18n/inst-assign (`inst.assign.load.*`, `inst.assign.oral.*`) in the five languages, the tenant's own word for a
  class and a unit as `{classWord}` and `{unitWord}`.

### Review round 1 (S2-21)

- **The load's week is the tenant's.** A week starts on the first day of the tenant's week (`weekStart` of its settings,
  ADR 049: Monday or Sunday), as office hours do, not always on Monday: `weekOf(day, weekStart)` and the tenant's calendar
  (`LoadCalendar`: its time zone and its first day) in `loadByLearner`, `conflicts` and the views; `weeks[].week` is the
  week's first day.
- **Extra days are calendar days.** A variant's extra days move the due time to the same wall-clock time that many days
  later in the tenant's time zone, not by whole 24-hour spans, so a daylight-saving change between never moves the work
  by an hour or onto another day's load. One rule everywhere a learner's own due time is worked out:
  `laterOnCalendar` (src/contracts/assignments.ts) in the domain (`effectiveDue`) and the memory adapters, and
  `inst.local_days` with `inst.tenant_zone` (013_assignments.sql) in the database (`inst.learner_load`,
  `inst.pending_work`, `inst.submission_latest_due`, the due bound of a learner's assignments). A wall time the clock
  passes twice is its first passing; one it skips is read with the offset before the jump, as everywhere else.
- `inst.tenant_zone` reads the tenant's saved time zone, else its country's default, from the same list as
  `defaultOrgSettings` (src/contracts/org.ts); the gate tests/homework_load.js checks the two lists agree.

### Review round 2 (S2-R2-11)

- **Shifts that are not whole hours (S2-R2-11).** `inst.local_days` (migration `070_phase4_r2_features.sql`) tries the
  wall time with the offsets of the day before, the day itself and the day after, and keeps the earliest that reads back
  to that wall time; a skipped wall time takes the offset before the jump. So Lord Howe's 30-minute change and Athens'
  hour give the same answers as `laterOnCalendar`; `inst.learner_load` reads the tenant's zone once. The country list of
  `inst.tenant_zone` stays a copy of `defaultOrgSettings`, checked by the gate.

## Consequences

- A school sees and limits the total load on a learner, whoever sets the work; a teacher is warned and decides, and the
  school sees where it was decided to go over.
- Authenticity rests on a conversation between a teacher and a learner and the teacher's reasoned judgement; no machine
  verdict about a minor's work is ever made or stored.
- The screens (UI-4) build the warning, the calendars, the heat map and the list of checks on these operations.
