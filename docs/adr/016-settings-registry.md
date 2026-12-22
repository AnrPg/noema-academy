# ADR 016 · The settings registry and rollout modes

* **Status:** accepted (2026-12-22, the owner approved the institutions architecture and its decisions Α1–Α4).
* **See:** the institutions architecture (https://claude.ai/artifact/LTrkdPGzLPcef1n17vtYhg), docs/plan/INSTITUTIONS_PLAN.md §11.1, C §3, src/contracts/settings/, src/features/platform/

## Context

Rules of grading, lateness, notifications, mastery thresholds and agent limits differ per institution, unit, programme,
section, group and person. Hard-coding them, or storing them without a schema, makes every institution a fork.

## Decision

- Every setting is declared once (`src/contracts/settings/`): key, JSON Schema, default, the levels where it may be set,
  whether a higher level may lock it, an allowed range or list, the i18n key of its label, the date it was added.
- Levels, from the widest: `platform › tenant › unit › programme › section › group › person`. The **resolver** returns the
  effective value **with its provenance** (which level, set by whom, when). A higher level may lock a value, narrow its
  range or restrict it to a list; a lower value outside the range or list is ignored, with the reason in the provenance.
  Some settings may only move one way at a lower level (only narrower, only lower, only off).
- **Feature flags** are settings whose value is a **rollout mode**: `disabled`, `observe_only`, `soft_block`,
  `hard_block`. A new agent, rule or barrier runs `observe_only` first, then `soft_block`, then `hard_block`, with
  measurement at each step.
- On the device (phase 1) only `platform` (the defaults of this app version) and `person` (the learner's choices, stored as
  `setting.changed` in the learning log) exist; the other levels come with institutions (phase 2).
- Changes are events: `SettingChanged`, `FlagChanged`.

## Consequences

- Every phase-1 setting of the learning loops (`learning.*`, `metacog.*`, `wellbeing.*`, `motivation.*`, `agents.*`,
  `planner.*`, `memory.*`) is in the registry with its default, so phase 2 only adds levels.
