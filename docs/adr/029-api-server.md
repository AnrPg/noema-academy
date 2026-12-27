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
  `application/problem+json` (RFC 9457) from the failure taxonomy. CORS only for configured origins; a body over the
  caller's limit is 413 (below, "Body limits", 2026-12-24).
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

## Phase-2 review, round 2 (2026-12-24)

- A tenant the platform founds always has a person as its owner (review R2-S1-01): a service calling `org.create_tenant`
  must name `ownerId`, a person's id; `inst.found_tenant_owner` gives that person the roles owner and admin, and the
  service never becomes a member. A person who founds a tenant may name only themselves. We chose a named owner over an
  owner invitation, because an invitation can be lost or never accepted and leave the tenant without an owner.
- The last active owner keeps the role under concurrency (review R2-S1-02): the membership guard takes the tenant's
  lock (`inst.memberships:<tenant>`) before it counts the owners, so two owners demoting each other at once cannot both
  commit; the refusal is `input.constraint` with the rule `last_owner` on both adapters.
- Removing a member (`iam.remove_member`, `inst.end_membership`) also ends their enrolments and their open share
  contracts at the same moment, and only active members count as people a caller may see (review R2-S1-03).
- Only an owner changes anything on an owner's row (review R2-S1-07); anyone else is refused with `auth.forbidden` and
  the reason `owner`, by the application and by the database alike.
- A unique violation is `input.constraint` with the rule `unique` (422, not retryable); `state.stale_revision` (412) is
  kept for a revision that changed and for serialization failures (review R2-S1-09).
- A query whose data has a revision answers the strong ETag `"<revision>-<hash>"`, and `If-Match` takes it back as that
  revision (review R2-S1-10).
- A command that changes nothing (adding a relation that exists, removing one that does not, removing an ended member,
  revoking a revoked grant) writes no audit entry and emits no event; the bus answers it with the reason `noop`. An
  agent's `iam.remove_relation` waits for a person's approval, as `iam.add_relation` does (review R2-S1-11).
- The member operations read one membership and the number of owners by keyed reads (`TenancyStore.member`,
  `ownerCount`), add a relation with a keyed insert, and `iam.list_relations` answers in pages (review R2-S1-14).
- `iam.revoke_grant` takes a grant back, and a manager may ask `iam.explain_access` about another member
  (`subjectId`) (review S1-04). `iam.list_members` searches display names (`q`); `iam.get_people` takes up to 50 ids.
- The project's opaque secret keys (`sb_secret_…`) are the service when their SHA-256 digest is configured
  (`NOEMA_SERVICE_KEY_SHA256`), so a deployment without the HS256 secret still has a service path (review S1-03).
- HTTP and MCP count anonymous callers under one rate key, `NOEMA_DRAIN_MS` is validated, and the row-level security
  gate fails when `CI=true` and no PostgreSQL is found (review R2-S1-18).

## Body limits (owner, 2026-12-24)

- The owner's decision (2026-12-24 16:24 UTC): the platform team may send up to 500 MiB, users up to 250 MiB. The limit is
  chosen by who calls, from the `Authorization` header, before a byte of the body is read (`src/interfaces/body.ts`): a
  caller with no token 1 MiB (`NOEMA_MAX_ANONYMOUS_BODY_BYTES`; no person is behind it, so it keeps the old limit), a
  person (learner, teacher, agent) 250 MiB (`NOEMA_MAX_BODY_BYTES`), the platform's service (a `service_role` key)
  500 MiB (`NOEMA_MAX_SERVICE_BODY_BYTES`). HTTP and MCP use the same limits.
- An operation for the service only may declare its own limit (`capabilities.maxBodyBytes`); `pedagogy.import_release`
  declares 512 MiB, the most one JSON text can be (`MAX_JSON_BYTES`, V8's longest string: a larger body could not be
  decoded to parse it). `NOEMA_OPERATION_BODY_BYTES` (`name=bytes,…`) replaces an operation's own limit. It is granted
  only to the service holding all the operation's scopes; anyone else keeps their own limit there. Over MCP the tool is
  known before the body only from `Mcp-Name` (2026-07-28, which must name the tool the body calls).
- Every limit is at most `MAX_JSON_BYTES`; a value in the environment that is not a whole number of bytes keeps the default.
- The body is counted as it arrives and kept once: the Node server streams it to the API without buffering it
  (`src/composition/api-node.ts`); the API reads it into one buffer of the declared `Content-Length`, or joins the chunks
  of a chunked body once. A declared length over the limit is refused before the body is read; a chunked body is refused
  as soon as it passes. A refused or unread body is read to its end and thrown away, so the 413 is written before the
  socket closes. The 413 keeps its shape: `application/problem+json`, code `input.invalid`, rule `maxBytes` (HTTP);
  JSON-RPC error −32600 "request too large" (MCP).
- We chose per-caller limits over one limit for all because a large limit for an anonymous caller is cheap to abuse, and
  over buffering in the Node server because a 500 MiB body would be held twice. The ingress in front of the API must allow
  as much (docs/API_SERVER.md, "Request bodies").

