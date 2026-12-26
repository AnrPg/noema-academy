# Instructions for use for institutions (AI Act art. 13)

Status: **living document** (docs/adr/050). For the institutions (deployers) that turn on Noema Academy's learning
agents and class functions. It accompanies the [technical file](TECHNICAL_FILE.md) and is handed to every institution
with the [DPA](DPA.md) before its first learner is admitted. The functions it covers are the high-risk codes of
[high_risk.json](high_risk.json) (Annex III point 3(b), (c)); the obligations under the AI Act apply from 2 December
2027, and the institution is asked to follow them from the start. `tests/compliance_file.py` checks that every
high-risk code is named here.

## 1. Provider

The provider of Noema Academy (the owner of noema-academy); particulars and contact on the institution's signed copy of the [DPA](DPA.md).

## 2. Intended purpose

- Help a learner study, and help their teachers see learning and steer practice. The system **proposes**; a person
  decides anything that matters: what a class does next, a grade, a level, a group.
- **Not intended for:** admission or selection of learners, deciding a grade or a level on its own, ranking learners or
  teachers, monitoring behaviour during tests (no proctoring), inferring emotions, evaluating staff. Using it for these
  is outside its purpose and its risk assessment.

## 3. The functions, what they do and their limits

| Code | What it does | Main limits |
|---|---|---|
| Ξ1 | Mastery from evidence with its observation condition; only independent evidence counts | Thin evidence gives "needs a check", not a verdict |
| Ξ5 | Hypotheses about the cause of a learner's errors, with support levels | A hypothesis is never a diagnosis; it may be wrong |
| Ξ6 | A discriminating question when the answer changes the teaching, at most one a day | None in an exam |
| Ξ7 | Looks for a missing prerequisite in the concepts a pack declares | Only as good as the pack's `needs` |
| Ξ9 | Rechecks after 1, 7, 21, 35 days; finds relapses | Closes a hypothesis only after independent success on two days |
| Ξ10 | Composes the session: what comes next | A proposal; the learner may take an alternative |
| Ξ11 | "Why this" and 2–3 alternatives | The reasons are the engine's, written in words by templates or a model |
| Ξ20 | Progress views and mastery criteria; proposes a level test | Never imposes a level |
| Ξ22 | The class picture: what the class masters, its misconceptions, groups, a feedback lesson | Only learners who share; a cell under 5 learners is held back, each share shows its 95 % interval |
| Ξ23 | A teacher's observation, counter-evidence, a re-estimate, a learner's disagreement | Feeds the same evaluation; corrects, never punishes |
| Ξ28 | Measures each intervention's outcome before an agent's policy is promoted | No experiments between policies in an institution without approval |
| Ζ5 | Early warnings to the staff: attendance, missing or late work, a drop of the grades against the school's thresholds | A suggestion, never shown to the learner or the family; a person reviews it and decides; no emotion inference |
| Ζ6 | An AI drafts the comment of a progress report | Only a draft, marked as AI's; a person edits, approves and sends it |
| Ζ7 | Normalisation of an assessment's grades: z, T, percentile, curve, IRT (Rasch, 2PL) | Raw grades never change; previewed, recorded, undoable; groups of at least 5; IRT needs enough responses and may not converge |
| Μ5 | Wellbeing alerts to the counsellor and the wellbeing alert reviewer: a sudden drop of hand-ins or attendance, many late nights of work, against the school's thresholds | A draft until a person reviews it; never shown to the learner, the family or the teachers; an invitation to talk only by a counsellor after review; no emotion inference, no camera or voice, no message read |

- **Accuracy and robustness:** decisions are deterministic engines: the same events and the same policy version give
  the same decision, and every decision has a record that replays it (technical file §4, §6). The engines are tested
  with synthetic learners of known truth per language, age group and device; the results and their known gaps are in
  the technical file. A language model only writes text about reasons it is given; if its output fails the schema, a
  template is used.
- **Input data:** the learner's own learning log and, in an institution, only the events their share contract lets
  through. Exercises with a defect (⚑) are taken out of the evidence. The institution keeps the content it assigns
  correct and suitable for its learners.
- **Groups who may be affected differently:** learners who practise on a phone with short sessions, learners in a
  language other than the pack's, learners with accommodations. Watch the uncertainty shown with each state.

## 4. Human oversight (art. 14)

- **Who:** the institution names the staff who oversee the functions (teachers for their classes, managers for the
  tenant) and makes sure they understand them (AI literacy, art. 4): what a state, a hypothesis and a support level
  mean, and that each can be wrong. This document and the in-app "why this" are the minimum.
- **How:**
  - Every proposal shows why, the evidence one tap away, and alternatives; the learner and the teacher may refuse it.
  - A teacher may add an observation or counter-evidence, ask for a re-estimate, and set the mastery threshold of
    their class (0.75–0.95).
  - A learner may disagree with what is said about them; the disagreement is shown beside it.
  - Operations an agent may not do alone wait in the tenant's oversight queue: `approve` before they run, `review`
    before a learner sees the result. Only a person decides, and the decision is recorded (ADR 024).
  - Any decision can be overridden; the override is recorded with the decision.
- **When not to rely on it:** a state with "needs a check", a share of the class picture with a wide interval, any
  question of a grade, a level, a group or a placement. A person decides these from all they know.

## 5. Logs (art. 12, 19, 26(6))

- Decisions of the agents are recorded on the learner's device (decision records) and, for what the institution does,
  in the tenant's audit log with a hash chain (`audit.search`, `audit.verify_chain`). The institution keeps the audit
  log at least six months (`audit_log` retention: at least 183 days, default 3650); the app does not let it set less.
  `audit.verify_chain` also checks the chain against its newest anchor, signed hourly with a key the database never
  sees, so a rewritten log is found even when every hash was recomputed.

## 6. What the institution does as a deployer (art. 26, 27)

1. Use the functions as described here, with the oversight of §4 by named, trained staff.
2. Keep the input relevant: assign content that fits the learners, report defective exercises (⚑).
3. Monitor the functions and tell the provider without delay about a risk or a serious incident (art. 73); stop using a
   function when it presents a risk.
4. Keep the logs (§5).
5. Inform staff and their representatives before use, and inform learners and guardians that the functions are used
   and what for (art. 26(7), 26(11)); the app shows "why this" with every proposal, which answers a learner's request
   for an explanation (art. 86) for a decision of the app.
6. Carry out the DPIA with the provider's [DPIA.md](DPIA.md) (art. 26(9), GDPR art. 35) and, as a public body or a
   private one providing a public service, the fundamental-rights impact assessment (art. 27, DPIA.md §5) before first
   use.
7. Use consents per purpose (`ai_features` for the agents) where the lawful basis is consent; a learner whose consent is
   withdrawn is no longer processed from the next event on.

## 7. Changes and lifetime

- The provider records each change of an engine or a policy version in the technical file; decision records carry the
  versions they used. A change that alters what a function decides is announced to institutions before it reaches
  them. The functions need no hardware of the institution: they run on the learner's device and the provider's servers.
