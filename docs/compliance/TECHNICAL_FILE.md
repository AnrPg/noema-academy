# AI Act technical file: the learning agents of noema-academy

Status: **living document** (docs/adr/024). It follows Annex IV of the AI Act for the functions listed in
[high_risk.json](high_risk.json): high-risk under Annex III point 3 (education) once institutions use them; the obligations
apply from 2 December 2027. Every task of docs/plan/INSTITUTIONS_PLAN.md that builds one of them updates its section here
before it closes; `tests/compliance_file.py` checks it.

## 1. General description (Annex IV §1)

- **Provider:** the owner of noema-academy. **Intended purpose:** help a learner study (self-study, phase 1) and, from phase 2,
  help teachers and institutions see learning and steer practice. The system proposes; a person decides what matters
  (ADR 019, principle 13 of the architecture).
- **Where it runs:** phase 1 entirely on the learner's device; decisions are deterministic engines; a language model only
  writes text about reasons it is given (ADR 019).
- **What it never does:** no emotion inference from biometric data (art. 5(1)(f)): no camera or microphone affect
  detection; wellbeing comes only from behaviour. No proctoring or monitoring of behaviour during tests. No ranking of
  learners by default, never of teachers.

## 2. Risk management system (art. 9)

| Risk | Measure | Where |
|---|---|---|
| A wrong diagnosis labels a learner | Hypotheses carry support levels, not certainties; "needs a check" when evidence is thin; the learner sees and can disagree | ADR 026, learning experience §3, §5 |
| Help counted as mastery | Evidence keeps its condition; mastery only from independent evidence | ADR 025 |
| Over-intervention, fatigue | Intervention budget per session, quiet mode, quiet hours | ADR 028, settings `wellbeing.*` |
| A new agent misbehaves | Rollout modes: observe_only, then soft_block, then hard_block, with measurement at each step | ADR 016, ADR 019 |
| A defective exercise blames the learner | ⚑ invalidates its evidence (`item_defect`), everything resting on it is recomputed | ADR 025, 026 |
| Pseudo-science ("learning styles") | The governor refuses proposals that rely on it | ADR 019 |

## 3. Data and data governance (art. 10)

- Input data: the learner's own learning log (noema.events/v1) and the content of their packs. No training of models on
  learner data. Detectors and models are versioned; their versions are in every decision record.
- Bias checks (art. 15): agent evaluation suites per language, age group and device (phase 1: synthetic learners).

- What an institution receives of the log goes through a share contract per enrolment (ADR 018): the learner accepts its
  terms, the device sends only what it covers, and the teacher reads nothing the learner cannot read too.

## 4. Technical documentation and record-keeping (art. 11, 12)

- Every agent decision writes a **DecisionRecord** (src/features/compliance/domain/decision-record.ts): agent and version,
  policy version, rollout, power, inputs (event ids, component versions), seed, candidates with score terms, the choice, the
  governor's checks, status, reasons, outcome measure, overrides. Stored on the device (IndexedDB `records`), read with
  `agents.get_decision_record`. The same inputs and seed replay the same choice.

## 5. Transparency (art. 13) and human oversight (art. 14)

- Every proposal shows "why this" and "something else" (2–3 alternatives); the learner may refuse without penalty.
- The learner sees first: the observation and the next step, the evidence and support one tap away (decision Σ-Β).
- Operations carry `risk.humanOversight`; `review` and `approve` wait for a human. Any decision can be overridden; the
  override is recorded.
- An assignment Claude drafts from a lesson (ADR 041) reaches learners only when a person of the class publishes it,
  which approves it and settles its review item; Claude cannot publish it.
- A lesson plan Claude drafts (ADR 061) is likewise a draft its class's learners do not read until a person publishes
  it, after its check passes; that publishing approves it and settles its review item; Claude cannot publish it.

## 6. Accuracy, robustness, cybersecurity (art. 15)

- Determinism tests (same events, same policy version → same decisions byte for byte); agent evaluation with synthetic
  learners of known truth; the LLM's output is schema-checked and a template replaces it on failure.

## 7. Quality management (art. 17), fundamental-rights impact (art. 27)

- Changes go through pull requests with the tests of each gate (docs/plan). Deployers (institutions) receive this file and
  a fundamental-rights impact assessment template ([DPIA.md](DPIA.md) §5) before they turn on a high-risk function.

## 8. Post-market monitoring (art. 72) and serious incidents (art. 73)

