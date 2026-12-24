# ADR 047 · The class picture: four questions and a misconception map from shared answers, k-anonymous

* **Status:** accepted (2026-12-23); phase 2 of docs/plan/INSTITUTIONS_PLAN.md, plan LX-CLASS (PR 17, first part).
* **See:** ADR 018 (the share contract), 026 (the error ontology), 024 (the technical file), 008 (the class space)

## Context

A teacher needs to know, for a class, what it knows, where it gets stuck, who needs help and what to teach again
(Ξ22), and which wrong answers, and the misconceptions behind them, the class picks. The learning log stays on each
learner's device (ADR 018): the server sees only what a learner's share contract lets through. The plan asks that no
cell counted over fewer than 5 learners be shown.

## Decision

- **Worked out, never stored.** `report.get_class_insight` and `report.get_class_misconception_map` read the class's
  shared `answer.given` events (`inst.shared_events`, raw with the option picked, or daily totals) as row-level security
  lets the reader see them, and work the picture out every time (src/features/analytics/domain/insight.ts). Filters: a
  subject (or a Roadmap's subjects by prefix, as share terms name them) and a time from which. At most the newest
  20 000 answers are read; the answer says when older ones were left out (`cut`).
- **The four questions.** A learner's state on an item is their last answer to it. *Knows*: items at least 80 % of their
  learners got right last, and per subject the share of answers right (raw and daily totals together). *Stuck*: items at
  most 60 % got right last, with the wrong answer most of them last gave. *Needs help*: learners with at most half right
  over 5 items or more (daily totals: over 5 answers or more). *Teach again*: a wrong option that 5 learners or more
  still give last, with that group. Every share comes with its 95 % interval (Wilson), so a picture resting on few
  learners shows how unsure it is; who needs help is listed by id, never ranked.
- **The misconception map.** Per item, the wrong options with how many learners ever gave each and how often. The
  options' tags (a misconception and/or a failure subtype, ADR 026) come with the call from the pack the teacher's
  device has: the server never reads packs. With them, the map adds up per misconception (across items) and per
  failure subtype; a failure must be a subtype of the error ontology.
- **k-anonymity (K = 5).** Every cell (an item, a subject, a wrong option, a misconception, a failure subtype) counted
  over fewer than 5 learners is held back and never named; `hidden` says how many were. A group to teach again is offered
  only with 5 learners or more.
- **Who reads.** Only a teacher of the class or a manager of the tenant (`report:read`). Who needs help and the groups
  name learners: these readers already read each learner's shared events (ADR 018), so naming them adds nothing the
  contract does not already let through. Learners and guardians read no picture; a class one cannot see is not found.
  Refusals are audited.
- **Reteaching lessons** (`plan.add_reteach`, `plan:write`, `inst.class_reteach`, `024_class_insight.sql`): a teacher
  of the class or a manager plans a lesson to teach something again (a subject, an item and its wrong option, a
  misconception or a failure subtype), for some of the class's learners (a trigger checks each is enrolled as a learner)
  or the whole class, in their own name; never changed. The picture lists them. The audit names the plan and how many
  it is for, never who; `ReteachAdded` carries ids only.
- **Erasure:** a person leaves the groups of planned lessons; who planned one stays, anonymised. The picture itself has
  nothing to erase: it goes with the shared events (retention category `shared_learning`).

## Consequences

- The picture informs teaching (AI Act Annex III point 3) but is no AI system: counts and shares of answers, with fixed
  thresholds; the teacher decides what to do. The technical file says so (Ξ22).
- A filter narrow enough to isolate one learner still meets the rule: every cell needs 5 learners whatever the filter.
- Observations of the teacher, counter-evidence, re-estimation and disagreement (the rest of LX-CLASS, Ξ23) come in the
  second part, with tests/counter_evidence.js. Screens come in UI-2 (PR 19).
- The screen (UI-2, `src/features/classroom/ui/inst-picture.ts`, `#/inst/class/<class>/picture`) shows only what the
  server returns, lists who needs help by id, and asks the page's root for the options' tags with the event
  `noema-inst-option-tags` (`src/features/classroom/ui/inst-tags.ts`); with no answer the map has no tags.
- Phase 2 review, round 1: the exercises the content-quality analysis voided for the class (docs/adr/048) count for
  nothing in `report.get_class_insight`. A misconception in `report.get_class_misconception_map` names only the options
  whose own cells are shown and counts the others (`hiddenOptions`), so a held-back cell is not named through it.
