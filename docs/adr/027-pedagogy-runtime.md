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
- Phase 3 (plan LX-PED, 2026-12-24) carries this out in docs/adr/063: a tenant's bindings over the defaults with a
  coverage per term, published policies, the seven priority levels (law › accommodation › locked › assessment ›
  restricted › policy › learner preference) and a reason code on every rejection; myths are never bound or chosen.
