# ADR 014 · Multi-tenancy: one database with tenant_id and RLS, a silo per namespace only by exception

* **Status:** accepted (2026-12-22); built in phase 2 of docs/plan/INSTITUTIONS_PLAN.md, the decision is fixed now so that phase 1 does not close it off.
* **See:** the institutions architecture (https://claude.ai/artifact/LTrkdPGzLPcef1n17vtYhg), docs/plan/INSTITUTIONS_PLAN.md §7.5, §12

## Context

Tutors, centres, schools and universities each need their data kept apart, at a cost one person can run on a self-hosted
Supabase in a Hetzner Kubernetes cluster.

## Decision

- Shared database, shared schema: every institutional table has `tenant_id`, indexes start with it, and row-level security
  generated from the policy descriptors (ADR 015) keeps tenants apart.
- A tenant that requires it gets its own namespace (a silo) with the same code; the choice is a composition setting.
- The learner's own learning log stays the learner's (device and own cloud rows); an institution receives only what the
  enrolment's share contract allows (ADR 018).

## Consequences

- Every query, test and RLS policy names the tenant; `tests/sql_policies.py` checks a foreign tenant is refused.

## Implementation (I1-TEN, phase 2)

- Tables `inst.tenants`, `inst.memberships` (tenant, person, roles, status) and `inst.person_state` (the person's active
  tenant), in `cloud/sql/institutions/002_tenancy.sql`. The API connects as `noema_app`, which owns no table, so the
  policies always apply to it; each unit of work names its person with `set_config('noema.person', …, true)`, read by
  `inst.current_person()`.
- Until the policy descriptors of ADR 015 generate them (I1-AUTHZ), the policies are written by hand: a person sees a tenant
  they hold an active membership in, their own memberships, and every membership of a tenant they manage (owner, admin);
  only a manager changes a tenant or adds members; a founder's first membership is their own owner membership; no deletes
  (retention does that, M2-RET). The helper functions are `security definer` and name their parameters apart from the
  columns (`p_tenant`, `p_roles`): in an SQL function a column wins over a parameter of the same name.
- Tenant defaults per kind (Abstract Factory): a tutor's practice is self-serve with at most 30 members and one unit (Δ11);
  a centre, a school or a university is created by the platform's service, with units.
- A tenant the caller does not belong to answers `state.not_found`, never `auth.forbidden`, which would tell it exists.
- `tests/rls_isolation.py` is the gate: on a throw-away PostgreSQL it crosses two tenants, every table and every role, then
  runs the TenancyStore contract (`src/ports/contract/tenancy.contract.ts`) as `noema_app`; the memory adapter passes the
  same contract.

## Migrations (added 2026-12-24, phase-3 review S1R3-01)

- **A migration that a release shipped is never edited.** Production and staging run each file of
  `cloud/sql/institutions/` once, when it is new; they never run an applied file again. A change to a table, a function,
  a trigger, a policy's source or a grant goes into a new file with a higher number, which redefines what it changes
  (`create or replace`, `drop … if exists` then `create`, `alter … if not exists`). Each new file stays idempotent and
  says in its header what it needs and what runs before it.
- **The newest file that defines a thing wins.** An older file is never run again alone: to build or rebuild a database,
  run every file in order (`001_platform.sql`, then `002` onwards by their names, then `090_policies.sql` last; 090 is
  generated from `src/contracts/authz.ts` and is the one file that is run again whenever it changes).
- A file a newer file depends on goes before it by its name: `036_plan_review_operations.sql` creates
  `inst.plan_review_operations()`, which `038_phase3_r1.sql` needs, where it is missing (it was added to 033 in place
  after v2.0.0). `042_upgrade_v2.sql` holds the final definitions of what round 2 of the phase-3 review changed in 006,
  008, 018 and 033 after v2.0.0 had shipped them.
- `tests/rls_isolation.py` checks the upgrade: a database built from the newest release tag's files (`v*`, fetched from
  origin with depth 1 when a shallow CI checkout lacks it), then today's newer files in order and 090, must have exactly
  the schema of a fresh build: every function's definition and rights, trigger, relation with its row-level security and
  rights, column, index, constraint and policy. An erasure then runs to its end on the upgraded database. On a CI runner
  the check cannot skip.
- `.github/workflows/ci.yml` runs on a change to `cloud/sql/**`, so a migration alone gets the gate before it is merged.
