# ADR 028 · Metacognition as a programme with stages and measures; the learner sees first; no dark patterns

* **Status:** accepted (2026-12-22, the owner approved the institutions architecture and its decisions Α1–Α4).
* **See:** the institutions architecture (https://claude.ai/artifact/LTrkdPGzLPcef1n17vtYhg), docs/plan/INSTITUTIONS_PLAN.md; learning experience §5, decisions Σ-Α, Σ-Β

## Context

Metacognition is taught, not a button. Learners need to see what the app thinks of them before anyone else does, and
motivation must not rely on guilt or slot-machine rewards.

## Decision

- **Stages 0–5** with gates and fading prompts; every learner starts at stage 0 and reaches 1 after 20 answers; a teacher
  may set a minimum (Σ-Α). Stage 3 is called **study method**: the learner picks one of the existing ways to practise and
  sees whether it worked.
- Calibration (Brier, ECE, bias, resolution) comes from the existing confidence buttons (`answer.given.conf`).
- **The learner sees first**: the observation and the next step on the main view, the evidence and the support one tap
  away (Σ-Β). Nothing about them reaches a third party without a share contract.
- **No dark patterns**: no guilt texts, no fake urgency, no public leaderboard by default, a streak freeze without penalty,
  an intervention budget per session and a quiet mode. Wellbeing is read only from behaviour, never from camera or voice.

## Consequences

- A test checks the texts shown for these situations carry no guilt and no urgency.
