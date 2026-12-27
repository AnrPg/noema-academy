# ADR 096 · The school's learning aggregates: coverage of outcomes and results by unit, k-anonymous, no teacher ranked

* **Status:** accepted (2026-12-26); plan task LX-INST of phase 4 (docs/plan/INSTITUTIONS_PLAN.md, code Ξ29); the owner's
  rules for phase 4 (at least 5 learners in every aggregate; teachers are never ranked by their learners' results; no
  learner's own data in these views; nothing an AI concludes reaches anyone without a person's approval) and the owner's
  choice of screens: a goal coverage table (A, the default), with a heat map of units × outcomes (B) and a trend over the
  term (C).
* **See:** ADR 010 (context C19, analytics), 013 (events), 015 (authorisation), 016 and 039 (the switch
  `programme_learning`), 018 (share contracts), 023 (retention and erasure), 030 (the worker), 047 (the class picture,
  LX-CLASS: K = 5), 048 (voided exercises, the worker's read model), 060 (learning outcomes and their maps), 075 (units and
  roles per unit), 080 (a class's syllabus), 087 (exam blueprints), 090 (approved diagnoses); S1-REP (ADR 095: the school's
  reports area, whose `report.refresh` asks for a refresh of these).

## Context

A school's managers and the heads of its departments ask how the school covers its learning outcomes: which classes teach,
set work on and examine each one, where the learners stand on it, how that moved over the term, and where the gaps are
(Ξ29: «κάλυψη στόχων, παρανοήσεις προγράμματος, αποτελεσματικότητα πολιτικών»). The data is there — outcomes and their maps
to items (PD2-PLAN), lesson plans, syllabi (D1-SYL), assignments, exam blueprints (S1-ASM), person-approved diagnoses after
final exams (LX-EXAM), the answers learners share with their classes (E1-SHARE) — but it is every learner's, and a
department of one class is that class's teacher. The class picture (LX-CLASS, ADR 047) is for a class's teachers; this is
the view above the classes.

## Decision

### A read model the worker works out (materialised, refreshed daily)

- **Why materialised.** The readers are not entitled to the raw evidence (a head of a department reads no learner's shared
  answers), a school's evidence is large (every class's answers of a term), and fixed groups computed in one place are the
  best defence against differencing: a reader can only pick a unit and outcomes, never a set of learners, a class or a
  time span. So, as LX-QUAL (ADR 048), the worker reads the evidence through functions refused to a person and keeps only
  counts.
- **When.** `noema.worker.programme` (every 15 minutes) takes the tenants due a run: a school structure (a root unit), the
  switches `school` and `programme_learning` not off (the tenant's, then the platform's), and no run, a run a day old, or a
  refresh asked for at least an hour after the last run (`PROGRAMME_LIMITS.refreshEveryMs`, `minGapMs`). A run replaces
  the tenant's rows whole, with the event `ProgrammeLearningRefreshed` (counts only) in the same transaction; a refresh
  asked for while a run was worked out stays asked for. One tenant's failure does not stop the others.
- **A tenant that keeps failing does not hold up the others** (phase-4 review S1-03). A failed run is recorded in
  `inst.programme_failures` (one row per tenant, worker-only, cleared by the next run saved, `inst.programme_failed`); the
  tenant waits `minGapMs` after it and goes after the tenants not tried since. One pass takes batches until none is due or
  `PROGRAMME_LIMITS.passMs` (10 minutes) is up, each tenant at most once, so a backlog larger than a batch is worked off in
  one pass.
- **Tables** (`059_programme_learning.sql`): `inst.programme_runs` (one per tenant: the window, counts, `cut`,
  `computed_at`, `requested_at`), `inst.programme_coverage` (unit × outcome), `inst.programme_cells` (unit × outcome or `''`
  × week). No column names a learner or a person. The API's role only reads them.

### The window

- The term of the school's own calendar (the root unit's periods of kind term, S1-HIER) that holds today, an open one
  first; else the last term that ended; else the last 16 weeks. It ends today at the latest, is cut into weeks from its first
  day in the tenant's time zone (LocalDays, ADR 080) and holds at most 60 weeks.

### Coverage (A)

- Per class and outcome, four ways: **syllabus** (a step of the class's syllabus whose id is the subject of an item mapped
  to the outcome, or a subject under it, as share terms read subjects — the server reads no Roadmap, so this is the only
  link a syllabus has to outcomes), **planned** (a published lesson plan of the class serves it), **assigned** (a published
  assignment from a pack names an item mapped to it, or is the whole pack), **examined** (an exam of the class, or of a unit
  above it, not cancelled, whose blueprint has a cell on it); `taught` = syllabus or planned. Per unit: how many of its
  active classes (its own and below) do each. Coverage is about teaching, not about learners, so a class's own row is kept
  (a head sees which classes do not teach an outcome yet); it is never compared with results.

