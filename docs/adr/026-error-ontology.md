# ADR 026 · One error ontology (5 facets), a hypothesis tracker, diagnosis only when it changes the teaching

* **Status:** accepted (2026-12-22, the owner approved the institutions architecture and its decisions Α1–Α4).
* **See:** the institutions architecture (https://claude.ai/artifact/LTrkdPGzLPcef1n17vtYhg), docs/plan/INSTITUTIONS_PLAN.md; error ontology (https://claude.ai/artifact/74UtDLuh3NS5KQ2YbUyjy1)

## Context

Packs already say which kind of mistake to expect at each knowledge point (the 13 `cats` of the chapter maps), which
concepts are confused (`with`), why a distractor is wrong (`why`) and which misconception a trap tests (`trap`). Nothing in
the app turns a wrong answer into a cause and a remedy.

## Decision

- One **error ontology** with five facets: observable form, thinking frame, failure subtype (10 families, about 70
  subtypes, plus `item_defect` and `interface_barrier`, which are not the learner's), probable cause (D01–D21) and the
  content misconception (a library per pack, starting from each `trap.misconception`). Ids are stable English snake_case;
  labels come in every UI language through the i18n catalogues. The data lives in `src/contracts/errors/`, with a version.
- A **crosswalk** (data) maps the 13 `cats` → subtypes → causes → model dimension → first remediation.
- Packs may tag each wrong option next to its `why` (`tags`: a misconception id or a failure subtype); old packs read
  without tags, and tags for them are proposed by the Quality agent and approved by a human (decision Σ-Ε).
- A **hypothesis tracker** keeps hypotheses with states and support levels; a **probe** is offered only when its answer
  would change the teaching (no probe when two hypotheses share the remedy); gaps are searched in the concepts' `needs` and
  the Roadmap's links, never in a separate knowledge graph.
- Hypotheses, mastery and rechecks are versioned derived records of the fold, recomputed when a rule changes.

## Consequences

- No strategy loadouts and no knowledge graph: diagnosis uses only what noema-academy already has.
