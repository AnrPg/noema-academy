# ADR 063 · Diagnostic competence: virtual learners with a hidden misconception, four criteria, and private suggestions

* **Status:** accepted (2026-12-24); phase 3 of docs/plan/INSTITUTIONS_PLAN.md, plan LX-TDX (context C18).
* **See:** ADR 062 (rehearsals and simulations), 026 (the misconception library and the error ontology), 028 (the
  learning loops), 047 (the class picture, k-anonymous)

## Context

A teacher's diagnostic competence — finding the idea behind a learner's errors — can be practised on virtual learners.
It must be graded fairly: there are many good questions, and grading by "the expected probe" would punish a teacher
who asked a different good one. The class picture (ADR 047) already shows where a teacher's classes get stuck; that
can point the teacher to training, but nobody else may learn from it what a teacher needs to practise.

## Decision

- **The engine `diagnosis@1`** (`src/engines/teaching/diagnosis.ts`, a `simulation` plugin, ADR 062): a scenario holds a
  misconception library in the chapter shape of ADR 026 (misconceptions with concept, wrong and right ideas, rivals and
  remediation; multiple-choice exercises whose wrong options are tagged with a misconception and a failure subtype of
  the error ontology). The feature compiles what each misconception predicts (`compileLibrary`, via
  `misconceptionLibrary`). The seed picks the hidden model — one of the library's misconceptions **or the right idea**,
  all alike (1 in n + 1; changed 2026-12-24, review S2-07: with a misconception always hidden, "none" was never right,
  which removed a hypothesis for free and trained over-diagnosis, where diagnostic competence is telling a
  misconception from a learner who has the idea) — the exercises kept back for the reconstruction, the order of the
  bank and the judgements. The virtual learner is consistent: every answer follows their model, with no slips in this
  version, so one discriminating probe decides; slips per scenario would be a later engine version. The teacher asks up to four probes from the bank (never a kept-back one, each
  once) and sees the learner's answers; then submits with `tdev.submit_diagnosis`: a hypothesis (a misconception of
  the library, or `none`), the predicted answers on the kept-back exercises with optionally the failure subtype, and a
  yes or no for each judgement ("does this exercise tell these two hypotheses apart?").
- **Four criteria**, each 0 … 10 000, graded by a rubric of what the probes discriminate:
  - *accuracy*: the hypothesis is the hidden model (`none` for the right idea);
  - *probing*: the share of the rival hypotheses (the other misconceptions and the right model) that some asked probe
    tells apart from the hidden one, less 2 500 for each probe that tells no two hypotheses apart. Any probe that
    discriminates earns the credit, so two different good probes both earn full credit (`tests/diagnostic_competence.js`);
  - *reconstruction of the error*: three quarters for the kept-back answers predicted right, one quarter for a failure
    subtype the hidden misconception's options are tagged with (without tags, or for the right idea, the predictions
    alone);
  - *assessment of assessment*: the share of judgements right; the judgements mix pairs an exercise tells apart and
    pairs it does not.
  The debrief names the hidden model (for the right idea: `none`, no wrong idea, the right one), its wrong and right ideas, its remediation and what each probe told
  apart. A diagnosis ends only by submission (`tdev.complete_episode` refuses it, `use_submit_diagnosis`); a failure
  subtype outside the error ontology is refused (`failure`). Event `DiagnosisSubmitted`, ids only.
- **Scenario libraries are checked**: `checkErrorTags` must find no error and no warning (every pair of rivals has an
  exercise that tells them apart), and every two hypotheses must be told apart by the bank whatever exercises are kept
  back. Two libraries: decimals (longer-is-larger, shorter-is-larger) and fractions (bigger-denominator-bigger,
  add-across), from the research named in each misconception's `source`.
- **The diagnostic profile** (`tdev.get_diagnostic_profile`): over the teacher's completed diagnoses, each scenario and
  seed counted once by its first completion (ADR 062, review S2-08), per criterion the mean, the mean of the last three
  and the latest, and the weakest criterion; `last` is the run `latest` is taken from (review S2-19). The teacher's own
  only.
- **Training suggestions** (`tdev.get_training_suggestions`): worked out when asked and **never stored**. For each class
  the caller teaches (the classroom's standings), the class picture of ADR 047 over the last eight weeks
  (`SUGGESTION_WINDOW_MS`; review S2-09: all time made every open read each class's whole history) is built as it is
  for them (cells under
  five learners held back, voided exercises left out), and only its counts are kept: items where the class gets stuck,
  with a common wrong answer, to teach again, learners who need help. Patterns become suggestion codes —
  `misconceptions_in_class` (a recurring wrong answer: practise diagnosis), `stuck_items` (two or more stuck items:
  practise retrieval and feedback), `learners_need_help` (scaffolding, feedback, an exit ticket: learners who struggle
  call for support and formative checks rather than whole-class questioning techniques; review S2-17; it sends the
  teacher to the scenarios that train scaffolding, `graded-help`, round 2 S2-R2-05) — with how many classes and cells,
  the scenarios that practise them (those not yet done first) and the catalogue terms; the profile adds
  `diagnostic_<criterion>` for a criterion whose mean is under 7 000; a teacher who has not trained gets `first_steps`.
  A suggestion names no learner, no exercise, no subject and no class.
  Changed 2026-12-26 (ADR 099, plan TD1-SIM): the rules live in one place (`suggestions.ts`) with the design doc's
  patterns of the teacher's own work (D §7.7: a misconception still there after a reteaching lesson, plans without
  retrieval, unused distractors, feedback at the self level only, predictions off, lessons off plan); every suggestion
  also names its technique (a catalogue term), the technique's unit (the term's catalogue axis) and its evidence (how
  much shows it); the list read here is still worked out when asked and never stored, while the weekly advisor of
  ADR 099 keeps the one suggestion it proposes each week as the teacher's own derived record.