### Results, never per class or per teacher

- **Where a learner stands on an outcome at a moment:** the newest **person-approved** exam diagnosis (LX-EXAM) with
  evidence on it; else their last answers on the items mapped to it (at least 2 items; mastered from 80 % right,
  developing from 50 %, else not yet — LX-EXAM's thresholds); else no evidence. Drafts never count. Exercises the
  content-quality analysis voided (ADR 048) count for nothing. Fixed rules, no model, no AI.
- **Evidence counts in a unit when it comes from one of the unit's classes** (a shared answer names its class, a diagnosis
  the learner's class). Results are kept only for **units above the classes** (the school, sections, departments, other
  units): a class is its teacher's, so no class has results here, and a class unit as scope answers only coverage
  (`class_unit` for B and C).
- Per unit and outcome (and `''`, every outcome together, counting pairs of a learner and an outcome): for each week the
  cohort's counts mastered, developing, not yet and none; at the end of the window also how many states came from exams and
  from practice.

### k-anonymity and differencing (the owner's rule: at least 5, for every aggregate)

A cell is held back — it keeps only its reason, and every week of it with it — when:

1. **few_learners:** fewer than 5 learners (K, as LX-CLASS);
2. **one_teacher:** its evidence comes only from classes one teacher teaches all of (the class's maker, its teachers, its
   co-teachers): such a cell is that teacher's learners' results, and teachers are never ranked;
3. **differencing** — checked until nothing changes, the smaller cell going first (then the deeper unit):
   - a unit **minus a shown unit below it**: the learners left must be none, or 5 or more from more than one teacher;
   - a unit **minus every shown unit below it** (the residue: the units below held back and the classes right under it);
   - **two units beside each other sharing 1–4 learners** (a learner in classes of both).
   The checks run on the sets of learners, not on counts, so a learner in two departments is counted right.
- **Over time:** the trend follows one **fixed cohort** — the learners with a state at the end of the window — and counts
  them every week (none while they had no evidence yet), so two weeks never differ by who is counted; a cell held back at
  the end is held back every week.
- **Across runs (the residual risk):** a reader who keeps the figures of one day and compares them with the next could
  see a count move when one learner's evidence changed. The API never serves an older run, a run is made at most once a
  day (or once within the hour of a refresh being asked for), so many changes fall into one step, and every cell still
  needs 5 learners from more than one teacher. The DPIA records this risk as low and accepted.
- **No other filter:** the operation takes a unit, a framework, an outcome and a page; nothing selects learners, classes,
  teachers or dates, so no question can be narrowed to isolate a learner.

### The operation and its views

- `report.get_programme_learning` (query, scope `report:read`, server, not served to agents): `view` coverage (A, the
  default: per outcome of a page, the unit's coverage, its result at the end of the window and its gaps; with `outcomeId`,
  the classes one by one, coverage only), heatmap (B: the unit and the units right below it × a page of outcomes; the share
  mastered and the share of classes teaching it), trend (C: week by week, every outcome together and, with `outcomeId`, one
  outcome). Outcomes come in the school's order (framework, code), units by name: **never sorted by a result**. Before the
  first run it answers `pending`; a run older than three days is `stale`.
- **Gaps** (fixed thresholds, suggestions for a person): `not_taught` (no class teaches it), `not_assessed` (no assignment
  and no exam), `no_evidence` (no result shown), `low_mastery` (fewer than half master it).
- **Who reads:** the tenant's managers (every unit) and whoever's role in the unit or above it allows the new unit action
  **`learning.overview`** (a head of a department: a built-in unit admin, or a role the school defines with only this
  action), as authorize() decides; row-level security says the same for the rows (`unitMay`). The run's window and counts
  are the tenant's staff's. Learners, guardians and teachers without such a role read nothing; refusals are audited.
- **Switch:** `programme_learning` (default on, Ξ29), with `school`: off, the operation is refused with `switched_off` and the
  worker makes no run; the last run stays.

### People decide

- Nothing here is produced by AI: counts with fixed thresholds. Should a narrative of these figures ever be drafted by an
  agent, it reaches nobody until a person approves it (the owner's rule; ADR 024's decision record) — not built here.

### What the integrator wires (S1-REP)

- S1-REP's reports area lists this report as a tab: `PROGRAMME_REPORT` (src/contracts/programme.ts: its id, operation,
  views, default view).