- Outcome loop per agent (L2-EVAL, LX-OUT): measured effect and guard measures (drop-out, time, ⚑ reports). A serious
  incident is reported to the authority within the art. 73 deadlines; the owner keeps an incident log (phase 2:
  `IncidentRecorded`).

## 9. Functions (one section per high-risk code)

Each section: **Status** (planned · built · in service), the task, the decision it takes, its inputs, the human oversight,
the measures, the tests.

The gradebook (plan G1-BOOK, ADR 045) evaluates learning outcomes (Annex III point 3(b)) but is no AI system: a teacher
records every grade, the final grade and the progress on each outcome are weighted means worked out again from those
grades every time, and the mastery threshold is the teacher's (0.75–0.95). It is kept here because a later function
that proposes grades or levels from it would be one: such a function gets its own code and section before it is built.

Content quality from mistakes (plan LX-QUAL, feature Ξ27, ADR 048) counts shared answers into statistics per exercise
and flags signs of a defect by fixed thresholds; it evaluates content, not learners, and a person decides every change.
It is no AI system and takes no decision about a person.

### Ξ1

- **Status:** built (LX-EVD, phase 1). Evidence with its observation condition; mastery only from independent evidence
  (`src/features/study/domain/learner/l2`, `learn.get_evidence`, `learn.get_failure_trace`).
- **Oversight:** the learner sees the evidence behind each state; a teacher may set the threshold 0.75–0.95 (Σ-Δ).

### Ξ5

- **Status:** built (LX-DIAG, phase 1). Hypothesis tracker with states and support levels
  (`src/features/study/domain/learner/l3/diagnosis.ts`, `learn.list_hypotheses`, `learn.explain_hypothesis`); the learner reads
  the observation and the next step first, the evidence one tap away (Σ-Β); the posterior stays internal.
- **Oversight:** "what happened?" and disagreement by the learner; no hypothesis leaves the device without a share contract.

### Ξ6

- **Status:** built (LX-DIAG, phase 1). Discriminating probes only when the answer changes the teaching; at most one a day
  (`selectProbe`: information gain minus cost; none in an exam, none when the hypotheses share an intervention;
  `learn.answer_probe` records diagnostic evidence, never a grade).

### Ξ7

- **Status:** built (LX-DIAG, phase 1). Gap search in the concepts' `needs` and the Roadmap's links (no knowledge graph)
  (`prerequisiteSearch`: backwards through `needs`, recent independent successes left out, the chain halved).

### Ξ9

- **Status:** built (LX-DIAG, phase 1). Rechecks after 1, 7, 21, 35 days (`learning.recheck.days`); relapse detection; a
  hypothesis closes only after independent right answers in two families on two days.

### Ξ10

- **Status:** built (LX-SESS, phase 1). Session composer over the existing rounds, two lanes, opened from Today's Continue:
  today's plan once a day (`src/features/agents/domain/session.ts`, `agents.get_next_activity`), the next step on Today.

### Ξ11

- **Status:** built (LX-SESS, phase 1). "Why this" and 2–3 alternatives; the learner's choice is recorded apart from the
  proposal (`agents.explain_decision`, `agents.choose_alternative` → AlternativeChosen on the decision record).

### Ξ20

- **Status:** built (LX-PROG, phase 1). Progress views and mastery criteria; a level test is proposed, never imposed
  (`learn.get_progress`; Progress tabs: skills, my mistakes, memory, the week, how I learn).

### Ξ22

- **Status:** built (LX-CLASS part 1, phase 2, ADR 047). The class picture (`report.get_class_insight`,
  `report.get_class_misconception_map`, `plan.add_reteach`): what the class knows, where it gets stuck, who needs help, what
  to teach again and the misconceptions it picks, worked out from the answers of the learners whose share contract lets
  them through (`src/features/analytics/domain/insight.ts`). Counts and shares with fixed thresholds, no model.
- **Oversight:** the teacher decides what the class does; every cell shows how many learners it rests on and its 95 %
  interval, and is held back under 5 learners; groups are proposals the teacher plans or not; no ranking of learners.
  Tests: tests/class_insight.js, src/features/analytics/domain/insight.test.ts.

### Ξ23

- **Status:** planned (LX-CLASS, phase 2). A teacher's observation in two taps, counter-evidence, a re-estimate and a
  learner's disagreement (`learn.record_teacher_observation`, `learn.add_counter_evidence`, `learn.request_reestimate`,
  `learn.disagree`) enter the evaluation of Ξ1 and Ξ5 with their own observation condition.
