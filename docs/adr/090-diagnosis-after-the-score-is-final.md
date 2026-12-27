# ADR 090 · The diagnosis after an exam's score is final

* **Status:** accepted (2026-12-26); plan task LX-EXAM of phase 4 (docs/plan/INSTITUTIONS_PLAN.md, code Ξ30); the owner's
  decisions for phase 4 (nothing produced by AI reaches a learner or a family without a person's approval; teachers are
  never ranked by their learners' results) and the owner's choice of screen: a report in two columns (A), with a view of
  the class (B) and of one outcome (C).
* **See:** ADR 010 (contexts: C8 assessment, C15 the learner model), 013 (outbox), 016 and 039 (the switch
  `exam_diagnosis`), 018 (share contracts), 019 and 025 (the learner model, evidence and its conditions), 026 (the error
  ontology), 041 (a grade as an event of the learner's log), 060 (learning outcomes and their maps), 078 (the school's
  library), 087 (S1-ASM: exams, variants, sittings, sheets), 089 (S1-MARK: marking, release, appeals).

## Context

Once an exam's results are final, the same responses that gave a mark can tell a teacher what each learner has mastered,
which wrong models their answers show and what to do next; the learner can get the same picture in words that help them.
LX-DIAG (ADR 019, 025) already reads evidence this way on the learner's device: independent evidence alone decides
mastery, help is tracked apart, a misconception is the same wrong model chosen in different exercises. An exam must not
become a place for probes or hints while it runs, a diagnosis must never change or second-guess a mark, and a report about
a child must not reach the child or the family before a person has read it.

## Decision

### Strictly after the score is final (State machine)

- The diagnosis reads an exam's finalisation (S1-MARK's `ScoreFinalised`: the results released by a person; a regrade or
  an appeal finalises again, round + 1). Before it, `assess.diagnose`, `assess.approve_diagnosis` and every staff view of
  `assess.get_diagnosis` are refused with the rule `not_final`, and a learner finds nothing: no diagnosis, probe or help
  exists while the exam may still change. A cancelled exam is never final.
- A learner's diagnosis moves `draft` → `approved` (by a person of the exam's staff, never an agent); diagnosing again
  after a new round makes a changed one a draft again (its approval is withdrawn and counted) and leaves an unchanged one as
  it was; a diagnosis made from an older round is shown to the staff as stale and cannot be approved (`finalisation_moved`).

### A narrow port of the final results, and S1-MARK's extension point

- `FinalResultsSource` (src/ports/exam-results.ts) is all the diagnosis reads: `finalisation(exam)` and `results(exam)` —
  per learner their sitting's comparability, each item of their variant (the version used, its kind, outcomes, isomorph
  family, the final points, the option chosen as an index into the version's options, whether help was given) and the
  levels of the exam's rubric on the sheet `exam`. It has no write.
- `examFinalResults(marking)` (src/adapters/exam-results/final-results.ts: one adapter over the tenancy unit of work, so
  the memory and postgres stores both serve it) builds it over S1-ASM's ExamStore (sittings — an absent learner has none —, variants, item
  versions, the plan's rubric, the marks of the sheet `exam`; never the oral check, which is about authenticity) plus a
  `MarkingExtension` with S1-MARK's `finalisation` and the final marked `written` responses. Until S1-MARK plugs in, the
  composition passes `null`: nothing is final, so nothing is diagnosed.

### What is read (Blueprint)

