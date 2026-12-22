# ADR 010 · A modular monolith of bounded contexts, each with a public API

* **Status:** accepted (2026-12-22, the owner approved the institutions architecture and its decisions Α1–Α4).
* **See:** the institutions architecture (https://claude.ai/artifact/LTrkdPGzLPcef1n17vtYhg), docs/plan/INSTITUTIONS_PLAN.md §6, ADR 002

## Context

Institutions bring 22 areas of responsibility (identity, organisation, enrolment, classroom, planning, content, assignments,
assessment, gradebook, credentials, communication, tutoring, learning record, signals, learner model, agents, pedagogy,
teacher development, analytics, integration, compliance, platform). They change together often (an enrolment opens a share
contract, a finalised score reaches the gradebook) and one person runs the whole deployment.

## Decision

- One deployment, one code base, 22 **bounded contexts** (C1–C22 of the architecture §6). In `src/` a context is a folder
  `src/features/<context>/` with `domain/`, `application/` and, when it has screens, `ui/`.
- **Public API per context.** Another context imports only the context's `index.ts` (use cases, event types, read ports).
- **No shared table.** Two contexts never write the same table or the same key prefix; they share data through events or
  a read port.
- The contexts that run on the device in phase 1 grow inside the existing features: the learning record, signals and the
  learner model inside `src/features/study`, agents in `src/features/agents`, the platform's settings in
  `src/features/platform`, decision records in `src/features/compliance`.

## Consequences

- A change across two contexts is one commit and one deployment; splitting a context into a service stays possible
  because it already talks only through its public API and events.
- The dependency rule of ADR 002 (eslint-plugin-boundaries) keeps checking the layers inside each context.

## Alternatives

- **Microservices.** Rejected: one owner, no measured bottleneck, and every cross-context change would need a
  distributed transaction or a saga.