## Body limits by operation (phase-3 review S1R3-03, S1R3-11, 2026-12-24)

This section supersedes, where they differ, the sentences of "Body limits" above that give a person 250 MiB and the
service 500 MiB on every operation, that fill one buffer of the declared `Content-Length`, and that read a refused body
to its end. The owner's decision stands: users may upload up to 250 MiB, the platform team 500 MiB, a catalogue release
512 MiB.

- The large limits apply only to the operations whose input carries bulk data. Each declares it in its descriptor
  (`capabilities.bulkBody`, or its own `capabilities.maxBodyBytes`), and `BULK_BODY_OPERATIONS` in
  `src/interfaces/body.ts` names the same set, which a test holds to the registry: `pedagogy.import_release` (a catalogue
  release, the service only, its own 512 MiB), `plan.import_framework` (up to 2000 learning outcomes),
  `plan.import_case_framework` (a CASE 1.1 package of up to 2000 items and 10 000 associations, docs/adr/094),
  `assign.submit` (a learner's hand-in) and `learn.share_events` (up to 500 learning events from the device).
- On a bulk operation a person may send 250 MiB (`NOEMA_MAX_BODY_BYTES`), unless the operation is for the service only,
  and the service 500 MiB (`NOEMA_MAX_SERVICE_BODY_BYTES`) or the operation's own limit. Every other operation takes
  1 MiB from every signed-in caller (`NOEMA_MAX_SMALL_BODY_BYTES`), the limit all operations had before the owner's
  decision. A caller with no token keeps 1 MiB everywhere.
- A file never passes through the API: `assign.upload_part` answers a signed, resumable upload straight to the file store
  (up to 250 MiB a part, `MAX_PART_BYTES`), so its own body is small and it is not a bulk operation.
- Over MCP the tool is known before the body only from `Mcp-Name` (2026-07-28). A request of an older protocol, or one
  without `Mcp-Name`, gets the small limit, so a bulk tool needs 2026-07-28 to send more than 1 MiB.
- Nothing is allocated from `Content-Length`: the chunks are kept as they arrive and joined once at the end, so a client
  that declares 250 MiB and sends one byte holds one byte. A declared length over the limit is still refused before a byte
  is read.
- One budget of bytes in flight serves the whole process, HTTP and MCP together (`NOEMA_BODY_BUDGET_BYTES`, default
  1 GiB). A body takes its bytes from it as they arrive and gives them back when it is refused or once it is parsed. A
  chunk that would pass the budget ends the request with 503, `Retry-After: 5`: code `dependency.unavailable`, rule
  `bodyBudget`, retryable (HTTP); JSON-RPC error −32603 (MCP). The budget should be above the largest limit (512 MiB), or
  that body is refused even when it is alone.
- A body is decoded and parsed on the event loop. Only a bulk operation can be large, so only those can block other
  requests for long: about 13 ms per MiB of small objects (a 117 MiB array took 1.6 s in the review), and the budget
  bounds how many such bodies wait to be parsed at once. We keep the parse on the event loop for now: a worker thread would copy the bytes and
  the parsed objects across, and the bulk operations are rare (imports by managers and operators, hand-ins).
- An answer written before its request's body arrived whole (a 413, a 503, or a 401 or 404 that never read it) carries
  `Connection: close`. The Node server then reads and throws away what the client still sends for at most 2 s or 1 MiB
  (`UNREAD_GRACE`), so the client reads the answer rather than a reset, and destroys the socket. A refused body is no
  longer read to its end for up to `requestTimeout` (600 s).
- We chose a mark on each operation over a limit per caller alone because a large limit on every operation let any
  learner reserve gigabytes with a few requests (S1R3-03), and a mark in the descriptor keeps the decision beside the
  operation's schema.

## A learner's operations and a share per caller (phase-3 review R4-01, R4-14, 2026-12-24)

This section supersedes, where they differ, the sentences above that give `assign.submit` and `learn.share_events` the
bulk limits, that let one caller take the whole budget, that join the chunks once at the end, and that a client reads
the answer rather than a reset. The owner's decision stands: users may upload up to 250 MiB and the platform team
500 MiB, on the operations whose input is that large.

- `assign.submit` and `learn.share_events` no longer carry bulk data. Each declares a limit of its own
  (`capabilities.maxBodyBytes`), sized from its schema's bounds with a margin, and that limit holds for every signed-in
  caller there, the service included: `assign.submit` 2 MiB (`SUBMIT_BODY_BYTES` in `src/contracts/submissions.ts`: the
  text of 50 000 characters, 200 results and 20 part ids, every character escaped, come to about 0.6 MiB) and
  `learn.share_events` 4 MiB (`SHARE_BODY_BYTES` in `src/contracts/share.ts`: 500 events of about 8 KiB each, an envelope
  of at most about 3.8 KiB and the event's own small data). A learner's files still go straight to the file store.
- `NOEMA_OPERATION_BODY_BYTES` replaces such a limit too. On an operation that people call, the replaced limit holds for
  every signed-in caller; on a service-only operation it is still granted only to the service holding its scopes.
- The large limits stay on `plan.import_framework` and `plan.import_case_framework` (a person 250 MiB, the service
  500 MiB) and on
  `pedagogy.import_release` (the service, 512 MiB). So only a manager's or an operator's import can be large enough to
  block the event loop while it is parsed.
- One caller holds at most a quarter of the budget at once (`BODY_SHARE_DIVISOR` in `src/interfaces/body.ts`), or the
  limit of the body being read where that is larger (a catalogue release from the service). A caller is keyed as the
  rate limit keys it: a principal, and every caller with no token is one. A chunk past the caller's share is refused with
  the same 503 and `Retry-After: 5` as a full budget, so one account that sends large bodies and stalls holds at most
  256 MiB of the default 1 GiB, and everyone else's bodies still fit.
- A body larger than the whole budget is refused with 413, not 503, because it could never fit and a retry would never
  end. A budget below 1 GiB therefore refuses the largest bodies with 413; keep it above 512 MiB, and a quarter of it above
  250 MiB.
- The chunks are no longer joined into a second buffer: the body is decoded to text chunk by chunk, each chunk dropped
  once decoded, so the budget counts what is held.
- A client that keeps sending a refused body fast passes the grace of 1 MiB and may see the connection reset before it
  reads the 413 or the 503. A client should treat a reset during a large upload like a 503 and retry later.
- We chose a limit sized from the schema over keeping 250 MiB for learners because the largest valid input of either
  operation is far below 250 MiB, and a share per caller over a limit on concurrent bodies because a share also bounds many
  small bodies from one account.

## A probe line from the learner's computer (phase 6, 2026-12-26)

- `learn.check_tool_task` declares a limit of its own, 3 MiB (`CHECK_BODY_BYTES` in `src/contracts/companion.ts`), and is
  in `BULK_BODY_OPERATIONS`: a task on the learner's computer (environment `companion`, ADR 083 and 084) sends the probe
  line the Noema Companion gave the device, up to 1 MB (`COMPANION_LIM.lineBytes`), whose quotes are escaped in the body,
  with the task's checks and the rest of the input. It holds for every signed-in caller there; every other input of the
  operation is far smaller.

## Public endpoints outside the registry (phase-5 review S1-01, 2026-12-27)

The LTI 1.3 endpoints (`/lti/v1/*`, docs/adr/092) and the verifiable credentials' endpoints (`/cred/v1/*` and the two
well-known prefixes, docs/adr/104, 105) are routed before the HTTP API, so they never met its body limits. Every body a
stranger posts to them is now read by `src/interfaces/public-body.ts` through the same counting reader and the same
process budget, under a cap of the route: 80 KiB for the LTI login, launch and deep-linking return (an id_token is at most
64 KiB), 8 KiB for the OID4VCI token request, 64 KiB for the credential request, nothing for the nonce; a body over its
cap is refused (413) before it is read, a full budget is 503. The wallets' routes a stranger could flood (the token, the
nonce, the credential and an offer by reference) take one call from a per-client limit of 60 a minute
(`wallet_endpoints`); the client is the socket's peer that the Node server writes into `x-noema-peer` (an incoming one is
replaced), or the entry `NOEMA_TRUSTED_PROXY_HOPS` from the right of `X-Forwarded-For` behind trusted proxies.

