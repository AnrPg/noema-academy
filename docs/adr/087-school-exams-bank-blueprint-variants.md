# ADR 087 · A school's exams: an item bank, blueprints, variants from a seed, accommodations and oral sheets

* **Status:** accepted (2026-12-26); plan task S1-ASM of phase 4 (docs/plan/INSTITUTIONS_PLAN.md, codes ΣΤ1, ΣΤ2, ΣΤ3,
  ΣΤ4, ΣΤ8); the owner's decisions for phase 4 (no proctoring: no camera, voice or emotion inference; nothing an AI
  produced reaches a learner or a family without a person's approval; teachers are never ranked by their learners'
  results).
* **See:** ADR 010 (contexts: C8 assessment, C3 the learner's record), 013 (outbox), 016 and 039 (the switch `exams`), 020
  (event catalogue), 037 (rubrics: criteria × levels), 060 (learning outcomes and their levels), 075 (units, roles given in
  them, calendars and rooms), 077 (the student record and its accommodations).

## Context

A school sets exams for a term: written, oral or practical, for a class or every class of a unit, on a school day, in
rooms. Fair exams need a blueprint (which outcomes at which level, how many items each), a bank big enough to fill it, and
papers that differ between learners but are equally hard; accommodations from the learner's record (extra time, a reader,
a separate room) have to reach the exam, and one that changes what the exam measures needs a person's decision and leaves
a mark on the result. Watching learners by camera is not an option (the owner's decision); different papers and a short
oral check of some learners stand in for it.

## Decision

### Reuse, not a parallel system

- **Rooms, terms and the calendar are S1-HIER's** (ADR 075): an exam belongs to a period of kind `term`, its day must be a
  school day of the calendar of its unit (and the units above), its start is a wall-clock time of the tenant's zone, and
  its rooms are `inst.resources` reserved through `inst.reservations` (no double booking: the clash is named).
- **Accommodations are S1-ENR's** (ADR 077): read with `readAccommodations` and the record's FieldCipher, as they hold on
  the exam's day in the setting `exams`, with `measurementFlags` saying what of the measured constructs each changes. The
  missing write is added there: `enrol.set_accommodation` adds, changes or removes one accommodation at the revision of
  the part (support staff or a manager), event `AccommodationChanged` (ids only).
- **Learning outcomes are PD2-PLAN's** (ADR 060), with their levels along a taxonomy's dimension (`cognitive-process` →
  `apply` unless a blueprint names another); **rubrics are A1-ASG's** (ADR 037): criteria × levels with points in halves,
  checked by `rubricProblem`.
- **Learners are the class's current enrolments** (phase 2's class spaces, every class below a unit for a unit's exam).

### The exam and its views

- `inst.exams` (`ex_…`): its term, class or unit, title, kind, what it measures (`CONSTRUCTS`), minutes, day and start (and
  the instant), rooms and the reservations it holds; `draft` → `scheduled`, or `cancelled` (rooms given back). Every
  member reads the header; a learner sees their classes' exams in the list (`assess.list`: by term, class, unit, kind, a
  span of days) and the calendar (`assess.get_calendar`: day by day in the tenant's zone, the caller's own classes by
  default, or a class's, a unit's, a room's; at most 400 days).
- `inst.exam_plans`: what makes it — the blueprint, the delivery, the rubric, the seed and the generation — read and
  changed only by its staff: a teacher of its class, a role allowing `learner.assess` in its unit or above, the managers
  (one row rule, `examStaff`, for every table of the exam).

### The item bank

- `inst.exam_items` (`xi_…`) and `inst.exam_item_versions`: an item is kept by a unit (or the whole school) and reaches
  every class below it; it may be shared with other units (`assess.share_items`, only with units the person assesses in).
  Each version holds its kind (choice, short, open, task), stem, a choice's options and its right ones, the key or marking
  guide, points in halves, the tenant's outcomes it shows, its level per dimension, a difficulty 1–5 (the teacher's
  judgement; S1-MARK's item analysis measures it later), tags and a parametric item's parameters (`{{name}}` in the stem,
  whole numbers from min to max in steps). A change is a new version; a version is never changed and a variant names the
  version it used. Items belong to an isomorph family (one of a family per paper). The bank is the staff's: learners never
  read an item.
- Only people write items: an agent's `assess.add_items` is refused like every other change (reason `person_acts`), so
  nothing an AI drafted enters the bank unseen. Agents may read the bank and the reports.

### The blueprint (Specification) and its gaps

- A grid of outcomes × levels, each cell with its count (at most 200 items). `assess.check_blueprint` is the grid view:
  for each cell the items and families the bank has, the families it needs (its count, and one more when there is more than
  one variant, so papers can differ) and how many are short; `complete` (every cell can be filled) and `distinct`.

### Variants (Strategy, seeded generator)

- The delivery chooses the Strategy: `selection` (items chosen from the bank) or `parametric` (the same, and each
  parametric item gets its own values), one variant per learner or per seat, a tolerance of difficulty (hundredths of a
  step, default 50), shuffling of items and options, the tools allowed, and the short oral check. `releaseAfterApproval`
  is always true: results are released by a person (S1-MARK).
- The generator is seeded (cyrb128 + sfc32, integer only): the seed of a variant is the exam's secret seed and the learner
  (or the seat), so the same seed, blueprint and bank always give the same paper. Each draw fills the scarcest cells first,
  never two items of one family; of 24 seeded draws the one whose mean difficulty is nearest the bank's (each cell's
  candidates, weighted by its count) is kept. Generation is refused when a cell cannot be filled (`bank_short`, naming the
  cells) or when the variants' difficulties would differ by more than the tolerance (`not_comparable`).
