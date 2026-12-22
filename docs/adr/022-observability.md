# ADR 022 · Observability and service levels

* **Status:** accepted (2026-12-22); built in phase 2 of docs/plan/INSTITUTIONS_PLAN.md, the decision is fixed now so that phase 1 does not close it off.
* **See:** the institutions architecture (https://claude.ai/artifact/LTrkdPGzLPcef1n17vtYhg), docs/plan/INSTITUTIONS_PLAN.md §15

## Context

A server serving institutions needs traces, metrics and logs, without personal data in them.

## Decision

- OpenTelemetry in every server composition root, with the trace carried from the client (`traceparent` in HTTP, `_meta`
  in MCP); a collector in the cluster to Tempo, Prometheus and Loki, with Grafana.
- Every operation has a service level (for example p95 under 300 ms for queries, 99.9 % success for commands).
- Logs carry ids, never names; a CI scan checks it. On the device the Telemetry port stays local.

## Consequences

- The operation descriptor's `costClass` and `timeoutMs` feed the service levels.
