# ADR 062 · Teacher training: rehearsals, short simulations from a seed, and the teacher's own progress

* **Status:** accepted (2026-12-24); phase 3 of docs/plan/INSTITUTIONS_PLAN.md, plan TD0-BASE (context C18).
* **See:** ADR 020 (plugin kinds), 055 (the pedagogy catalogue), 016 (settings and per-tenant switches), 013 (the
  outbox), 011 (the operation registry), 063 (diagnostic competence and training suggestions, built on this one),
  092 (two more engines on the same contract and operations: `classroom@1`, a virtual class, and `practicum@1`, 12
  virtual weeks; difficult conversations as dialogues; a scenario's `audience`)

## Context

A teacher should be able to rehearse a lesson before teaching it and practise teaching moves in short simulations, and
see their own progress. A simulation must be fair and checkable: the same run must replay exactly, so a debrief, a
score and a later look at it all agree. Training is private: a teacher practises without being watched by the head
teacher or the tenant's admins. The owner's rules hold: no knowledge graph, no strategy loadouts, no emotion inference,
nothing produced by AI reaching a learner.

## Decision

- **Engines are plugins of a new kind `simulation`** (`src/plugins/manifest.ts`; `src/engines/teaching`). An engine is
  pure code behind the `SimulationEngine` contract (`src/contracts/tdev.ts`): `check`, `view`, `result` and `debrief`
  fold a run from its scenario, its **seed** and its **actions** every time; nothing of an engine's state is stored. The
  composition root hands the engines to the feature by id. Two engines: `dialogue@1` (a classroom situation in beats,
  one teaching move per beat; moves move the scenario's own criteria; the score per criterion is the share of the
  distance from the worst to the best path, 0 … 10 000; a criterion that no beat met tells apart was not measured on
  that path: it stays out of the total and is left out of `criteria` (round 2 S2-R2-10: it showed 10 000, a full bar for
  something not assessed; the debrief draws no bar for it), and `scenarioProblems` refuses a criterion that no beat of the
  scenario tells apart at all — review S2-16) and `diagnosis@1` (ADR 063).
- **A seeded PRNG, and nothing else**: mulberry32 (`src/engines/teaching/prng.ts`), with a stream per purpose (the beat's
  variant, the order of its options, …) drawn from the seed and a label (FNV-1a). No clock and no `Math.random` in the
  engines; `tests/simulation_seed.js` checks the sources and that two runs with the same seed and actions give the same
  views, result and debrief, and that other seeds give other runs.
- **Scenarios are data** (`src/features/teacher-dev/domain/scenarios.json`, format `noema.tdev-scenarios/1`): a few short
  ones (3–6 minutes) — silence after a question (wait time), a retrieval warm-up, a predict–observe–explain lesson on
  falling bodies, graded help for one stuck learner (scaffolding: the least help first, faded, then checked; phase-3
  review round 2, S2-R2-05), and two diagnoses — each naming terms of the pedagogy catalogue (`library/pedagogy/1.0.0.json`), with
  every text in en, el, ru, de and fr. `scenarioProblems` checks them (texts in five languages, ids, effects within
  −2 … 2, beats that only move forward, catalogue terms, the misconception libraries by `checkErrorTags`); the domain
  test and the gate run it. A scenario carries a version; a run keeps the version it began with, and a run whose
  scenario changed refuses further actions (`scenario_changed`) — the replay then says `same: false`.
- **A rehearsal** names a lesson and the catalogue terms it uses; it gets up to four scenarios, those that share the most
  terms (with none shared, the first of each engine), and its own seed: a scenario's run in a rehearsal draws its seed
  from the rehearsal's (`seedOf("<rehearsal seed>:<scenario>")`), so the rehearsal is the same each time — except a
  diagnosis started again in the rehearsal, which draws a fresh seed from its run's id, since the first one's debrief
  showed the hidden model (review S2-08).
  `RehearsalCompleted` is told once, when the run that completes the last open scenario ends.
- **A scenario and a seed count once** (review S2-08): they make the same run, so playing them again — a branch
  replayed with the same seed, a seed asked for once more — is practice, not new evidence. Progress (completed, minutes,
  best, last) and the diagnostic profile (ADR 063) count each (scenario, seed) once, by its first completion; `runs`
  still counts every run started. A seed may be asked for (`tdev.start_simulation`'s `seed`, to replay or study a run);
  with the public scenarios a teacher could work out a run's hidden model from it, which misleads only their own,
  private practice, and the count by (scenario, seed) keeps it from inflating the profile by repetition.
- **Progress is a derived record** (since ADR 094, phase 6): the progress `tdev.get_rehearsal` answers (completed,
  minutes, terms, scenarios) is the teacher's overall progress record, folded by a versioned engine from the runs and kept
  with its history (`tdev.get_progress`), no longer computed apart on every read.
- **Operations** (`src/contracts/operations/catalog/tdev.ts`, on noema-api, scopes `tdev:read` / `tdev:write`, audiences
  teacher and admin): `tdev.start_rehearsal`, `tdev.get_rehearsal` (a rehearsal, or the latest ones, with the progress
  and the scenarios there are), `tdev.start_simulation`, `tdev.act`, `tdev.get_simulation_view`, `tdev.complete_episode`
  (a dialogue only; ending twice answers the first ending, `noop`), `tdev.replay` (folds the run again, step by step, and
  says whether it gives the stored result; emits `SimulationReplayed`, changes nothing); the switch is `org.set_feature`
  (ADR 016). Events:
  `RehearsalStarted`, `SimulationStarted`, `SimulationActionTaken`, `SimulationCompleted`, `SimulationReplayed`,
  `RehearsalCompleted`; they carry **ids only** (and a step number, and whether a replay was the same), never a move, a
  score or a text.
- **The teacher's own**: no operation takes another person. Owners, admins and teachers train; a learner, a guardian or
  staff do not (`not_allowed`). The store answers only the caller's rows: in Postgres by row-level security
  (`TABLE_POLICIES` in `src/contracts/authz.ts`: rehearsals and runs are `self` for reading and writing; no manager
  rule), in memory by the same rules. A manager or another teacher gets `state.not_found` for a teacher's run.
- **Practice is not audited**: a teacher's runs are their own and no log records what they practised; refusals are
  audited like everywhere (`outcome: denied`), and so is the switch.
- **The per-tenant switch** (ADR 016): the setting `tdev.enabled` (levels platform and tenant, default on) is one of
  the tenant's feature switches, kept in `inst.feature_switches` and set by a manager with `org.set_feature` (feature
  `tdev`; audited with `tdev` and `on` / `off`, `SettingChanged`). Off refuses every training operation
  (`switched_off`) and keeps the data; on again, it is all there. A suspended tenant reads but starts and changes
  nothing. A rehearsal of a lesson plan reads the plan only while lesson planning (`plan.enabled`) is on. (Until the
  phase-3 review, S2-10, the switch had its own table `inst.tdev_switches` and operation `tdev.set_enabled`; the shared
  store replaced both.)
- **Storage** (`src/ports/tdev.ts` `TrainingStore`, memory and Postgres adapters, the contract tests
  `src/ports/contract/tdev.contract.ts`; `cloud/sql/institutions/034_teacher_dev.sql`): `inst.tdev_rehearsals` (never
  changed), `inst.tdev_simulations` (a trigger keeps a run's teacher, scenario, version, engine and seed; it only grows,
  ends once, and its revision moves by one per save; the adapter writes every column so the trigger sees any change)
  (the switch is a feature switch, `inst.feature_switches`, ADR 016). Erasure (context enrolment) deletes the person's
  rehearsals and runs and anonymises who set a switch; the person's export carries their rehearsals and runs (`tdev_rehearsals`, `tdev_simulations`).
- **Phase 3 review, round 1** (2026-12-24):
  - **The effective switch** (S1-12): the tenant's switch when a manager set one, else the platform's level, which is
    the registry's default for this app version (now `featureEnabled`, see below; the API keeps no platform
    assignments of settings yet, so the platform changes it with a release). Where a manager finds it: the switch is
    not one of `org.get_settings`' fields (those are the tenant's own settings, ADR 049); `org.get_features` reads it,
    `org.set_feature` sets it, and every training read refuses with `switched_off` while it is off
    (`featureEnabled` in `src/contracts/features.ts`, which replaced `tdevEnabled` in S2-10). The Settings screen shows it once
    the screens are redesigned (UI on hold).
  - **The erasure lock** (S1-05): every training write (a rehearsal, a run, an action, a switch) first asks
    `classroom.writable` (`inst.class_write_allowed`, the lock the erasure steps take) and is refused with `erasing`
    (audited) while the person's erasure is open; the database refuses the same rows by triggers
    (`cloud/sql/institutions/038_phase3_r1.sql`, rule `erasing`), except the erasure's own anonymising write.
  - **Rows the API never writes** (S1-09): a run is inserted running, with no result, at revision 1, and a run of a
    rehearsal is of its teacher's own rehearsal (a trigger in 038; the foreign key alone does not see row-level
    security); the memory adapter refuses the same.
  - `tdev.act` declares its `expectedRevision` (`concurrency`), so `If-Match` applies (S1-19).
  - The erasure receipt reports teacher development's counts always, zeros too, like the lesson plans' and the
    predictions' (S1-23; `006_retention.sql` and the memory adapter).