- S1-REP's `report.refresh` calls `requestProgrammeRefresh(tx, tenantId, now)` (src/features/analytics/application/
  programme.ts): it asks for the next run (a manager, or whoever may overview the root unit; false otherwise), and the
  worker answers within the hour. Its `ReportRefreshed` event stays S1-REP's.
- Wired at the merge of phase 4: `programme_learning` is in `REPORT_KINDS` and `REPORT_SOURCES` (one row per unit of the
  scope, no class row: the school's outcomes, those taught and examined, and the learners and their shares on every outcome
  together as the last run kept them, a cell the run held back suppressed), 059 adds the kind and the audience `learning`
  to the checks of `inst.report_snapshots`, and `report.refresh` of it calls `requestProgrammeRefresh`.

### Erasure, export, retention

- The rows hold no personal data. The erasure's step `enrolment` (006_retention.sql) asks for a refresh of the tenant's
  run, so the next run (within the hour) leaves the person's shared answers and diagnoses out; the receipt counts it as
  `programme_recounted`. No new retention category, nothing to export.

## Consequences

- Migration `059_programme_learning.sql` (three tables under row-level security, the worker's functions also moved to
  `noema_worker` when it exists, the switch and the unit action in the lists other files check), the generated policies in
  `090_policies.sql`; ProgrammeStore and ProgrammeWork with memory and postgres adapters and their contract; one operation,
  one event of the worker; the unit action `learning.overview`; i18n `inst-programme`; the gate `tests/school_learning.js`.
- Compliance: RISK_MAP (no AI system; aggregates informing a school's teaching, Annex III point 3 context), DPIA §6,
  record P35.
- Screens come with UI-4.
- Not covered: syllabus steps that are not subjects of mapped items, assignments from the item bank (their items carry
  outcomes in S1-ASM's bank, not in outcome maps) and the misconceptions of a programme across classes (LX-EXAM keeps them per
  exam): left for later, the views say nothing about them rather than guess.

## Addendum (phase 4 review, S3-04): misconceptions and policies

The owner chose the School-wide learning views B "Misconceptions that persist" and C's third tab "Policies that worked"
beside the coverage table (A, still the default). `report.get_programme_learning` 1.1.0 adds two views; nothing earlier
changes.

- `view: 'misconceptions'`: the worker reads the misconception codes of the window's approved exam diagnoses (LX-EXAM: the
  codes staff tagged the chosen distractors with) through `inst.programme_misconception_codes` (migration
  `065_programme_misconceptions.sql`, a separate function so that 059 stays re-runnable) and saves, per unit and code, the
  unit's classes where it was seen of those with a diagnosis, the learners who showed it and those whose latest diagnosis
  still shows it (at most 50 codes a unit), in the table `inst.programme_misconceptions` under row-level security (read as
  the other programme tables, written only by the worker). Every code goes through the same suppression as a cell: under 5
  learners, one teacher's classes alone, or a small group given away by subtraction, and it is held back with its reason.
  The codes are the bank's own identifiers; the screen turns them into words and links to the course library's
  activities for them.
- `view: 'policies'`: the pedagogy policies in force week by week (ADR 064's runtime: the last published before the week
  ends, else `catalogue-defaults`) and the unit's share mastered over every outcome together at the first and last week of
  each stretch, read from the trend cells the run already keeps. It is a change while a policy was in force, never a cause,
  and the screen says so; it is never per class or teacher and never ranked.
- A class unit gets only the coverage view (`class_unit`), as before for the heat map and trend.

## Addendum (phase 4 review, round 2: S2-R2-06, S2-R2-08, S2-R2-09, S2-R2-12)

- **A policy's stretch starts from the week before it (S2-R2-06).** The share mastered at a stretch's start is read at the
  last week before the policy came into force (the opening state, 0, for the first stretch), so the change shown is the
  change while it was in force.
- **Codes and diagnoses in one read (S2-R2-08).** The worker reads each approved diagnosis with its misconception codes
  from one function, `inst.programme_coded_diagnoses` (migration `067_phase4_r2_features.sql`), in place of
  `inst.programme_diagnoses` and `inst.programme_misconception_codes`, so the codes always belong to the row they are read
  with.
- **Few learners who still show a code are not counted out (S2-R2-09).** "Still shows it" is shown only when it is 0 or at
  least 5 learners; otherwise the view says `stillFew` and gives no number or share.
- **The last week ends at the run (S2-R2-12).** A week's end is the earlier of its own end and the time the run was
  computed, so a policy published after the run does not count as in force in its last week.

### Screens of review round 2 (integration)

- The misconceptions tab lists one that fewer than five learners still show (`stillFew`) among those that persist, after
  those with a share, with "fewer than 5 still after teaching" and no number.
