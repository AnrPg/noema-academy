# ADR 019 · Learning agents in five layers: a blackboard, a governor, decision records

* **Status:** accepted (2026-12-22, the owner approved the institutions architecture and its decisions Α1–Α4).
* **See:** the institutions architecture (https://claude.ai/artifact/LTrkdPGzLPcef1n17vtYhg), docs/plan/INSTITUTIONS_PLAN.md §9.3, src/features/agents/

## Context

Ten learning agents (memory, errors, diagnosis, planner, metacognition, wellbeing, feedback, quality, pedagogy, outcomes)
read the same learner and may want contradicting things. Their decisions must be reproducible and explainable, and fall
under the AI Act once institutions use them (Annex III point 3).

## Decision

- Five layers, each depending only on those below (checked by a test): **L0 events** (the learning log) → **L1 signals**
  (deterministic, versioned derivations) → **L2 learner model** (state per learnable and dimension, memory, metacognitive
  stage) → **L3 aggregates** (class, item statistics; phase 2) → **L4 decisions** (agents, planner, governor).
- Each agent is a plugin with a manifest: what it reads, which actions of the catalogue it may propose, its maximum power
  (`inform › suggest › nudge › block › enforce`), its rollout mode and version.
- Agents write **Proposals** to a shared **blackboard**. One **governor** (a mediator) applies the policies (power limits,
  rollout modes, the intervention budget, quiet hours, no "learning styles"), resolves conflicts and records a **Decision**
  with a **DecisionRecord** (ADR 024). An outcome loop links each applied proposal to the next independent measurement.
- **The LLM only writes text**: it receives reasons, allowed actions and material, answers schema-checked JSON, never
  writes state, and a text template takes its place when it fails or is absent.

## Consequences

- The same events, policy version and seed give the same decisions byte for byte (tested).
- A human can override any decision; the override is itself recorded.
