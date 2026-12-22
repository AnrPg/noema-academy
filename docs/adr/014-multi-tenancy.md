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
