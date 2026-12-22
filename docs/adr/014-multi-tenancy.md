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