- **Per learning outcome** (PD2-PLAN's `lo_…`): an item counts for the cell it fills and every outcome its version shows; a
  rubric criterion counts for the outcomes the exam's diagnosis map links it to. Points are summed in two places that are
  never merged: **independent** (given alone at a comparable sitting) and **supported** (given with help a marker recorded,
  or at a sitting whose accommodation changes what is measured). Only independent points decide the **state**: mastered
  from 80 % of the points, developing from 50 %, not yet below, no evidence without independent points.
- **Misconceptions** come from distractors: the exam's staff tag a choice item's wrong options with a short code (the same
  code on two items is the same wrong model) and, when one fits, a learner's error subtype of the ontology (ADR 026). As
  LX-DIAG weighs them, the families of items whose tagged option was chosen count once each: one is a **weak** sign, two
  **moderate**, three or more **strong**; a weak sign alone never decides a next step.
- **The next step** of an outcome: replace the misconception (moderate or strong), teach again (not yet), practise
  (developing), check again without help (only supported evidence), none (mastered). A criterion at its rubric's top level is
  a strength; at half of its points or below, a next step.
- The map (`inst.exam_diagnosis_maps`, `assess.set_diagnosis_map`) may be set any time; it is checked against the bank, the
  rubric, the school's outcomes and the ontology. The diagnosis is a pure function of the results and the map: the same
  give the same.

### The report: A, B and C

- **A, one learner in two columns** (`view: learner`): strengths (mastered outcomes, criteria at the top) and next steps
  (each outcome with its step, low criteria), with every outcome's independent and supported results apart and its
  misconceptions.
- **B, the class** (`view: class`): per outcome the learners in each state, the next steps asked and each misconception
  seen with the learners whose evidence supports it; per learner their states, counts and whether their diagnosis is a
  draft or stale. Learners are compared with an outcome, never ranked, and teachers are never compared.
- **C, one outcome** (`view: outcome`): the summary and each learner's result on it with their next step.
- **Suggestions of next work**, to the staff only: items mapped to the outcome (PD2-PLAN's outcome maps of kind `item`)
  and published lesson plans of the school's library that serve it (S1-LIB, reaching the exam's unit), at most five per
  outcome; the teacher turns one into an assignment with the existing operations.

### People decide what reaches a learner

- The diagnosis is rules, not a model; still, nothing of it reaches a learner or a family until a person of the exam's
  staff approves that learner's report (`assess.approve_diagnosis`, with a note for them if wanted); an agent's change is
  refused (`person_acts`). Row-level security lets the learner and their guardians read only an approved diagnosis; their
  view leaves out the suggestions and the staff's bookkeeping.

### The learner model, the existing way

- An approved diagnosis gives the learner's own read `logEvents`: one `tutor.exercise_graded` per outcome with
  independent evidence and a subject of the learning log (the outcome's), scored by its share of points (right from half),
  stamped at the finalisation, only when an accepted share contract of the learner names that kind of event and covers the
  subject — the same path as a graded assignment (ADR 041). The device appends them once; supported performance is never
  sent as graded evidence.

### Rules, events, switch

- Refusals are `input.constraint` with `params.rule` (`DIAGNOSIS_RULES`; words `inst.diagnosis.problem.<rule>` in
  i18n/inst-diagnosis), audited with their rule. Every command emits its event, ids and counts only: `DiagnosisMapSet`,
  `ExamDiagnosed`, `ExamDiagnosisApproved` (context C8, Ξ30), and is audited.
- The tenant's switch `exam_diagnosis` (default on, code Ξ30), and `exams` with it: off, every one of these operations is
  refused with `switched_off`; the data stays.

### Review round 1 (S2-11)

- **A family never reads a report from before their regrade.** The staff's view marks a diagnosis of an older round
  `stale`, but a learner and their guardians cannot read the exam's finalisation (the marking setup is the staff's). The
  MarkingExtension (and FinalResultsSource) gain `regradedAfter(learner, since)`: whether one of the learner's own appeals
  was upheld after the moment the report was made from, read through the appeals row-level security lets the family see.
  While that holds, `assess.get_diagnosis` answers the family `not_found`, as before an approval; once a person diagnoses
  again and approves the new report, they read it.

## Consequences

- Migration `054_exam_diagnosis.sql` (two tables under row-level security, erasure in `006_retention.sql`, export of the
  learner's diagnoses in `028_iam.sql`), the generated policies in `090_policies.sql`; the ExamDiagnosisStore port with
  memory and postgres adapters and its contract, which also runs `examFinalResults` over both; four operations, three
  events; the gate `tests/exam_diagnosis.js`.
- **What the integrator of S1-MARK wires:** a `MarkingExtension` (its release as `finalisation`, with the round growing at
  each re-finalisation, and its final marked written responses with the option chosen in the version's own order and a
  `supported` flag) passed to `examFinalResults` in src/composition/api.ts, and a test of the gate run against it.
- Wired in the integration of phase 4: src/composition/api.ts passes `markingExtension` (src/adapters/exam-results/
  marking.ts) to `examFinalResults`, and the gate `tests/exam_diagnosis.js` runs S1-MARK's own operations (responses
  recorded, marked by the key and a person, finalised, released, an appeal upheld) instead of a stub; finalised but not
  released is still not final, and the upheld appeal starts round 2.
- Compliance: RISK_MAP (no AI system, risk high, Annex III point 3 context), DPIA §6, record P31.
- Screens come with UI-4.
