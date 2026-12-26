# ADR 099 · Teacher reflection, indications from the class and the weekly advisor

* **Status:** accepted (2026-12-26); part of plan task TD1-SIM of phase 6 (docs/plan/INSTITUTIONS_PLAN.md, code Τ4;
  contexts C18, C10; patterns Simulation, Advisor as proposal; gate `tests/advisor_proposals.js`; acceptance: "the
  advisor suggests, it never grades the teacher"). The design sources: B_features row Τ4, D_learning_experience §7.7, the
  catalogue's `tdev.*` rows and the event ReflectionRecorded.
* **See:** ADR 019 and 024 (L2-AGT: the agents' framework, decision records, outcome measures), 026 (the error ontology),
  039 (the switches), 047 (the class picture, k-anonymous), 048 (voided exercises), 049 (the tenant's time zone), 060
  (lesson plans), 062 and 063 (teacher training, the training suggestions), 064 (teacher predictions), 081 (attendance
  lessons).

## Context

After a lesson a teacher should be able to say in two taps how it went, and later see whether the pedagogy choices of
their plans went with something in the class afterwards — retention after about a week, errors, engagement — as an
indication with its sample and its uncertainty, never as proof of a cause. From the same data an advisor proposes one
technique a week to learn and practise. It is the teacher's own: no head teacher, manager or admin may read any of it,
and nothing in it may become a grade, score or rank of the teacher.

## Decision

### Reflections: `tdev.record_reflection`

- **Two taps and a note.** `went` ∈ `as_planned`, `partly`, `not_as_planned` (how the lesson went against its plan);
  `next` ∈ `keep`, `adjust`, `change` (what the teacher will do with it next time). An optional private note of at most
  500 characters (trimmed; empty is none). The taps are the teacher's own words about their lesson, not a rating of it;
  their labels are `inst.tdev.reflection.went.*` and `inst.tdev.reflection.next.*`.
- **On what.** A reflection is on an attendance lesson (ADR 081) of a class the person teaches, optionally with the
  lesson plan they taught (ADR 060, of the same class or with no class), or on a lesson plan alone (one they made, or
  one of a class they teach) with the moment it was taught (`taughtAt`, not in the future). A lesson keeps its own time;
  a discarded plan is never taught; a lesson not yet started is not reflected on. Reflections copy the plan's terms (all
  axes, at most 40) and subject when recorded, so the insights read the choices as they were taught.
- **One per lesson per teacher.** Recording again on the same lesson (or, without a lesson, the same plan) replaces it:
  same id, teacher, class, lesson, plan and first recording time, revision + 1 (`expectedRevision` optional, a stale one
  is `state.stale_revision`). A reflection keeps the plan it was recorded with (`plan_changed`). Replacing rather than
  refusing lets the teacher correct a tap; the revision shows it was changed.
- **Who.** Only a teacher of the lesson's class (or, for a plan alone, its author or a teacher of its class); someone who
  sees the lesson but does not teach it (an owner, an admin) is refused `auth.forbidden` with reason `not_teacher`, and the
  refusal is audited (the action and the reason, nothing else). A lesson or plan the caller may not read is
  `state.not_found`.
- **The note never leaves the teacher's rows.** The event `ReflectionRecorded` carries ids only (tenant, reflection,
  class, lesson, plan, revision), never the taps or the note; recording is not audited (practice is not); the person's
  export carries the reflections with their notes and erasure deletes them.

### The lessons to reflect on: `tdev.list_taught_lessons`

- Added for the screens of UI-6 (a reflection is asked for "from Today", on the lesson just taught): the attendance
  lessons (ADR 081) of the classes the person teaches now that started in the last days (14 unless `days` says, at most
  31) and before now, the newest first, at most 60, each with its class's title and, once there is one, the person's own
  reflection on it. While the tenant's switch `lessons` is off there are no attendance lessons and the list is empty.
  Behind the switch `tdev` like the rest; a read writes no event and no audit entry. Nobody but the teacher reads their
  reflections: an owner or admin who teaches no class gets an empty list.

### Insights: `tdev.get_insights`

- **Worked out when read, never stored.** Over the last 26 weeks, for the reflections on lessons of classes the person
  teaches now, from the answers the class's learners share with it (ADR 018, 047; exercises voided by the quality
  analysis left out, ADR 048), each lesson gives three cells:
  - `errors`: of each learner's first answer to each item on the lesson's day [t, t + 1 day), the share wrong;
  - `retention_7d`: of each learner's first answer to the same items about a week later [t + 5 d, t + 10 d), the share
    right;
  - `engagement`: the share of the class's enrolled learners who answered anything in the class in [t, t + 7 d).
  A cell counts only over at least five learners (`K_MIN`, ADR 047); a smaller one is held back.