- **Oversight:** a learner sees what a teacher recorded about them and may disagree; the disagreement is shown beside the
  state and kept on the record.

### Ξ28

- **Status:** built (L2-EVAL, LX-OUT, phase 1). Pre-declared outcome measures and guard measures; no experiments between
  policies in institutions without approval (Σ-Γ). Every decision record declares its measure and due day before it is
  applied; observe-only decisions are the shadow (`src/features/agents/domain/outcomes.ts`, `agents.get_outcomes`,
  `agents.compare_interventions`); a promotion needs enough cases, a gain, and no worse guard (drop-out, frustration,
  over-confidence, time).

### Ζ5

- **Status:** built (S1-GRD, phase 4, ADR 091). Early warnings (`agents.list_warnings`, `agents.acknowledge_warning`):
  attendance (S1-CLS), missing and late work and a drop of the grades of one learner in one class against the thresholds
  the school sets (`src/features/gradebook/domain/warnings.ts`). Counts and means with fixed thresholds, no model; each
  signal names what was measured, the threshold and the records it rests on. No emotion inference, no camera or voice.
- **Oversight:** a suggestion to the class's staff only, never shown to the learner or the family and refused to agents; a
  person names the signals they saw and decides (act with what they will do, seen, not a concern), and the review is kept;
  nothing is sent or changed by a warning; the weekly digest shows counts per class, no names and no ranking of teachers.
  Tests: tests/grades_reports.js, src/features/gradebook/domain/warnings.test.ts.

### Ζ6

- **Status:** built (S1-GRD, phase 4, ADR 091). Progress reports (`grade.create_progress_report` … `grade.publish_report`):
  facts from the gradebook, attendance and work of a period; an AI may write the comment of a draft
  (`grade.draft_report_text`, MCP, human oversight `review`), which marks the report as drafted by AI for good.
- **Oversight:** an agent never approves or sends; a person edits, approves (only with a comment) and sends; the family
  reads a report only once a person sent it; a sent report never changes. Tests: tests/grades_reports.js,
  src/features/gradebook/domain/reports.test.ts.

### Ζ7

- **Status:** built (S1-GRD, phase 4, ADR 091). Normalisation (`grade.preview_normalisation`, `grade.apply_normalisation`,
  `grade.revert_normalisation`): z and T scores, percentile ranks, curves and IRT (Rasch's partial credit model by JML,
  2PL by marginal maximum likelihood with EM; deterministic, with a convergence check; `src/features/gradebook/domain/irt.ts`,
  `normalise.ts`). Accuracy: parameter recovery on generated data of known truth (irt.test.ts); a run that does not converge
  is refused; small samples and misfitting items are named in the run's warnings.
- **Oversight:** previewed before anything is kept; applied only by a person the school's rules allow; the raw grades never
  change and the adjusted ones are shown beside them; every run is recorded with its method, settings and statistics and
  can be undone; groups under 5 learners are never compared; no teacher is ranked. Tests: tests/grades_reports.js,
  src/features/gradebook/domain/irt.test.ts, normalise.test.ts.

### Μ5

- **Status:** built (S1-LRS, phase 4, ADR 097). Wellbeing alerts (`agents.scan_wellbeing`, `agents.list_wellbeing_alerts`,
  `agents.get_wellbeing_alert`, `agents.review_wellbeing_alert`, `agents.route_wellbeing_alert`): a sudden drop of
  hand-ins, a sudden drop of attendance and many hand-ins late at night, over the school's window and against its
  thresholds (`src/features/agents/domain/wellbeing/signals.ts`). Counts and shares with fixed thresholds, no model; each
  signal names what was measured, the threshold and the records it rests on. Only the times of hand-ins and the marks of
  attendance are read: no emotion inference, no camera or voice, no piece of work and no message.
- **Oversight:** read only by the counsellor and the wellbeing alert reviewer of the learner's units (no owner, admin or
  defined role holds their actions); an alert is a draft until a person reviews it, an agent only raises drafts and never
  reviews or routes; a dismissed alert is not raised again within the window; the alert never leaves the two roles: an
  escalation tells the counsellors, an invitation to talk (a counsellor's alone, after review, with the reason written)
  names no signal and no alert; reviews are kept and audited; alerts are deleted 90 days after their last change by
  default. Tests: tests/lrs_wellbeing.js, src/features/agents/domain/wellbeing/signals.test.ts.
