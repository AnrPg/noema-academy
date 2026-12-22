# ADR 015 · Authorisation: RBAC + ReBAC + ABAC in one function, with generated RLS

* **Status:** accepted (2026-12-22); built in phase 2 of docs/plan/INSTITUTIONS_PLAN.md, the decision is fixed now so that phase 1 does not close it off.
* **See:** the institutions architecture (https://claude.ai/artifact/LTrkdPGzLPcef1n17vtYhg), docs/plan/INSTITUTIONS_PLAN.md §14.2, decision Α3

## Context

Institutions need roles (teacher, secretary, head), relations (teacher of this section, guardian of this student) and
attributes (purpose, consent, time).

## Decision

- One function `authorize(principal, action, resource, context) → Decision` with reasons, combining roles per unit,
  relations and attributes. Sensitive decisions are written to the audit log.
- Row-level security is generated from the same relation definitions, so the database agrees with the application.
- Decision Α3: our own function first; OpenFGA or Cedar behind the same interface only if relations pass about 20.

## Consequences

- Operation descriptors carry `authorization` (scopes, relation, purpose, consent); the registry is where the HTTP API, MCP
  and the UI read it.

## Implementation (I1-AUTHZ, phase 2)

- `authorize(asker, action, resource, facts, context) → Decision` lives in `src/features/identity/domain/authorize.ts`;
  every decision carries its reasons (`role`, `relation` with the path, `self`, `grant`, or why not), and
  `explainAccess` adds the asker's roles and relations. A refusal for someone outside the tenant answers
  `state.not_found`, never `auth.forbidden`.
- RBAC: six built-in roles (`iam.list_roles`). A permission holds everywhere in the tenant, or only `via` relations:
  a teacher sees and assesses the learners they are `teacher_of`, and through `co_teacher` those of the teacher they
  work with; a guardian sees the learners they are `guardian_of`. Custom roles per unit come with O1-ORG.
- ABAC: a suspended tenant allows reads only; a switched-off tenant (`enabled: false`) only its managers; a look at a
  learner needs a purpose; the learner reads their own data. A tenant's status is the platform's to set, so
  `org.update_tenant` no longer takes it.
- Service principals (`iam.create_service_principal`, `iam.issue_grant`, `iam.disable_service_principal`): sponsored by
  the manager who creates them, allowed only what a live grant names, refused once disabled, expired or when the sponsor
  no longer manages the tenant. An issuer grants only actions they may do themselves. Running a service principal's own
  calls (a database route without a person) comes with the first institution agent.
- The row rules are data (`src/contracts/authz.ts`, `TABLE_POLICIES`): `npm run gen` writes
  `cloud/sql/institutions/090_policies.sql` from them (tests/gen_golden.mjs fails when it is stale), and the memory
  adapter evaluates the same rules with `rowAllowed`. The policies 002 wrote by hand are replaced by the generated ones.
- Gates: `tests/authz_matrix.js` (role × action × relation against a table written out by hand, the attributes, every
  `org.*` and `iam.*` operation mapped to an action, the same answers over the bus) and `tests/rls_isolation.py` (the
  generated policies on a real PostgreSQL, then the TenancyStore and AccessStore contracts as `noema_app`).
