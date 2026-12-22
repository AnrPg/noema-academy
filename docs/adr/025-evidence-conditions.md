# ADR 025 · Evidence with its observation condition; mastery only from independent evidence

* **Status:** accepted (2026-12-22, the owner approved the institutions architecture and its decisions Α1–Α4).
* **See:** the institutions architecture (https://claude.ai/artifact/LTrkdPGzLPcef1n17vtYhg), docs/plan/INSTITUTIONS_PLAN.md; learning experience §3 (https://claude.ai/artifact/YLkTqTLrgoQU6GFMt6LkUf)

## Context

The learning log says right or wrong; it does not say whether the answer came after a hint, after the solution was shown,
on the same exercise again, or in a boss round. Counting all of them alike calls a learner "mastered" who only succeeded
with help.

## Decision

- **Evidence** is a projection of the existing fold, never a new log: each answer becomes evidence with a **condition**
  (independent, supported, after reveal, same-template repeat, diagnostic, graded, human observation, self report,
  invalid), a **family** (one scene or question: three actions in one episode count once), what had been **revealed**
  before it, its **validity**, and a weight per learnable (`lr`).
- Boss and lightning answers are independent evidence; activity hints make the evidence supported.
- A ⚑ report invalidates the exercise's evidence until it is resolved, and everything that rested on it is recomputed.
- **Mastery comes only from independent evidence**; supported evidence counts toward autonomy (the level of help), never
  toward mastery. The thresholds are settings (`learning.mastery.*`; a teacher may set 0.75–0.95, default 0.85, decision
  Σ-Δ).

## Consequences

- The same log gives the same evidence (deterministic replay).
