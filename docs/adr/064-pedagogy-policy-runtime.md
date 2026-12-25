# ADR 064 · Pedagogy policies at run time with the teacher: bindings per tenant, coverage per term, seven priority levels, reason codes; teacher predictions

* **Status:** accepted (2026-12-24); phase 3 of docs/plan/INSTITUTIONS_PLAN.md, plan LX-PED (contexts C17, C5, C16).
* **See:** ADR 027 (pedagogy at run time; this ADR carries out its phase 3), ADR 055 (the pedagogy catalogue), ADR 047
  (the class picture, k = 5), ADR 018 (the share contract), ADR 049 (the tenant's switch); learning experience §6.3,
  §6.5, §7.5

## Context

ADR 027 made pedagogy data: terms bound to rules with a priority, one default policy «noema self-study» (LX-PED0), and
the promise that the selector never changes a teacher's choice silently. ADR 055 imported the catalogue: 20 axes, terms,
two myths (learning styles, multiple intelligences) and the bindings of «noema self-study» on catalogue terms. Phase 3
lets a tenant bind terms of its own, shows per term whether it changes what the app does, runs a plan's pedagogy past an
automatic selector with a fixed order of priorities, and gives the teacher a way to predict what the class will get
before a lesson and to see afterwards how close they were.

## Decision

- **Bindings per tenant** (`pedagogy.list_bindings`, `pedagogy.save_binding`, `inst.pedagogy_bindings`,
  `035_pedagogy_runtime.sql`). A binding is a term of the catalogue, the rule codes it makes the app follow (at most 20),
  a priority (1–999, lower first) and a coverage: *executable*, *constraint*, *rationale*, *counterexample* or *pending*
  (with its reason, at most 300 characters). A tenant runs on a **draft**: the catalogue's bindings with the priorities
  of «noema self-study» (a binding that shares a rule with a self-study binding takes its priority, otherwise 50),
  and the tenant's own bindings over them (`origin`). Only the tenant's owner or admins save one, while the tenant is
  active and switched on, with the revision they read (0 for a term not yet bound; `state.stale_revision` otherwise).
  Every member, learners included, reads the bindings and the coverage: what the terms do is no secret.
- **Refusals, each with a reason code** (`input.constraint`, `params.rule`), audited as denied, nothing changed:
  `myth` (a myth is never bound), `unknown_term`, `law` (a rule of the law: `infer_emotion`, `biometric_signals`,
  `camera_or_voice_mood`, `proctoring`, `public_ranking`; the table refuses them too), `duplicate_rule`, `priority`,
  `rules_required` (an executable or constraint binding has rules), `pending_reason` (a pending binding says why, and
  only a pending one).
- **Coverage per term** (`pedagogy.get_coverage`): counts over the whole catalogue of terms that change behaviour
  (executable, constraint), only explain (rationale) or show what a thing is not (counterexample), are pending, are only
  a **design label** (no binding) or are **myths**; the bound terms, or every term of one axis, with their rules,
  priority and pending reason. Coverage is `complete` only when no binding is pending (learning experience §6.5).
- **Policies** (`pedagogy.publish_policy`, `inst.pedagogy_policies`): publishing freezes the draft as `name@version`,
  checked again against a release of the catalogue (no myth, no unknown term, no rule of the law), never changed
  afterwards (the table grants no update). The name `noema-self-study` is the platform's (`reserved_name`); a version
  must come after the tenant's earlier ones of that name (`version_not_newer`). The policy keeps its coverage counts and
  says whether it is complete. The setting `pedagogy.policy_version` of the tenant then names it (ADR 027; see «Where a
  published policy applies» below). `list_bindings` and the preview take a policy id: `draft` (absent for `list_bindings`; the preview without one uses
  the policy in force), a published policy, or `catalogue-defaults` — the release's bindings with
  the priorities of «noema self-study» (changed 2026-12-24, review S2-15: it was named `noema-self-study@1.0.0`, but that
  id names the self-study session's whole policy of 13 bindings, with the constraints wellbeing, gradual introduction
  and quality that bind no catalogue term; one id means one thing, so the old name is refused with
  `use_catalogue_defaults`). `base` still names `noema-self-study@1.0.0`, the policy the defaults' priorities come
  from.
- **Seven priority levels** (`PRIORITY_LEVELS` in `src/contracts/pedagogy-runtime.ts`), the first wins: **law**
  (safety, privacy), **accommodation** (the learner's accommodations, accessibility), **locked** (by the teacher or the
  programme), **assessment** (the blueprint's rules), **restricted** (within a range the teacher allows),
  **policy** (the policy with the learner model, the class's data), **learner_preference** (within those bounds).
- **The automatic selector** (`pedagogy.preview_plan`, `src/features/planning/domain/policy/selector.ts`; pure,
  deterministic, nothing stored). Its input: per axis the teacher's choice — *locked* (these terms), *restricted* (among
  these, perhaps with the teacher's pick) or *open* (perhaps with a pick) —, constraints (rules the law, the learner's
  accommodations or the assessment forbid), suggestions (policy level) and the learner's preferences; the plan is named
  by an opaque id of the planning feature (it is echoed, never read). A term the teacher picks stands on the teacher's
  level: `locked` on a locked axis, `restricted` otherwise — on an open axis too, which the pick restricts to itself
  (review S2-01: at the policy level a suggestion of a stronger binding priority could remove the pick's move). So the
  teacher's terms always rank above the selector's own candidates. Steps: (1) the teacher's terms are kept as they
  are; only the catalogue's own refusals take one out (`myth`, `unknown_term`, `wrong_axis`), shown as a rejection with
  `teacher: true`; (2) the policy's bound acting terms fill an axis the teacher restricted without a pick, then the
  suggestions and the preferences fill only where the teacher left room — otherwise they are rejected with
  `teacher_locked`, `teacher_choice` or `outside_restricted`; (3) each chosen term's binding gives moves, one per rule
  (the strongest term asks for it, the others are `alsoFrom`); a term without an acting binding is a design label;
  (4) a forbidding level above the move's level removes it (code = that level: `law`, `accommodation`, `assessment`);
  one below it yields, and the rejection of the constraint says so (`teacher_locked`, `teacher_choice`) — so an
  assessment rule never silently overrides a teacher's lock, and a learner's accommodation outranks it openly; (5) moves
  that exclude each other (questions before explanations / explanation first; depth / breadth; question before reveal /
  explanation first) keep the stronger (`lower_priority`, or the teacher's codes when the teacher's move wins); when
  exactly one side is a teacher's term, the teacher's side wins and the other is rejected with `teacher_choice`. A move
  that a teacher's term asks for, led by another term, is still flagged `teacher`.
  Exclusions are resolved greedily in order of strength (changed 2026-12-24, round 2 S2-R2-04): the teacher's moves
  first, then by level, priority and term; a move stays unless a move already kept excludes it, so a move whose only
  rival was itself removed by a third is given back (pair by pair, it was lost to a move that is not in the plan). A
  rejected move names the other terms that asked for it too (`alsoFrom`).
- **Never silently.** Every answer says `teacherChoicesKept`, worked out by a second check
  (`keepsTeacherChoices`): every term the teacher chose that the catalogue accepts is in the plan as the teacher's, and
  no move a teacher's term asks for was removed by the selector's own levels (policy, learner preference); a higher
  level (law, accommodation, assessment) may remove one, and the rejection shows it to the teacher.
  Every rejection names its level (`from`), what beat it (`by`) and one of the reason codes (`REASON_CODES`).
  `pedagogy.explain_decision` takes the same input and exactly one term or rule, and returns the entries that name it:
  applied, partly (a chosen term some of whose moves were rejected), kept_without_moves (a chosen term still in the plan,
  as a label, whose every move was rejected; version 1.1.0, round 2 S2-R2-15 — it was `rejected`, which said the term had
  left the plan), rejected (with every code) or absent. A term's rejections are the moves it led and those it asked for
  too (`alsoFrom`). Learners may ask it (why their preference was refused); previews are
  for teachers and managers.
- **Teacher predictions** (`plan.record_class_prediction`, `plan.list_class_predictions`, `inst.class_predictions`).
  Before a lesson a teacher of the class predicts, in basis points, how many of the class will get an exercise or a
  subject, from a time on (default: now), optionally naming the lesson by its opaque id. Afterwards the list compares
  each with the class's shared answers in its window (below), read as row-level security lets that teacher read them (ADR 018):
  for an exercise, each enrolled learner's last answer; for a subject the share of **learners** who get it — a learner's share right on the
  subject's exercises (each exercise's last answer, plus the answers their daily totals count) at or above the class
  picture's "known" line, 80 % (`GETS_IT_BP` = `KNOWN_BP`) — with the Wilson range over learners (changed 2026-12-24, review S2-04: it was the class picture's subject cell, which weighs answers, so one learner who answered a lot decided it and its range was far too narrow). A subject is matched
  exactly or by its prefix (`phys` covers `phys-s01`), as share terms and the class picture match it (review S2-05).
  It waits while fewer than 5 learners answered (k = 5), then gives the share right, its Wilson range, the gap and
  whether it was close (within 10 points), and a calibration over the compared predictions (mean gap, bias). The
  answers are read per class, subject and start (one old prediction never widens the others' window); when a read
  reaches the cap (`MAX_INSIGHT_EVENTS`, the newest kept) the window is incomplete, and the prediction waits with
  `cut: true` instead of being compared on part of it (review S2-09). A prediction is made before its lesson: its start
  lies at most 5 minutes before it is recorded (`PREDICTION_SLACK_MS`, rule `from_past`, review S1-17, S2-14; see
  below), so no window is "predicted" whose answers the class picture already shows. **Private:** only
  the teacher who predicted reads their predictions — no co-teacher, no manager, no learner (the table's policy is
  `self`); they are never a grade and are never changed. The event `ClassPredictionRecorded` names ids only. A new
  query, `plan.list_class_predictions` (scope `plan:read`, new for persons), was needed for the comparison: the plan
  named only the command.
- **A lesson's set of predictions (UI-3, 2026-12-24).** The owner chose both "one table" and "one question, then the
  answer, with 3 or 5 questions a lesson" for the prediction screen, so `plan.record_class_prediction` takes a set:
  `predictions`, one to five questions (`MAX_PREDICTION_SET`), each a subject and optionally an exercise with its basis
  points, for one class, lesson and start time. The set is kept whole or not at all, with one `ClassPredictionRecorded`
  per prediction. A question is in a set once, and a question of a lesson (`lessonRef`) is predicted once: a second
  prediction of it is refused (rule `predicted`), since a prediction is never changed and a later one would no longer be
  made before the lesson. `plan.list_class_predictions` may name one lesson (`lessonRef`); the port's
  `PredictionStore.mine` takes it in every adapter (memory, Postgres) and the contract tests check it. That input
  replaced the single prediction (`subject`, `item`, `predictedBp`) incompatibly, so the operation is at version 2.0.0
  (phase-3 review S1-08; the app is unreleased, so no 1.x is kept beside it).
- **Before the lesson, once per class, and not audited (phase-3 review S1-04, S1-17; changed 2026-12-24, round 2:
  S1R2-12, S2-R2-02, S2-R2-16).** A prediction's `from` may be at most `PREDICTION_SLACK_MS` (5 minutes) before it is
  recorded (rule `from_past`) and at most a year after (`PREDICTION_AHEAD_MAX_MS`, rule `from_far`: a lesson in 2099
  would wait for ever). The database records the prediction at its own time (`recorded_at` is set by a trigger, as a
  plan's publishing time is), so its checks `class_predictions_before` and `class_predictions_ahead` hold against a
  direct insert too. A question of a lesson is predicted once **per teacher and class** — the same lesson taught to a
  morning and an evening group is predicted for each (it was once per teacher, which the application did not check, so
  a second class's prediction failed as an internal error) — also when two calls race
  (`class_predictions_once_per_class`, 038, which first removes the repeats the old read-then-write race let in, the
  earliest kept; the memory adapter alike). Without a `lessonRef` nothing stops the same question being predicted again:
  such a prediction names no lesson, so "once" has nothing to hold to; each is listed and compared on its own window.
  A prediction made is not written to the audit log, which the managers read; only a refusal is. Its event never leaves
  by webhook (ADR 034).
- **A prediction's window (changed 2026-12-24, phase-3 review S2-R2-01).** The question is "how many will get it *in
  this lesson*", so a prediction is compared with the answers of its window `[from, to)`: a week after its start unless
  the call names `to` (`PREDICTION_WINDOW_MS`), never more than 30 days (`PREDICTION_WINDOW_MAX_MS`, rule `to`; the table
  checks it, `class_predictions_window`). It was every answer since `from`, for ever: later weeks of practice moved the
  share (the teacher learnt that they "under-estimate"), and once a class passed the read's cap the prediction stayed
  `cut` and left the calibration. The class's answers are read with the window's end (`ClassAnswersQuery.to`, every
  adapter, its contract test); once `to` has passed the outcome says `final: true` and no later answer changes it.
- **Evidence per learner (changed 2026-12-24, phase-3 review S2-R2-14).** In a subject's prediction a learner counts
  only with at least two answers in the window (`GETS_IT_MIN_ANSWERS`): one right answer weighed as much as twenty. A
  learner below it is not counted, and the cell waits while fewer than 5 learners count.
- **Where a published policy applies (phase-3 review S1-07, round 2 S1R2-04).** Publishing is what puts a policy in
  force for the tenant: `pedagogy.publish_policy` emits, beside `PedagogyPolicyPublished`, the event `SettingChanged`
  with the key `pedagogy.policy_version`, the level `tenant` and the policy's id (ADR 016, 027), and the policy in force
  is the tenant's last published one (by `publishedAt`; `inForceOf` in `src/features/planning/application/policy.ts`),
  else `catalogue-defaults`. No separate manager operation sets it: one way, so a published policy cannot stay unused by
  mistake, and going back to an older version is publishing again under a newer version. The server reads it where the
  selector runs for the tenant: `pedagogy.preview_plan` and `explain_decision` without a `policy` use the policy in
  force, and `list_bindings` says which it is (`inForce`); the unpublished draft is asked for by name (`policy:
  'draft'`). The agents on the learner's device (`src/features/agents`) keep reading their own level of the setting;
  they see no tenant's `inst.pedagogy_policies`.
- **A retried publish keeps its release (round 2 S1R2-11).** A publish without `release` that repeats a published
  `name@version` is compared with the release the first publish used, not with the newest one imported since, so the
  retry answers `already` instead of `version_not_newer` after a new catalogue release.
- **A retried publish answers the first (phase-3 review S1-18).** `pedagogy.publish_policy` (version 1.1.0, output
  `already`) answers a publish of the same `name@version` with the same release and the same bindings (compared as
  canonical JSON) with the stored policy, `already: true` and the first event's id, `ev_policy_<tenant>_<name@version>`,
  so a retry after a lost answer or a restart gets what the first call did; another draft under a published version is
  still `version_not_newer`.
- **Where the code lives.** The plan names `src/engines/learning/pedagogy`; the dependency rule (ADR 002, ADR 010, ESLint
  boundaries) lets a feature's application layer import no engine. So the runtime is
  `src/features/planning/domain/policy/` (bindings, selector, prediction, access) and
  `src/features/planning/application/policy/`, next to LX-PED0's policy in `src/features/agents/domain/policy.ts`. No
  lesson plan is built here; lesson plans are another helper's (`src/features/planning/lesson`).
- **Ports and adapters.** `TenancyTx` gains `policy` (`PedagogyPolicyStore`) and `predictions` (`PredictionStore`),
  implemented in memory (with the row-level rules of `TABLE_POLICIES` mirrored) and PostgreSQL, covered by
  `src/ports/contract/pedagogy-runtime.contract.ts`. Row-level rules in `src/contracts/authz.ts`: bindings — members
  read, managers write in their own name; policies — members read, managers insert in their own name; predictions —
  only `self` reads, a teacher of the class inserts in their own name.
- **Erasure and export.** A person's predictions are erased with them (context `enrolment`); a binding they saved or a
  policy they published stays, its author anonymised. Their predictions are part of their export (`class_predictions`).
- **Rollback.** The tenant's switch (ADR 049): switched off, nothing is saved, published or predicted; the data stays
  and is there again when switched on. The policy also has its own switch, the setting `pedagogy.enabled` (ADR 016,
  per-tenant feature switches; phase-3 review S2-10), set by a manager with `org.set_feature`: off, every operation of
  it — `pedagogy.list_bindings`, `get_coverage`, `save_binding`, `publish_policy`, `preview_plan`, `explain_decision`,
  `plan.record_class_prediction` and `plan.list_class_predictions` — is refused for every member with the reason
  `switched_off`, and its bindings, policies and predictions stay. Additive only: three new tables, no column changed.

- **The policy in force is derived, and announced as such (changed 2026-12-24, phase-3 review round 3 S2-3-10).** This
  supersedes the sentence above that publishing emits `SettingChanged`. Publishing wrote no setting, so the event told
  of a change the settings store did not hold, and an admin could set `pedagogy.policy_version` at the tenant's level
  for the selector to ignore. Now one source of truth: a tenant's policy in force is its last published policy
  (`inForceOf`), announced by `PedagogyPolicyPublished` alone (`pedagogy.publish_policy` 1.2.0); the setting
  `pedagogy.policy_version` has no tenant level any more (levels platform and section, the learner's device's), so
  `settings.get_effective` never answers a tenant value the server does not use.
- **A final prediction's learners (decided 2026-12-24, round 3 S2-3-15).** A prediction is compared with the answers
  of its window from the class's current learners. One who joined after the window has no answers in it and is not
  counted (a learner counts only with `GETS_IT_MIN_ANSWERS` in the window). One who left the class since is no longer
  counted: like the class picture (docs/adr/047, which is given the class's current learners), the comparison reads the
  answers of the class's learners now and keeps no departed learner's. So `final` means no later answer changes the
  outcome; a learner's leaving still may, and the ADR says so rather than promising more. Keeping the outcome as computed when it became final, or reading the enrolments of the window, is left until a
  teacher's calibration needs it (it would need the enrolment history in a port).

## Consequences

- Nothing AI-produced reaches a learner here: the selector is a fixed order of rules over the teacher's input, and the
  preview is the teacher's. It infers no emotion (the law's rules are refused at binding and dropped at run time). The
  technical file classes LX-PED as not high-risk (docs/compliance/RISK_MAP.md, DPIA §6).
- Screens for bindings, coverage, the preview's reasons and the predictions come in UI-3; their texts are in
  `i18n/inst-pedagogy` (levels, reason codes, standings).
- Gates: `tests/pedagogy_policy.js`, `tests/teacher_prediction.js` (in `tests/run_e2e.sh`), the row-level refusals in
  `tests/rls_isolation.py`.