- **An indication** compares, for one catalogue term of the plans taught, the lessons with it against the lessons without
  it (pooled, `comparison: with_vs_without`). Each side shows its sample (lessons, lessons counted, learner-lessons, n)
  and its rate with the 95 % Wilson interval; the difference shows Newcombe's 95 % interval (method 10). It is shown only
  when each side has at least two lessons whose cells count (`MIN_INSIGHT_LESSONS`); otherwise it is held back with its
  reason (`no_comparison`, `too_few_lessons`, `too_few_learners`) and no rate and no difference. Every indication, and
  the answer itself, carries `notice: inst.tdev.insight.not_a_cause`: answers of one learner are not independent and the
  lessons were not assigned at random, so it is an indication, not a cause, and the interval is a floor of the
  uncertainty. The intervals are closed formulas: deterministic, no bootstrap and no seed needed.
- **Error tags** (ADR 026): the failure subtypes behind the wrong first answers of the counted lessons, when the caller
  passes the pack's option tags, each with its family, shown only over at least five learners (`hiddenTags` counts the
  rest).
- **The teacher's own taps**: counts of `went` and `next`, per term, and the ten latest reflections (with their notes).
- Read-time rather than derived records: the class's shared answers are the source of truth and change (withdrawn
  sharing, voided exercises); a stored insight would go stale and would be a record about the teacher's classes that
  needs its own retention. It names no learner and no exercise.

### The advisor: `tdev.get_weekly_suggestion`

- **One technique a week.** The week is the ISO week (Monday to Sunday) in the tenant's time zone (its settings,
  ADR 049; UTC when none). The advisor reads the data up to the week's first moment, so its proposal does not move within
  the week, and keeps it the first time it is read: later reads give the same record back.