- **No third person**: no operation takes another person (`personId` is refused by the schema); the head teacher and the
  admins get their own suggestions only (from the classes they themselves teach); reading suggestions is not audited and
  no event carries one, so neither the audit log nor its export carries anything of them; the person's data export
  carries their runs, never a suggestion (`tests/training_suggestions.js`).
- **AI Act**: the virtual learners are rules over a library, not AI; nothing here reaches a learner; no emotion is
  inferred; the suggestions inform the teacher only and decide nothing about anyone.

### The screens (UI-3, the owner's phase 3 choices, 2026-12-24)

- A diagnosis is the learner's sheet: the bank's questions in one fixed order, "See the answer" asks one as a probe while
  probes are left, then the diagnosis in three parts (the idea behind the errors; how the error arises — the answers on
  the questions kept back and, optionally, the kind of failure; which questions tell two ideas apart) and Submit; the
  result shows the four criteria as bars and what each answer told apart. The learner may have the right idea (review
  S2-07): "No misconception: the learner has the right idea" is one of the ideas to choose, and the result names it in
  those words when it was the hidden one. The view of `diagnosis@1` names the failure
  subtypes the whole library is tagged with (`failures`, never only the hidden misconception's), each with its words
  (`inst.tdev.failure.<subtype>`).
- The profile is four bars, one per criterion, with a short line and an ⓘ (what it measures, what raises it, the last
  three and the latest); the weakest is named.
- Suggestions are cards: the pattern, led in by "What we noticed" (a lead-in, never a pill that reads as a read status;
  review S3-12), one training to try (Start runs its first scenario) and Not now. **Not now is
  the device's**: the suggestion's code and a date two weeks on, kept in this browser under the person and the tenant
  (`noema-inst:tdev-later:<person>:<tenant>`); nothing about it is sent, and the server still never stores a suggestion.

## Consequences

- A new diagnosis is data: a library in the chapter shape and the scenario's numbers (kept back, judgements, probes).
- The suggestions follow the class picture: a change of its thresholds changes them, and they never show more than it.
- The rubric is fixed per engine version; a change of the rubric is a new engine version (`diagnosis@2`). The change
  of review S2-07 (the right idea may be hidden) came before the first release, with no run stored anywhere to replay,
  so it was made in `diagnosis@1` itself; from the first release on, such a change is `diagnosis@2`.
- **What a deployment must confirm before the first tag (phase-3 review round 2, S2-R2-11).** Three things changed in
  place on code that is on `main` (PR #213): `diagnosis@1` draws the hidden model among n + 1 models (the same seed now
  hides another model), `dialogue@1`'s `total` leaves out a criterion its path never measured, and `tdev.set_enabled`
  is gone (replaced by `org.set_feature`, ADR 016). They stay in place, with no engine version bump, only while all of
  the following hold; whoever tags the first release confirms them and writes the answer in the release's notes:
  1. no environment that ran `main` (staging, a demo, a tester's tenant, a developer's database that is kept) holds a
     teacher-development simulation: `select count(*) from inst.tdev_simulations` is 0 there, or the environment is reset before
     the tag (the demo seeds store no run: they import the catalogue and seed plans only);
  2. no client calls `tdev.set_enabled` (the app's screens never did; an operator's script would get `ops.unknown`);
  3. no exported or archived run is kept outside the database for `tdev.replay` (an export of a tenant's data).
  If any of them fails, the change becomes `diagnosis@2` and `dialogue@2` (the @1 engines kept for replay, a run
  replayed by the engine it names) and `tdev.set_enabled` stays one release as a deprecated alias of `org.set_feature`
  (Deprecation and Sunset headers, ADR 029). No stored run exists in the repository (fixtures, seeds or golden files),
  so nothing is bumped now.

## Alternatives considered

- **Grade probing by a list of expected probes.** Rejected: it fails the acceptance rule that two different good probes
  both get full credit.
- **Store suggestions to show a history.** Rejected: a stored suggestion is a record about a teacher's weaknesses that
  others could reach; working them out when asked keeps them the teacher's alone.
  Revisited 2026-12-26 (ADR 099): the advisor's one suggestion a week is kept (the plan's derived records, Τ5), under
  row-level security that gives it to the teacher alone, with no manager rule; the full list here stays unstored.
- **Let a head teacher see aggregated suggestions of their staff.** Rejected by the plan: no suggestion reaches a third
  person, aggregated or not.
