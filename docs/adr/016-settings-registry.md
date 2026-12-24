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
- **Per-tenant feature switches (added 2026-12-24, phase-3 review S2-10).** A feature of the institutions' area whose
  rollback is "feature flag per tenant off: the data stays, the feature is hidden" is a boolean setting
  `<feature>.enabled` with the levels `platform` and `tenant`: `tdev.enabled` (teacher development, ADR 062),
  `plan.enabled` (lesson planning with its outcomes, checks and AI drafts, ADR 060, 061) and `pedagogy.enabled` (the
  pedagogy policy at run time and the teachers' predictions, ADR 064); the list is `FEATURES` in
  `src/contracts/features.ts`. The tenant's level is kept in one store for every feature — `FeatureSwitchStore`
  (`src/ports/features.ts`, `TenancyTx.features`; memory and PostgreSQL adapters, contract tests in
  `src/ports/contract/features.contract.ts`), the table `inst.feature_switches` (`cloud/sql/institutions/039_feature_switches.sql`,
  one row per tenant and feature, never deleted but with its tenant) — read by every member and set by the tenant's
  owner or admins in their own name (row rules in `TABLE_POLICIES`, `src/contracts/authz.ts`). The effective value is
  the tenant's switch when a manager set one, else the platform's level, the registry's default for this app version
  (`featureEnabled`; the API keeps no platform assignments of settings yet). Two operations of `org.*` (context C2):
  `org.get_features` (any member: each feature, on or off, and the level that decided) and `org.set_feature` (owner or
  admin, authorize(): `tenant.update`; audited with the feature and `on` / `off`; event `SettingChanged` with the key
  `<feature>.enabled` and level `tenant`; refused with `erasing` while the manager's own erasure is open, as the
  database's trigger refuses it). While a feature is off, every operation of it — reads included, for every member,
  managers too — is refused with `auth.forbidden`, reason `switched_off` (audited), and none of its rows is touched; on
  again, everything is there. The tenant's own `enabled` (ADR 049) still switches all of the institutions' area. This
  store replaced teacher development's own switch table `inst.tdev_switches` and the operation `tdev.set_enabled`
  (the app is unreleased; 039 takes over the rows of an older database once and drops that table).

## Consequences

- Every phase-1 setting of the learning loops (`learning.*`, `metacog.*`, `wellbeing.*`, `motivation.*`, `agents.*`,
  `planner.*`, `memory.*`) is in the registry with its default, so phase 2 only adds levels.
