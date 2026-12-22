# ADR 012 · The operation result envelope and the failure taxonomy

* **Status:** accepted (2026-12-22, the owner approved the institutions architecture and its decisions Α1–Α4).
* **See:** the institutions architecture (https://claude.ai/artifact/LTrkdPGzLPcef1n17vtYhg), docs/plan/INSTITUTIONS_PLAN.md §8.3, ADR 004, src/contracts/result/, src/kernel/failure.ts

## Context

ADR 004 gave every failure a stable `NoemaError` code. A client or an agent still has to guess what to do with a code: try
again, fix the input, ask a human, give up. Successful answers also differ from channel to channel.

## Decision

- Every operation answers an **OperationResult**: `data`, `receipt` (operation, version, idempotency key, correlation id,
  time), `reasons` (why this answer, with references to the events behind it), `nextActions`, `warnings`, `provenance`
  (the versions of the engines, policies and content that produced it).
- Every `NoemaError` code maps to a **failure class**, a **retry class** (`transient`, `permanent`, `unknown`), an HTTP
  status and a client action (`src/kernel/failure.ts`). Errors leave the HTTP API as RFC 9457 problem details with the
  code, the failure class, `retryable`, `retryAfterMs` and the correlation id, and come back into a `NoemaError`
  unchanged (round trip).
- New internal codes for the registry and the platform: `input.invalid`, `input.constraint`, `auth.forbidden`,
  `auth.missing_scope`, `state.not_found`, `state.stale_revision`, `idempotency.key_conflict`, `rate.limited`,
  `quota.exceeded`, `dependency.unavailable`, `dependency.timeout`, `version.unsupported`, `human.approval_required`,
  `ops.unknown`, `settings.*`, `plugin.*`.

## Consequences

- A unit test fails when a code has no failure class, retry class, HTTP status or client action.
- The learner still sees only catalog texts (`err.<code>`); internal codes never reach the learner as themselves (ADR 004).