**Review 2 (S1-R2-02, 2026-12-27).** One limit of 60 a minute per address for the LTI login and the wallets together
refused a lecture hall: behind the ingress, with `NOEMA_TRUSTED_PROXY_HOPS` unset, every caller was the ingress (one
count for the whole deployment), and even with it set a campus is one address behind its NAT while 200 students click the
LMS's link in the same minute. Now:
- Each guard has its own limiter, so the logins never use up the wallets' count, nor the other way round.
- The LTI login is never counted per address. It costs one lookup of the platform and one signature and keeps nothing,
  so it is counted per registered platform instead, after the lookup (`lti_logins`, `LTI_LIMITS.loginsPerPlatformMinute`,
  3,000 a minute per process, a hall of 1,500 within the minute); an unknown platform is refused as before and counts
  for none. The launch and the deep-linking return are not counted (a launch needs a state the login signed).
- An LTI refusal (the platform's limit, a body too large, a full budget) is the launch page in the person's language
  (`inst.lti.launch.busy`, `too_large`, `unavailable`; 429, 413, 503 with `Retry-After`), what an LMS's frame can show,
  never a JSON problem.
- Behind the cluster's ingress (ingress-nginx, which sets `X-Forwarded-For` to the client's address)
  `NOEMA_TRUSTED_PROXY_HOPS` is `1`, set in the deployment (docs/API_SERVER.md); in production the API logs
  `trusted_proxy_hops_unset` at start when it is 0.
- The limiters are in memory, per process: with N replicas the real limit is N times as high. That is accepted: they
  bound the work one caller makes a process do, not a tenant's quota.
