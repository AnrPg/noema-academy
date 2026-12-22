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
