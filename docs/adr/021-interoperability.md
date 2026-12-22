# ADR 021 · Interoperability standards behind anti-corruption layers

* **Status:** accepted (2026-12-22); built in phase 2 of docs/plan/INSTITUTIONS_PLAN.md, the decision is fixed now so that phase 1 does not close it off.
* **See:** the institutions architecture (https://claude.ai/artifact/LTrkdPGzLPcef1n17vtYhg), docs/plan/INSTITUTIONS_PLAN.md §10, ADR 006

## Context

Institutions bring their LMS (LTI 1.3), their student information system (OneRoster 1.2), their LRS (xAPI), tests (QTI) and
credentials (Open Badges 3, Verifiable Credentials).

## Decision

- Each standard is an adapter in `src/adapters/` (or `src/interfaces/` when it drives operations) with its own
  anti-corruption layer: no vendor or standard format enters a domain.
- The device's learning log already exports xAPI; new learner events go there with extensions (error, cause, confidence).

## Consequences

- Conformance suites of 1EdTech run in CI for each adapter when it is built.
