# ADR 018 · The share contract per enrolment

* **Status:** accepted (2026-12-22); built in phase 2 of docs/plan/INSTITUTIONS_PLAN.md, the decision is fixed now so that phase 1 does not close it off.
* **See:** the institutions architecture (https://claude.ai/artifact/LTrkdPGzLPcef1n17vtYhg), docs/plan/INSTITUTIONS_PLAN.md §12.2

## Context

The learning log belongs to the learner. An institution needs to see the learning of its courses, and nothing else.

## Decision

- An enrolment carries a **share contract**: which courses and Roadmaps, which kinds of events, raw or aggregated, from when
  to when, under which consent.
- The device filters its log by the contract and sends the matching events tagged with the enrolment; the server keeps
  them idempotently per event id. When the enrolment ends or consent is withdrawn, the stream stops and retention applies.
- What a teacher sees, the learner sees too: every teacher read model has a matching learner query.
- Personal derived records (evidence, hypotheses, metacognition) stay on the device outside the contract (decision Σ-Β,
  learning experience §13.2).

## Consequences

- Phase 1 shows the learner everything first (ADR 028); no hypothesis leaves the device without a contract.
