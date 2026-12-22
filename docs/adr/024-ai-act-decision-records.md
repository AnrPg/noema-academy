# ADR 024 · AI Act: decision records and human oversight

* **Status:** accepted (2026-12-22, the owner approved the institutions architecture and its decisions Α1–Α4).
* **See:** the institutions architecture (https://claude.ai/artifact/LTrkdPGzLPcef1n17vtYhg), docs/plan/INSTITUTIONS_PLAN.md §14.3, docs/compliance/, src/features/compliance/

## Context

Systems that evaluate learning outcomes or steer learning in education are high-risk under Annex III point 3 of the AI Act
(applicable from 2 December 2027). They need logging (art. 12), transparency (art. 13), human oversight (art. 14),
accuracy and robustness (art. 15), a risk system and a technical file. Art. 5(1)(f) bans emotion inference from biometric
data in education.

## Decision

- Every agent decision gets a **DecisionRecord**: the agent and its version, the policy version, the inputs (event ids,
  signal and model versions), the candidates and their scores, the chosen action, the reasons, the governor's checks, the
  rollout mode, the seed, the outcome measure, and who overrode it. A record is enough to **explain** the decision to the
  learner (in their language) and to **replay** it (same inputs, same output).
- Operation descriptors carry `risk` (`aiActHighRisk`, `humanOversight`: `none`, `review`, `approve`). `review` and
  `approve` go through a human queue with an override.
- The technical file and the DPIA live in `docs/compliance/`; every task that touches a high-risk function updates its
  section before it closes (checked by `tests/compliance_file.py`).
- No camera or microphone affect detection: wellbeing comes only from behaviour (ADR 028, learning experience §4.7).

## Consequences

- On the device the records stay in the learner's storage; `agents.get_decision_record` and `agents.explain_decision` read
  them.
