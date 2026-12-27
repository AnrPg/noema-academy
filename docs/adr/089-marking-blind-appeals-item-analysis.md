# ADR 089 · Marking a school's exams: blind marking, moderation, release, appeals and item analysis

* **Status:** accepted (2026-12-26); plan task S1-MARK of phase 4 (docs/plan/INSTITUTIONS_PLAN.md, codes ΣΤ5, ΣΤ6, ΣΤ7);
  the owner's decisions for phase 4 (no proctoring; nothing an AI produced reaches a learner or a family without a
  person's approval; a minimum group of five for any figure about learners; teachers are never ranked by their learners'
  results).
* **See:** ADR 010 (contexts: C8 assessment, C19 analytics), 013 (outbox), 016 and 039 (the switch `exams`), 020 (event
  catalogue), 024 (the gradebook), 037 (rubrics), 087 (exams, items, variants, sittings — what marking builds on).

## Context

S1-ASM gives each learner of an exam a sitting with a variant (its items, versions, values and option order) and a
comparability flag, and oral and practical sheets; it leaves marking, the release of results, appeals and item analysis to
this task. Marks decide a learner's progress (AI Act, Annex III point 3 context; no AI system here): they must be given
without knowing whose paper it is, checked by a second marker where the school wants, kept with their history, locked when
final, released only by a person, open to appeal, and the items that misbehave must come back to the bank's authors.

## Decision

### Data (migration `053_marking.sql`)

- `inst.exam_marking`: the setup of one exam's marking — blind or not, allocation by question or by paper, the markers
  (members of staff), rules giving a cell of the blueprint (outcome × level) to some markers, a rubric per open item, the
  second marking (share of scripts in a hundred, disagreement threshold in points), the appeal window in days, the state
  `marking → finalised → released`, who revealed the identities and when (early or not, with the reason kept), who
  finalised and released, the gradebook category.
- `inst.exam_scripts`: one per learner who sat (exam + learner, FK to the sitting) under an **anonymous code**
  (XXXX-XXXX of 30 unambiguous characters, drawn at random, unique per exam). It is the only table that ties a code to a
  learner. It keeps the result per item once final (`items`, `total`, `max`, the comparability flag), the gradebook
  entries written for it, the time of release and the end of the appeal window.
- `inst.exam_responses`: an answer per code and position, with the item's version, kind, cell, points, values and option
  order as the paper had them, the answer (choices as the paper's positions, or text), the markers it is given to, and
  whether its script is in the second-marking sample.
- `inst.exam_scores`: insert-only marks — round `auto` (the key), `first`, `second`, `moderation`, `appeal`; points (halves),
  rubric levels, a note; a mark that replaces another names it (`replaces`) and says why. Nothing is updated or deleted
  by the application: a response's history is all its marks.
- `inst.exam_appeals`: per learner and item position; `submitted → under_review → upheld | rejected`; the reviewer, whether
  they had marked the answer, the points before and after, the regrade's score, the decision's reason.
- `inst.exam_item_analyses` (one row per run, insert-only) and `inst.exam_item_flags` (per item version, exam and flag,
  with its review).

### Blinding policy

- A marker reads responses only by code (row-level security: `examMarker` — named in the row's `markers` and an active
  member of staff; a trigger keeps a score's `markers` equal to its response's, so nobody names themselves onto an answer).
  Markers never read `exam_scripts`, so no view can give them the learner of a code.
- The exam's staff (a teacher of its class, a role allowing `learner.assess` in its unit or above, a manager) see learners
  only once the identities are revealed: `assess.reveal_identities` after finalisation, or **early with a reason** (kept on
  the setup, audited with the code `early`, event `IdentitiesRevealed {early: true}`); releasing the results reveals them
  too. A setup that is not blind shows them from the start.
- A second marker does not see the first mark while theirs is due; only the staff see all marks of an answer.

### State machine of a response

- `unmarked → marked`; in the sample, `unmarked → awaiting_second → marked` (the two marks within the threshold: the first
  stands) or `→ disagreement → marked` by the staff's agreed mark (`assess.reconcile_marks`, a reason required). An
  automatic mark of the key needs no second. An appeal's regrade settles a response above all other marks.
- A marker changes their own mark only by a new one with a reason; another marker's change outside the sample also needs
  a reason. An answer with any mark is not recorded again (`marked_already`).

### Who marks what

- By question: each response goes to the markers of its cell's rule, else to all markers. By paper: each script to one
  marker, dealt in turns in the order the exam's seed gives the codes. The sample marked twice is drawn from the same seed
  (`second|code`), at least one script. The setup can change while marking; the responses so far follow it.
- A marker is a member of staff: a manager is refused anyone else; a teacher, who sees only the people of their classes,
  is refused anyone they see who is not staff, and a colleague they cannot see is taken as named (row-level security gives
  that colleague the answers only while they are an active member of staff).

### Recording and the key

- `assess.record_responses`: the exam's staff record the answers (from paper, or from a delivery tool); learners do not
  submit through this task. A choice answer is the paper's positions, checked against the options.
- `assess.auto_grade`: choice items exactly right get full points, else none; a short answer that reads as one of the
  key's answers (`|`-separated, with the variant's values, ignoring case and spaces) gets full points; an unanswered item
  none; everything else is left to people. This is the key, not a model.

