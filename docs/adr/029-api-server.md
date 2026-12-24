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

## Phase-2 review, round 1 (2026-12-24)

- Supabase's `service_role` key, which has no `sub`, is a service principal (review S1-03). `If-Match` fills a command's
  revision, and a clash answers 412 (review S1-05). A person's token holds `jobs:write`, so they cancel their own jobs
  (review S1-06).
- An `Idempotency-Key` whose handler threw is free again; receipts live 24 hours at most, in a bounded cache (reviews
  S1-01, S1-02). Errors of the database map to `state.stale_revision`, `input.constraint` or `auth.forbidden`; after a
  failed statement a transaction answers its first error and never commits (reviews S2-06, S2-07).
- An internal error answers a generic detail; the server logs its code, type, SQLSTATE and a fingerprint of the stack,
  never its message (reviews S1-14, S1-15). Problem types are `urn:noema:problem:<code>` (review S1-23).
- A query whose input is sensitive (`sensitiveInput`, first `enrol.get_invitation`) is served as POST with the input in
  the body and answered `no-store`, so invitation codes never travel in a URL (review S1-21).
- HTTP and MCP share the rules of the correlation id (`X-Correlation-Id`) and of the idempotency key (MCP's
  `_meta['noema/idempotencyKey']` is checked as the header is), and `tools/list` counts against the rate limit
  (review S1-28).
- `/readyz` checks the database and its pgmq extension (cached five seconds); on SIGTERM it answers 503 for
  `NOEMA_DRAIN_MS` before the server closes (review S1-24).
- Members, roles, relations and display names are managed by operations (review S1-04): `iam.list_members`,
  `iam.get_people`, `iam.set_display_name`, `iam.set_member_role`, `iam.remove_member`, `iam.add_relation`,
  `iam.remove_relation`, `iam.list_relations` and `iam.explain_access`; an agent's changes wait for approval, only an owner
  gives or takes the role owner, and the last owner keeps it. A member names themselves (at joining, or later); a name is
  read only for people the caller may see (review S3-02).
- No image is built without the type check, the unit tests and the row-level security gate (`verify` in image.yml), and
  the staging smoke test reads its hosts from the repository variables `STAGING_API` and `STAGING_WEB` and checks that
  CORS allows the app's origin (reviews S1-16, S1-22).