- **Texts**: the scenarios carry their own five languages; the labels a screen needs (criteria, kinds of simulation,
  suggestions) are in `i18n/inst-tdev` (English, and drafts in el, ru, de, fr). Screens wait for UI-3.

### The screens (UI-3, the owner's phase 3 choices, 2026-12-24)

- **A rehearsal may rehearse a lesson plan** (docs/adr/060): `tdev.start_rehearsal` takes a `planId` instead of a title;
  the plan is read with the rights of whoever asks (the store answers only a plan they may read, else
  `state.not_found`), its title and its pedagogy's terms (every axis, in order, at most 20) become the rehearsal's, unless
  a title or terms are given too. The rehearsal keeps the plan's id (`planId`, the column `plan_id` of
  `cloud/sql/institutions/037_teacher_dev_plans.sql`; `RehearsalStarted` carries it, an id); the plan's phases are read
  again when the rehearsal is shown, so it never shows a plan its teacher may no longer read. A rehearsal still never
  changes. A discarded plan is never taught, so it is not rehearsed (rule `discarded`; round 2 S2-R2-16).
- `tdev.get_rehearsal` also answers the runs not yet over (`unfinished`, the latest five: id, scenario, title, engine,
  steps taken) for "Continue", and the number of the teacher's rehearsals (`progress.rehearsals`).
