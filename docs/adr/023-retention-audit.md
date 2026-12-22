# ADR 023 · Retention, erasure and the audit log

* **Status:** accepted (2026-12-22); built in phase 2 of docs/plan/INSTITUTIONS_PLAN.md, the decision is fixed now so that phase 1 does not close it off.
* **See:** the institutions architecture (https://claude.ai/artifact/LTrkdPGzLPcef1n17vtYhg), docs/plan/INSTITUTIONS_PLAN.md §12.3

## Context

Schools must keep grades for years; learners may ask for erasure; every sensitive action must be traceable.

## Decision

- Each category of data has a retention policy as a tenant setting (`retention.*`).
- Erasure under GDPR is a saga across every context with a catalogue of dependencies, and it produces a receipt.
- The audit log is append-only with a hash chain per tenant, so any tampering shows.

## Consequences

- On the device the learner's log already never deletes: an undo is an event (log.restored, subject.reset).
