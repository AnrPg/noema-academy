# ADR 027 · Pedagogy at run time: bindings, a policy, priorities; the selector never silently overrides the teacher

* **Status:** accepted (2026-12-22, the owner approved the institutions architecture and its decisions Α1–Α4).
* **See:** the institutions architecture (https://claude.ai/artifact/LTrkdPGzLPcef1n17vtYhg), docs/plan/INSTITUTIONS_PLAN.md; learning experience §6

## Context

The content rules Q0–Q12 are a pedagogy without a name. To explain why the app does what it does, and later to let a
teacher choose another pedagogy, the choices must be data.

## Decision

- Pedagogical terms become **bindings**: a term → rules the planner follows (retrieval, spacing, interleaving,
  hyper-correction, metacognition, scaffolding), with a priority.
- In phase 1 one default policy, **"noema self-study"**, binds the existing rules; the tutor's questionnaire answers become
  terms of it.
- The session explains which term led to each move. A teacher's rule (phase 3) beats the default; the selector never
  changes a teacher's choice silently.

## Consequences

- The policy has a version (`pedagogy.policy_version`); every decision record names it.
