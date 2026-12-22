# ADR 017 · noema-api and noema-worker run in the Hetzner cluster

* **Status:** accepted (2026-12-22; amended the same day: cluster only, no Netlify dependency); built in phase 2 of docs/plan/INSTITUTIONS_PLAN.md, the decision is fixed now so that phase 1 does not close it off.
* **See:** the institutions architecture (https://claude.ai/artifact/LTrkdPGzLPcef1n17vtYhg), docs/plan/INSTITUTIONS_PLAN.md §4, decision Α1

## Context

The institutional API needs low latency to the database, no execution time limit (LTI, imports, long MCP tasks) and one
place for observability. The database already runs in the owner's self-hosted Supabase in a Hetzner Kubernetes cluster.

## Decision

- `noema-api` (HTTP API, MCP, LTI, OneRoster) and `noema-worker` (outbox dispatcher, projections, server jobs, institutional
  agents) are deployments in the cluster next to the database, and run **only** there.
- **No dependency on Netlify** (the owner, 2026-12-22): nothing new is built to run on Netlify, and the static app, its
  previews and today's connector move into the cluster later, so the Netlify account can be closed. The server code
  stays web-standard (Request → Response), but nothing relies on another host.

## Consequences

- Phase 1 needs no server: everything runs on the device.