### Lock, release, gradebook

- `assess.finalise_marks` locks the marks: refused while a disagreement stands or an answer is unmarked or a script is
  partial; each script gets its result per item; a script with no answer recorded was not sat and gets none. For oral and
  practical exams the result is their sheet's (every criterion marked), the setup made on the fly (not blind).
- `assess.release_results` is a person's call (an agent's or a service's change is refused, `person_acts`): it needs the
  setup's revision and a gradebook category; the caller must be allowed to write grades in every class concerned (the
  gradebook's own rule, `gradebook_not_yours`), the class must have a gradebook (`gradebook_missing`) with that category
  (`category_unknown`), a locked period needs a reason (`gradebook_locked`). Each released script writes one gradebook
  entry (basis points of total ÷ max, its label on the book's scale, taken on the exam's start) with `GradeRecorded`, and
  opens the appeal window. Only then do learners (and guardians) read their script (row-level security on status
  `released`); S1-ASM's sheet shows its marks for those learners (`releasedLearners`).

### Appeals and regrades

- A learner files on an item of their released result, or a guardian for a learner under the age of consent
  (I1-CONS's rule), within the window, one open appeal per item; `AppealFiled`.
- `assess.review_appeal` (the exam's staff) puts it under review with a reviewer — the caller or one of the exam's
  markers. Someone who did not mark the answer reviews it where there is one (`same_marker`; when everyone available
  marked it, it goes ahead and the appeal says so). A staff member who takes it themselves decides it (or a manager);
  a named marker's review is decided by the exam's staff, who write the result and the gradebook.
- `assess.decide_appeal` rejects or upholds with a reason. Upholding adds an `appeal` score that replaces the current one
  (the raw marks stay), recomputes the script, and, when released, records a gradebook entry that replaces the last one
  with the reason. `AppealResolved` (and `GradeRecorded`).

### Item analysis (classical test theory)

- `assess.compute_item_analysis` after finalisation: per item version, the p-value (mean points ÷ points), the
  point-biserial correlation with the rest of the paper (as a fraction, since variants differ in points), upper − lower
  27 %, and for choice items each option's choices overall and in both groups; per variant, its mean. Figures in
  thousandths. **Nothing is shown for fewer than five** scripts (an item's takers, a variant's, the exam's).
- Flags for the bank: `too_easy` (p > 0.9), `too_hard` (p < 0.2), `negative_discrimination`, `low_discrimination`
  (< 0.2), `distractor_unused`. A flag is recorded on the item's **version** and exam; it never changes the item (a person
  makes a new version). Its review (`accepted`, `dismissed`) survives later runs; an open flag no longer raised is
  `cleared`. No figure compares markers or teachers.

### The owner's screens (UI-4) get their queries

- Marking queue A/B/C: `assess.get_marking_queue` views `questions` (each question's progress and what waits for the
  caller), `papers` (each code's), `question` / `paper` (the answers with stem, options in the learner's order, key,
  rubric and, for the staff, all marks).
- Appeals A/B/C: `assess.list_appeals` (filter by exam, learner, status; counts per status) and
  `assess.get_appeal_history` (the answer's marks for the staff and the reviewer).
- Item analysis A/B/C: `assess.get_item_analysis` views `table` (sorted by blueprint, p or discrimination; flagged only),
  `item`, `variants`; `assess.list_item_flags` across exams for the bank.

### Not done here, and why

- **Multistage variants** (the next stage chosen by the answers to the first): not added. Routing between stages needs
  live delivery (answers taken during the sitting and a paper composed while it runs); this task records answers after
  the fact. They belong with an online delivery task; S1-ASM's draw stays single-stage.
- **AI suggestions for marks**: none. Marks are given by people or the key; nothing a model produced reaches a learner.
  Should a later task draft marks with a model, they come as drafts a person approves (the ai_draft pattern), and the
  task is classed again under the AI Act.

### Rules, events, switch

- Refusals are `input.constraint` with `params.rule` (`MARKING_RULES`; words `inst.exam.marking.problem.<rule>` in
  i18n/inst-exam, every language), audited with their rule. Every command emits its event, ids and counts only (no answer,
  reason or code): `MarkersAssigned`, `ResponsesRecorded`, `AutoGradeProduced`, `ResponseMarked`, `MarksReconciled`,
  `ScoreFinalised`, `IdentitiesRevealed`, `ResultsReleased` (+ `GradeRecorded`), `AppealFiled`, `AppealUnderReview`,
  `AppealResolved` (+ `GradeRecorded`), `ItemAnalysisComputed`, `ItemFlagReviewed`.
- **The same switch `exams`** (default on; codes ΣΤ1–ΣΤ8): marking is part of a school's exams, so one switch hides the
  whole of it; off, every one of these operations is refused with `switched_off` and the data stays.
- **Retention** (phase-4 review S1-08). Responses, scripts, scores and appeals have no period of their own: they are a
  part of the learner's assessment record, kept with the exam as long as the school must show it (as grades are), and go
  with the person's erasure.

### Review round 1 (S2-03, S2-12)

- **The second mark is blind for the staff too (S2-03).** A second marker who is also on the exam's staff (a colleague of the
  department double-marking) is the usual case in a school. While a response is due for the caller — unmarked and given to
  them, or a sampled answer waiting for their second mark — the queue hides the points that stand and every score from them,
  staff or not. Once their own mark is in, the staff see all marks again; a member of staff who does not mark that answer
  sees them throughout.
- **IRT reads an item's kind from its version (S2-12).** `markedResponses` decides right-or-wrong from the item version's
  kind (or another learner's response to the item), not from whether this learner's response row exists, so an unanswered
  choice item scores 0 on the same 0/1 scale and no longer turns the item polytomous or refuses 2PL.

### Review round 2 (S2-R2-01)

- **Results keep the codes apart from the learners while marking is blind (S2-R2-01).** `assess.get_results` for staff,
  while the exam's blind marking is open and the names are not revealed, shows neither the learners nor the anonymous codes
  of the scripts, and a request for one learner's result is refused (`blind_marking`). Every staff read of scripts and
  codes was checked for a path from a code to a learner; the exam's own views follow docs/adr/087 (review round 2). The
  learner still reads their own result once released, and staff read everything once the names are revealed.

## Consequences

- Migration `053_marking.sql` (seven tables under row-level security, erasure in `006_retention.sql` before the sittings,
  export of scripts, responses, scores and appeals in `028_iam.sql` and `EXPORT_PARTS`), the generated policies in
  `090_policies.sql`; the MarkingStore port with memory and postgres adapters and its contract; 19 operations, 5 new events
  (`ResponsesRecorded`, `ResultsReleased`, `AppealUnderReview`, `ItemFlagReviewed`, and `ScoreFinalised` now emitted);
  the gate `tests/marking_appeals.js`.
- The code lives in `src/features/assessment` (application/marking.ts, domain/marks.ts, domain/analysis.ts): the lint's
  boundaries allow no deeper feature folder.
- Compliance: RISK_MAP (no AI system, risk high, Annex III point 3 context), DPIA, record P30.
- Wired to the features that read released results (src/adapters/exam-results/marking.ts, read only, as the caller):
  LX-EXAM's MarkingExtension (docs/adr/090) — final once a person released the results, the round growing by one with
  each upheld appeal, the released scripts' item points with the option chosen in the version's own order — and S1-GRD's
  ItemResponseSource for IRT (docs/adr/091) — the released scripts' item scores, right-or-wrong items as 0/1, other items
  in whole or half points. Marking records no help given while answering, so no written response is marked as supported;
  an accommodation that changes what is measured shows through the sitting's comparability. An exam piece of a learner's
  portfolio shows the released result (total and max) where the reader may read the script.
- Screens come with UI-4.

### Screens of review round 2 (integration)

- Once the marks are locked, the marking screen reads the results; while the names are hidden they carry no codes and no
  learners, and the screen says how many scripts are marked and that the names stay hidden until they are revealed,
  instead of listing rows that name nobody.
