# ADR 029 · noema-api: one HTTP API and one MCP endpoint from the registry, our own router, Supabase sign-in, OpenTelemetry

* **Status:** accepted (2026-12-22); phase 2, PR 1 of docs/plan/INSTITUTIONS_PLAN.md (F3-OBS, P0-API). The owner's phase 2 decisions Δ1 and Δ3 are proposed in the phase 2 plan (https://claude.ai/artifact/31Km7bEQWvfYcqBxrGmyWe); this ADR follows the recommendation and changes with the owner's answer.
* **See:** ADR 011 (operation registry), 017 (API in the cluster), 022 (observability), docs/API_SERVER.md

## Context

Phase 2 puts the institutional features on a server. The registry already describes every operation with its schemas,
errors, scopes and transports, and the operation bus already validates, checks scopes, keeps idempotency and wraps the
result envelope. The connector (src/connector) already speaks MCP with web Request/Response and no framework.

## Decision

- **Driving adapters only.** `src/interfaces/http` and `src/interfaces/mcp` turn requests into `bus.call` and nothing else:
  the operations they serve are those the registry declares for the transport and the bus handles. Paths, methods, tool
  names and the envelope schema come from `src/contracts/operations/transport.ts`, which the generators use too, so the
  published OpenAPI and MCP documents cannot drift from the server.
- **Our own router** (Δ1), web-standard Request → Response like the connector: no framework dependency, the same code runs
  in Node (`src/composition/api-node.ts`) in the cluster (ADR 017: no dependency on Netlify).
- **HTTP**: a query is `GET /v1/<area>/<verb>?input=<JSON>` with an ETag (If-None-Match → 304); a command is `POST` with
  `Idempotency-Key` (replay, or 409 on a different body) and `If-Match` as the expected revision; a job answers 202 with a
  Location. Every answer carries `X-Correlation-Id`, `traceparent`, `RateLimit-Policy` and `RateLimit`; a deprecated
  operation `Deprecation` (RFC 9745), `Sunset` (RFC 8594) and a successor link; every failure is
  `application/problem+json` (RFC 9457) from the failure taxonomy. CORS only for configured origins; bodies over 1 MiB
  are 413.
- **MCP**: `POST /mcp`, protocol **2026-07-28** (stateless: `server/discover`, `MCP-Protocol-Version`, `Mcp-Method` and
  `Mcp-Name` checked, `resultType`, `ttlMs` and `cacheScope` on lists, server info in `_meta`), and the older
  2025-11-25, 2025-06-18 and 2025-03-26 with `initialize` and `ping`. An unknown version is error −32022. A tool answers
  the same OperationResult as HTTP in `structuredContent`; a refusal is `isError` with the problem.
- **Sign-in** (Δ3): the Supabase Auth access token, checked by `src/adapters/jwt/verifier.ts` (ES256/RS256 from the
  JWKS with rotation, or the self-hosted HS256 secret; expiry, not-before, issuer, audience). No token: only operations
  whose audience includes `public`. A `service_role` token is a service principal; a person's token without a `scope`
  claim gets the person's default scopes. Real authorisation (tenants, relations) arrives with `authorize()` (ADR 015).
- **Rate limits**: a fixed window per principal (`src/ports/rate-limit.ts`), cost by the operation's cost class; the
  memory adapter until there are replicas.
- **Telemetry** (ADR 022): one server span per call (continuing the caller's `traceparent`), the metrics
  `noema.operation.calls` and `noema.operation.duration`, exported as OTLP/HTTP JSON without an SDK. Every attribute
  passes the PII filter (`src/adapters/otel/pii.ts`): personal keys, e-mail addresses, tokens and free text are dropped,
  and only their count is kept.

## Consequences

- Gate `api_parity`: `src/composition/api.test.ts` calls every MCP operation over both transports and compares data,
  reasons, next actions, warnings, provenance and the receipt (≥ 10 operations). Gate `telemetry_pii`: the same file
  checks that no personal field reaches the exporter.
- The server serves `ops.describe` and `ops.search` (limited to what it serves) until later PRs wire their operations.
- The Docker image, Helm chart, dashboards and alerts come with PR 3 (P0-DEP); the worker's trace with PR 2.