- The debrief of `dialogue@1` maps every branch of each beat met (`options`, in the order the run offered them: the move,
  what it leads to, its terms and its `tone` — the best, one that helps, one that does not), so the screen draws the map
  of the run; a branch is replayed as a new run with the same seed and the moves up to it.
- The screens live under the Teaching page (`#/inst/teaching/training`, the area `training`, `build/inst-training.js`;
  `src/features/teacher-dev/ui`): the training home (tiles and Continue), rehearsing a lesson (a plan, or a title), a
  rehearsal phase by phase with numbered buttons that open any phase at any time and a clock per phase (Start / Pause;
  at the end each phase's minutes planned and spent), the short simulations (choices, then the map) and the
  diagnosis, profile and suggestions screens of docs/adr/063. Every screen shows "Only you".
- **The rehearsal's clock is the device's alone**: the minutes a teacher spends in each phase are counted on the device
  and never sent (practice is not recorded). The run — the step shown, the seconds per phase and since when a running
  clock runs (wall-clock time) — is kept for the browser tab's session in `sessionStorage`, under the person, the tenant
  and the rehearsal (`noema-inst:tdev-run:<person>:<tenant>:<rehearsal>`), so a teacher who looks at another screen and
  comes back finds the phase and the times where they were, a running clock still running (review S3-13). The server
  keeps no place for it, by choice: a timed run is practice, not evidence. The training home offers a run kept and not
  finished under Continue; closing the tab forgets it, and "Run again" starts it over.
- On the map of a run, each branch folds to its move and marks, and its Replay sits on the folded line (review S3-20).
  A criterion the path never measured has no score (round 2 S2-R2-10): the map draws no bar for it and names it once,
  "not measured on this path", out of the total. The seed is not shown (a number that means nothing to a teacher);
  the line says a replay gives the same learners.
- **Errors and the switch** (review S3-09): a link that names no run or rehearsal of the teacher's (`state.not_found`,
  or an id refused as `input.invalid`) says so in those words; an outage says the server cannot be reached; every error
  state has Try again, and so has a command's failure (the same action again, or a fresh read after a
  `state.stale_revision`). Every training screen reads `org.get_features` with its data: while `tdev` is off — or as
  soon as an operation answers `switched_off` — it shows one quiet line ("Your institution has switched training off
  for now", with an ⓘ that nothing is lost) instead of its content or an error. A rehearsal whose plan cannot be read
  because lesson planning (`plan`) is off says so and still offers its simulations.

## Consequences

- A new engine is a manifest, a pure module behind `SimulationEngine` and scenarios that name it; nothing else changes.
- A changed scenario needs a new version; earlier runs still replay their views but end as they are.
- The operation registry the learner build carries grows by eleven operations: the budget of build/learner.js moved
  from 372 to 388 KB (`tools/esbuild.mjs`).
- (Phase-3 review S1-14.) The learning loop's bus on the device now carries only its own descriptors (`learnerRegistry`,
  `src/contracts/operations/learner-registry.ts`: learn.*, agents.*), not the whole registry, so the institutions'
  operations (plans, training, policies) no longer reach every self-study learner: build/learner.js is about 210 KB,
  its budget 240 KB.
- The switch lives in the shared per-tenant feature switch store (ADR 016, phase-3 review S2-10); the feature's own
  table `inst.tdev_switches` is gone (`039_feature_switches.sql` takes over its rows once).

## Alternatives considered

- **Store the engine's state.** Rejected: a stored state can drift from what the actions say; folding again is cheap
  (at most 40 actions) and is what makes the replay a check.
- **Grade a dialogue by matching the one best path.** Rejected: the criteria are scored by the distance moved, so
  several good paths score alike and the debrief says why.
- **Let a manager see the progress of their teachers.** Rejected: training is private by decision of the plan; a
  manager sees nothing of it, not even counts.
- **Audit every action.** Rejected: an audit log of practice would be the very watching the privacy rule forbids.