- **One place for the rules.** `src/features/teacher-dev/domain/suggestions.ts` holds every training rule; phase 3's
  `tdev.get_training_suggestions` lists them all (unstored, ADR 063) and the advisor proposes one. The design doc's
  patterns of the teacher's own work (D §7.7) join phase 3's patterns of their classes and their training:
  - `misconception_after_reteach`: a wrong answer a reteaching lesson was planned for that at least five learners still
    give → `cognitive-conflict`;
  - `plans_without_retrieval`: at least three plans in the window and at least two thirds with no retrieval or spacing
    term → `testing-effect-retrieval-practice`;
  - `unused_distractors`: at least two wrong options of the teacher's classes' exercises that (almost) nobody picks
    (the quality analysis' `unused`, ADR 048) → `diagnostic-test`;
  - `feedback_self_level`: at least two plans whose only feedback term is praise (Hattie & Timperley's self level; the
    plan's terms decide, no text is read) → `feedback-model`;
  - `predictions_off`: at least three of the teacher's predictions compared with the class (ADR 064) with a mean bias of
    15 points or more → `assessment-for-learning`;
  - `lessons_off_plan`: at least three reflections, half or more `not_as_planned` → `exit-ticket`;
  - phase 3's `misconceptions_in_class` → `error-analysis`, `stuck_items` → `testing-effect-retrieval-practice`,
    `learners_need_help` → `scaffolding`, `diagnostic_<criterion>` → `diagnostic-test`.
  Every suggestion names its technique (a catalogue term), its unit (the term's catalogue axis; the unit tests check both
  against the catalogue's release), the scenarios that practise it (chosen by their terms, never by fixed ids), how much
  evidence shows it and the teacher's own records it rests on.
- **The choice.** The design doc's patterns first, then phase 3's, in a fixed order (`ADVISOR_ORDER`); a pattern without a
  technique, a unit, a scenario or evidence is never proposed (`first_steps` is not a pattern in data); last week's
  technique is passed over when another one is there. With no pattern the answer says `none: no_pattern`.
- **An agent of the L2 framework.** The advisor is the manifest `advisor` (reads `teacher`, action `suggest_technique`
  of power `inform`, measure `technique_taken_up`), kept apart from the learning agents (`TEACHER_AGENTS`, not in the
  tenant's agent settings: it reads no learner). Its proposal goes through the governor with the policy
  `noema-teacher-development@1.0.0` (binding term `teacher_development`; rules: one technique a week, a proposal never a
  grade, seen by the teacher alone). It runs `observe_only` always, so its decision is `observed`: it changes nothing in
  the teacher's work, the teacher reads it when they ask. The decision record is made as the framework makes them
  (`makeRecord`) and kept in the suggestion without the candidates' internal weights.
- **The outcome loop (L2-EVAL).** The decision declares its measure before: did the teacher, in the 14 days after the
  week started, complete a simulation, start a rehearsal, make or change a plan, or reflect on a lesson with the
  technique's term? Once due, the next read writes the outcome (1 or 0) once; `agentOutcomes` counts them (`measured`,
  `followed`). The outcome measures the advisor, not the teacher.
- **The record** (`inst.tdev_advisor_suggestions`, one per person and week): the week and its start, the pattern, the
  term and its axis, the scenario, the evidence (size, classes), the evidence ids (the teacher's own classes, plans,
  predictions, reflections, reteaching lessons and runs — never a learner's id), the engine version (`advisor@1.0.0`),
  the decision, the outcome and when it was made. Only the outcome may be written, once. It is written only while the
  person's data may be written (never during their erasure).
- **The earlier weeks** (UI-6, "One card, history below"): `tdev.get_weekly_suggestion` also answers `history`, the
  person's suggestions of the twelve weeks before this one, the newest first, each with its technique, scenario and what
  came of it — `taken_up` or `not_taken_up` once measured (the outcome above), `open` until its day (`due`). It is the
  advisor's record read back to the teacher it is about; it ranks nothing.
- **"Not now" stays on the device.** The screens let the teacher put this week's card off; that is kept on the device
  only (as phase 3's suggestions, ADR 063), never sent: the advisor proposes, the teacher's answer is theirs, and the
  outcome measure already says whether the technique was taken up.
- **Never a grade.** No field of any operation's answer or of any record is a score, grade, rank or rating of the teacher
  (the gate checks every key); the advisor does not compare teachers.

### Privacy, switch and data

- Both tables are the teacher's alone: row-level security selects `person_id = inst.current_person()` with no manager
  rule (TABLE_POLICIES: select the person's own rows while they are a member of the tenant; insert and update their own
  rows while they are its owner, an admin or a teacher; no delete but by erasure).
  No operation takes another person (`personId` is refused by the schemas). A manager, head teacher or admin who calls
  them gets their own, from the classes they teach.
- Reading insights or the weekly suggestion writes no event and no audit entry; refusals and the switch are audited.
- The tenant's switch `tdev` off refuses all three with `switched_off`; the data stay.
- Every write checks the erasure lock (`inst.tdev_write_allowed`, ADR 063's round 1); erasure (006) deletes both tables'
  rows of the person; the person's export carries both (`tdev_reflections`, `tdev_advisor_suggestions`).
- Migration `061_tdev_reflection.sql` (after 034–038, before 090). The lesson, class and plan ids carry no foreign key:
  a reflection outlives a deleted plan as the teacher's own record.
- **AI Act:** the advisor is fixed rules over counts, governed and logged like the agents, and it steers the teacher's
  own training, not a learner's learning: it evaluates no learning outcome, assesses no level and decides nothing about
  a learner, so it is none of Annex III point 3's functions and adds no code to `docs/compliance/high_risk.json`. No
  emotion is inferred, no camera or voice is used.

### The operations' answers (for UI-6)

- `tdev.record_reflection` → the reflection: `{ id, tenantId, classId?, lessonId?, planId?, taughtAt, subject?, terms,
  went, next, note?, createdAt, updatedAt, revision }`.
- `tdev.get_insights` → `{ notice, classes, lessons, from, cut, indications: [{ term, measure, comparison, shown, with,
  without, difference?, differenceRange?, heldBack?, notice }], errorTags: [{ failure, family?, learners, answers }],
  hiddenTags, reflections: { taps: { lessons, went, next }, byTerm: [{ term, lessons, went, next }], recent } }`, a side
  being `{ lessons, counted, learners, n, rate?, range? }` (basis points).
- `tdev.get_weekly_suggestion` → `{ week, timeZone, weekStart, weekEnd, suggestion?: { id, pattern, reason: { code, key,
  evidence: { size, classes } }, technique: { term, unit: { axis, term } }, scenario: { id, title, minutes },
  evidenceIds, engineVersion, decision: { id, agent, version, rollout, status, outcome: { measure, due } }, createdAt },
  none?: 'no_pattern', history: [{ week, weekStart, pattern, technique, scenario, outcome: 'taken_up' | 'not_taken_up' |
  'open', due }], advisor: { agent, version, rollout, measured, followed } }`.
- `tdev.list_taught_lessons` → `{ from, lessons: [{ lessonId, classId, classTitle, title?, startsAt, reflection? }] }`.
- `tdev.get_training_suggestions` (ADR 063) gains each suggestion's `technique: { term, unit }` and `evidence`.

## Consequences

- The teacher sees, privately, which of their pedagogy choices went with better or worse retention, errors and
  engagement in their classes, with how sure it is, and one thing a week to try; the screens come in UI-6.
- The advisor's weekly records give it a history and an outcome measure without becoming an appraisal: no third person
  reads them, and nothing in them ranks the teacher.
- An insight is only as good as the sharing of the class's learners: a class that shares little shows mostly held-back
  indications, with the reason.

## Alternatives considered

- **Store insights as derived records.** Rejected: the answers are the source of truth and change; a stored insight
  goes stale and is a record about a teacher's classes kept for nothing.
- **A seeded bootstrap for the intervals.** Rejected for now: Wilson and Newcombe are closed, deterministic and standard
  for proportions; a bootstrap would add a seed and cost and say no more at these sample sizes.
- **Refuse a second reflection on a lesson.** Rejected: the teacher should be able to correct a tap; the revision keeps
  that it changed.
- **A scoring model that weighs the patterns.** Rejected: a fixed order is explainable in one sentence and cannot drift
  into a score of the teacher.
- **Let the tenant set the advisor's rollout.** Rejected: it informs only, the teacher alone reads it, so there is
  nothing for `apply` to do; `observe_only` stays fixed.