- The comparability report (`assess.get_variant_report`) gives each variant's difficulty, points and whether it fills
  every cell, the spread against the tolerance and how many papers differ; `assess.compare_variants` sets two side by side
  cell by cell; `assess.preview_variant` prints one (stems with their values, options in the variant's order, the key in
  that order).
- A change of the blueprint or of the delivery drops the variants drawn so far; once the exam has begun (its start has
  passed or a sitting is under way) the papers stay as they are (`variants_locked`).
- Multistage variants (the next stage chosen by the first stage's answers) need responses, which S1-MARK brings: not here.

### No proctoring

- No camera, no microphone, no inference about a learner's face, voice or emotions. Integrity rests on different papers
  and a short oral check: the seed chooses a share of the learners (`oralCheck.percent`), who explain their answers for a
  few minutes, on a rubric of their own (sheet `check`).

### Sittings and accommodations (Decorator)

- `inst.exam_sittings`: one per learner of an exam (exam id + learner id) — the variant, the minutes, a room of their own,
  the accommodations applied (sealed with the record's key ring, context tenant|exam|learner|applied, never stored open),
  and the flags `accommodated`, `comparable`, `pending`, `oralCheck`. S1-MARK hangs responses, marks and appeals on it.
- `assess.apply_accommodations` decorates each learner's sitting with what their record says on the exam's day: extra time
  and rest breaks lengthen their minutes (and the room is held for the longest sitting when the exam is scheduled again);
  a separate room is reserved for them; one that changes nothing measured is applied at once; one that changes what is
  measured (a reader in a reading test) waits (`pending`) until a person applies it — the result is then flagged not
  comparable — or declines it; a decision holds while what it changes stays the same. Only someone who may read the
  learner's record (a teacher of their class, support staff, a manager) applies them (`accommodations_unreadable`).
- `assess.get_effective_accommodations`: per exam (every sitting the caller may read) or per learner (their exams of a
  span); the details open for whoever may read the record and for the learner and their guardians; the others see the
  minutes, the room and the flags.

### Oral and practical sheets

- `inst.exam_marks`: a level and a note per criterion, learner and sheet (`exam`: the oral or practical exam itself;
  `check`: the oral check of a written one), with the time it was given on the device. `assess.start_oral` opens the sheet
  and the sitting; `assess.mark_criterion` records marks taken offline later: the latest of each criterion wins and an
  older one is reported as superseded. `assess.get_oral_sheet` is the rubric table; a learner and their guardians see the
  sheet without marks until a person releases the results (S1-MARK's release is the extension point).

### Rules, events, switch

- Refusals are `input.constraint` with `params.rule` (`EXAM_RULES`; words `inst.exam.problem.<rule>` in i18n/inst-exam,
  with the tenant's word for a class), audited with their rule. Every command emits its event (`AssessmentCreated`,
  `AssessmentScheduled`, `ItemsAdded`, `ItemsShared`, `BlueprintDefined`, `DeliveryConfigured`, `VariantsGenerated`,
  `AccommodationApplied`, `OralStarted`, `CriterionMarked`), ids only, and is audited.
- The tenant's switch `exams` (default on, codes ΣΤ1–ΣΤ4, ΣΤ8): off, every `assess.*` operation is refused with
  `switched_off`; the data stays.

### Extension points for S1-MARK

- Marking, appeals and item analysis build on the sitting (exam + learner), the variant's items with their versions and
  values, the comparability flag, and `released` in the application (results reach learners only when a person releases
  them). Teachers are never ranked by their learners' results: no operation here compares teachers.

### Review round 1 (S2-01, S2-08, S2-09, S2-18)

- **A draw is a matching, not a greedy fill (S2-01).** Two cells can share isomorph families, and a greedy fill can spend a
  shared family on the cell that did not need it. Each draw is now a maximum bipartite matching of the cells' places to the
  bank's families, by augmenting paths (`matchCells`, src/features/assessment/domain/blueprint.ts), in the order the seed
  shuffles, so the same seed gives the same paper and each seed its own. A maximum matching fills the grid whenever any
  filling exists, so a variant is drawn for every learner whenever the bank can fill the blueprint. `assess.check_blueprint`
  runs the same matching: `complete` is true exactly when generation can succeed, and each cell's `unfilled` counts the
  places no matching can fill; `bank_short` names those cells with that count.
- **Equal total marks (S2-09).** Items of one cell may carry different points. Of the seeded draws the one with the bank's
  usual total (per cell its count × the points most of its candidates carry) wins first, then the one nearest the bank's
  difficulty; the comparability report adds `pointsSpread`, and generation is refused (`points_unequal`) when the variants
  would carry different totals, since raw scores are then not comparable.
- **Blind markers read no learner–variant link (S2-08).** Per-learner variants make each paper close to unique, so while a
  blind marking is open and the identities are not revealed, the exam's markers get no preview by learner
  (`blind_marking`), no learners of a variant in the report or the preview, and no variant on the sittings of
  `assess.get`. The staff who do not mark the exam keep these views.
- **Rest breaks follow the hours sat (S2-18).** A rest break is given for every hour begun of the extended time: 50 % extra
  on a 120-minute exam is 180 minutes, three hours begun, three breaks.

### Review round 2 (S2-R2-01, S2-R2-03)

- **Variants carry equal totals by construction (S2-R2-03).** Before drawing, `marksPlan` (domain/blueprint.ts) fixes for
  each cell of the grid how many of its items carry each number of points, the same for every variant: per cell it takes
  the split of its count over the bank's point values that leaves the most ways to draw (the most families of items on
  each value), and keeps it only if the whole grid can be filled with it (a bipartite matching of the cells' slots to the
  families). When no such split fits, it reads one off a filling of the grid, and it is null only when the grid cannot be
  filled at all. Every variant is then drawn to that plan (`matchShares`), so a bank of mixed 1-, 2- and 3-point items
  gives papers of one total; `check_blueprint` reports the planned `total` and each cell's `points`, and a paper is
  distinct only if a spare family exists within the plan. `points_unequal` stays as a guard and fires only if a bank
  changed between the plan and the draw.
- **No staff reads the link while marking is blind (S2-R2-01).** The rule of S2-08 now holds for every member of staff,
  not only the exam's markers: while a blind marking is open and the names are not revealed, nobody gets a preview by
  learner, the learners of a variant, or a variant on the sittings of `assess.get`; this replaces the sentence that the
  staff who do not mark keep these views, since a colleague's read joined to the markers' screen undid the blinding.

## Consequences

- Migration `051_exams.sql` (seven tables under row-level security, erasure in `006_retention.sql`, export of sittings and
  marks in `028_iam.sql`), the generated policies in `090_policies.sql`; the ExamStore port with memory and postgres
  adapters and its contract; 20 operations, 2 new events (`ItemsShared`; `AccommodationApplied` moves to C8, emitted by
  `assess.apply_accommodations`), `enrol.set_accommodation`; the gate `tests/exam_blueprint.js`.
- Compliance: RISK_MAP (no AI system, risk high, Annex III point 3 context), DPIA §6, record P27.
- Screens come with UI-4.

### Screens of review round 2 (integration)

- The blueprint screen shows under each cell its share of the marks plan (how many places take items of each points
  value) and, under the grid, the `total` every variant carries; `points` is a required field of each cell of
  `assess.check_blueprint`.
