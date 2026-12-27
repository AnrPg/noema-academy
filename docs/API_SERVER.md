# noema-api: running the server

The server of the institutional features (docs/adr/017, docs/adr/029). It serves every operation of the registry that it
handles, over HTTP and over MCP, from one composition root (`src/composition/api.ts`).

## Run it

```sh
npm run api                     # http://localhost:8787 (PORT to change)
curl localhost:8787/healthz
```

## Settings (environment)

| Variable | What it does |
| --- | --- |
| `PORT` | the port (default 8787) |
| `NOEMA_API_VERSION` | the version shown in `/healthz`, the MCP server info and the telemetry |
| `NOEMA_ENVIRONMENT` | `production`, `staging` or `development` (telemetry) |
| `NOEMA_API_ORIGINS` | comma-separated origins a browser may call from (CORS) |
| `SUPABASE_JWKS_URL` | `https://<supabase>/auth/v1/.well-known/jwks.json` (asymmetric keys) |
| `SUPABASE_JWT_SECRET` | the HS256 secret of a self-hosted Supabase (`JWT_SECRET`) |
| `SUPABASE_JWT_ISSUER`, `SUPABASE_JWT_AUDIENCE` | checked when set (`https://<supabase>/auth/v1`, `authenticated`) |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | where telemetry goes: Grafana Cloud's OTLP gateway (`https://otlp-gateway-<zone>.grafana.net/otlp`, the owner's choice of 2026-12-22: no telemetry stack in the cluster); unset: telemetry stays in memory |
| `OTEL_EXPORTER_OTLP_HEADERS` | `Authorization=Basic%20<base64 of instance-id:token>` for Grafana Cloud (a secret) |
| `NOEMA_RATE_LIMIT` | calls per minute per principal (default 600) |
| `NOEMA_MAX_BODY_BYTES` | the most bytes a person's request may carry (default 262144000, 250 MiB; docs/adr/029) |
| `NOEMA_MAX_SERVICE_BODY_BYTES` | the most bytes the platform's service (a `service_role` key) may send (default 524288000, 500 MiB) |
| `NOEMA_MAX_ANONYMOUS_BODY_BYTES` | the most bytes a request with no token may carry (default 1048576, 1 MiB) |
| `NOEMA_OPERATION_BODY_BYTES` | `name=bytes,…`: a service-only operation's own limit (`pedagogy.import_release` declares 536870888, the most one JSON text can be) |
| `NOEMA_MAX_SMALL_BODY_BYTES` | the most bytes a signed-in caller may send to an operation that carries no bulk data (default 1048576, 1 MiB); `NOEMA_MAX_BODY_BYTES` and `NOEMA_MAX_SERVICE_BODY_BYTES` apply only to the bulk operations (docs/adr/029, "Body limits by operation") |
| `NOEMA_BODY_BUDGET_BYTES` | the bytes of request bodies the process holds at once, HTTP and MCP together (default 1073741824, 1 GiB); past it a request is answered 503 with `Retry-After`; keep it above 512 MiB |
| `NOEMA_TRUSTED_PROXY_HOPS` | how many proxies in front of noema-api add themselves to `X-Forwarded-For` (default 0, at most 5): the client of the wallets' OID4VCI exchange's rate limit (60 calls a minute per address) is the entry that many from the right, else the socket's peer (phase-5 review S1-01). **Required behind the cluster's ingress: `1`** (ingress-nginx sets `X-Forwarded-For` to the client's address); with 0 every caller is the ingress and shares one count. In production the API logs `trusted_proxy_hops_unset` at start when it is 0. The LTI login is never counted per address: per platform, 3,000 a minute per process (phase-5 review 2 S1-R2-02) |
| `NOEMA_DATABASE_URL` | `postgres://…` the database with schema `inst` (cloud/sql/institutions); unset: jobs and the outbox live in memory |
| `NOEMA_DATABASE_POOL_MAX` | how many connections the API keeps to the database at most (default 5); a call holds one connection at a time, so the pool is never waited on by a call that holds one already (phase-3 review S1-01) |
| `NOEMA_AGENT_CLIENTS` | comma-separated OAuth client ids of agents: their tokens are agents' over HTTP too (docs/adr/024) |
| `NOEMA_AUDIT_ANCHOR_KEY` | the secret the worker signs the audit chains' anchors with and the API checks them with (docs/adr/023); the database never sees it |
| `NOEMA_RECORD_KEYS` | `id:base64,…`, keys of 32 bytes each: the secret the API seals a student record's details, accommodations, individual plan and guardians' contacts and a family's application with (AES-256-GCM, docs/adr/077); the first key seals, every key opens, so a new key goes first and an old one stays until nothing is sealed with it; the database never sees it; unset with a database: those parts are refused as "not available" |
| `NOEMA_RECORD_KEYS` (noema-worker) | the same key ring, given to the worker too: a roster sync that ends an enrolment keeps its line of history with the reason sealed by it (docs/adr/077, 079); without it such a sync is refused (`no_key`) |
| `NOEMA_RESEAL_DATABASE_URL` (tools/reseal_records.mjs) | `postgres://…` the database as its owner, for the rotation of `NOEMA_RECORD_KEYS` only (phase-4 review S1-18): `node --experimental-strip-types tools/reseal_records.mjs` prints how many values each key id seals and what would be sealed again; with `--apply` it seals every value another key sealed again with the ring's first key (a value changed meanwhile is left to that change); once an old key's count is 0 it leaves the ring of the API and the worker; exit 1 while a value no key of the ring opens is left |
| `NOEMA_DRAIN_MS` | how long `/readyz` answers 503 after SIGTERM before the server closes |
| `NOEMA_PERSON_CLIENTS` | comma-separated OAuth client ids of the app's own clients: a token that names any other client is an agent's (docs/adr/024); empty, every token that names a client is an agent's |
| `NOEMA_AUDIT_ANCHORED_SINCE` | the time (ISO 8601, e.g. `2026-12-24T00:00:00Z`) since when every audit entry must be anchored; `audit.verify_chain` reports a later entry without an anchor (docs/adr/023) |
| `NOEMA_SERVICE_KEY_SHA256` | comma-separated SHA-256 digests (hex) of the project's opaque secret keys (`sb_secret_…`): such a key is the platform's service |
| `NOEMA_PACKS_URL` | the public bucket of published packs (`https://<supabase>/storage/v1/object/public/noema-public`): `learn.check_tool_task` grades a published tool task with its pack's checks, not the device's (docs/adr/057); unset: the device's list, marked `assertionsFrom: "device"` |
| `NOEMA_TOOL_NONCE_SECRET` | at least 32 characters, the same on every API replica: the key of `learn.tool_nonce`'s nonces (checks of a published tool task on the learner's own computer, docs/adr/083), so a nonce one replica issued is taken on another; unset: `NOEMA_RUNNER_SECRET`, else a key of this process (one replica only; the API logs `noema.api.tool_nonce` at start). Single use is per process: across replicas or a restart a nonce could be taken twice within its 5 minutes, by its own person, for the same task (the accepted limit) |
| `NOEMA_AUTH_URL` | Supabase Auth's address for its admin API (`http://supabase-auth:9999` in the cluster, or `https://<supabase>/auth/v1`): accounts for the people a roster brings, children's sessions, SAML providers (docs/adr/079); unset: a development server keeps them in memory |
| `NOEMA_AUTH_SERVICE_KEY` | the `service_role` key Supabase Auth's admin API takes (a secret; noema-api and noema-worker alone hold it) |
| `NOEMA_SECRETS_KEY` | 32 bytes in base64: seals an OIDC client secret and a roster source's secret (AES-GCM); unset, no such secret is kept and those connections are refused (`secret_unsealable`) |
| `NOEMA_SECRETS_KEY` as a key ring | `id:base64,…` (phase-4 review S1-R2-09), as `NOEMA_RECORD_KEYS`: the first key seals, every key opens, so a new key goes first and the old one stays until nothing is sealed with it. One key alone (plain base64, as before) is the key `v1`, and the values it sealed open with the key named `v1` in a ring: to rotate, set `new:…,v1:<the old key>` on noema-api and noema-worker, run `tools/reseal_records.mjs` with `NOEMA_SECRETS_KEY` (it seals again roster sources' secrets, OIDC client secrets, LRS credentials and pseudonym keys; a pseudonym key keeps its value, so the learners' pseudonyms stay), and take `v1` out once its count is 0. Malformed: no secret is kept, as unset |
| `NOEMA_API_PUBLIC_URL` | the API's public address (default `https://api.noema-academy.com`): the SCIM base URL a school gives its identity provider is `<it>/scim/v2` |
| `NOEMA_CALENDAR_KEY` | 32 bytes or more in base64: the key each person's calendar address is signed with (HMAC-SHA-256, docs/adr/085); the database keeps only the address's hash. A new key makes every address stop (a person makes a new one). Unset: a key for the process, with the warning `calendar_key_unset`, so the addresses stop when the API restarts |
| `NOEMA_CALENDAR_KEY` in production | required for the calendar feeds (phase-4 review S1-12): a production API (`NOEMA_ENVIRONMENT` or `NODE_ENV` production) without it makes no key of its own, makes and shows no feed address (`dependency.unavailable`, reason `calendar_key_unset`), answers every feed 503 and logs `calendar_key_unset_feeds_off` as an error. Set the same key on every replica |
| `NOEMA_PROXY_HOPS` | how many trusted proxies (load balancers that each append the address they saw to `X-Forwarded-For`) stand in front of noema-api: 0 to 10, default 0 (the socket's peer is the client). The client's address limits the calendar feeds per client, before any address is looked up (phase-4 review S1-11); set it to the number of proxies, never more, or a client could choose its own address |
| `NOEMA_CALENDAR_I18N_DIR` | where the reviewed words of the calendar feeds are (default `i18n/inst-calendar` beside `src/`, as in the image) |
| `NOEMA_LTI_KEYS` | the LTI tool's private keys (a secret, on noema-api and noema-worker): `kid:base64,…` of PKCS #8 RSA keys of at least 2048 bits, made by `node tools/lti-key.mjs [kid]` (docs/adr/092). The first signs (the login's state, deep-linking responses, client assertions); every one is published at `/lti/v1/jwks`. Rotation: add the new key second, wait a day, move it first, drop the old one later. Unset: a production API takes no LTI launch (`lti_keys_unset`), a development one makes a key for the process (`lti_keys_ephemeral`), the worker sends no score |
| `NOEMA_SITE_URL` | the app's address on noema-api (default `https://noema-academy.com`): an LTI launch goes on there signed in (`/#/lti?…`) |
| `NOEMA_LTI_I18N_DIR` | where the reviewed words of the LTI launch pages are (default `i18n/inst-lti` beside `src/`, as in the image) |
| `NOEMA_SIGNING_KEYS` | the keys that sign transcripts (a secret, on noema-api): `scope:kid:base64,…` of PKCS #8 Ed25519 keys, scope `*` (every institution) or a tenant's id (its own key, which signs before `*`), made by `node tools/signing-key.mjs [scope] [kid]` (docs/adr/102). Every key verifies. Rotation: put the new key before the old one, keep the old one while what it signed is checked. Unset: a production API issues no transcript (`signing_keys_unset`; cred.issue_transcript answers `dependency.unavailable`, rule `no_signing_key`), a development one makes a key for the process (`signing_keys_ephemeral`). The same keys sign certificates and verifiable credentials, the status lists and the wallets' access tokens (docs/adr/104, docs/adr/105); unset in production, cred.issue_certificate and cred.issue_vc answer the same `dependency.unavailable` |
| `NOEMA_PDF_FONT` | a TrueType font (.ttf) the PDF documents embed, so Greek, Cyrillic and other scripts print (the image sets Liberation Sans from fonts-liberation). Unset or unreadable: the standard Helvetica, Latin only (`pdf_font_unset`, `pdf_font_unreadable`) |
| `NOEMA_CRED_I18N_DIR` | where the reviewed words of transcripts and graduation refusals are (default `i18n/inst-cred` beside `src/`, as in the image) |

Without `SUPABASE_JWKS_URL` or `SUPABASE_JWT_SECRET` nobody can sign in, and only public operations answer.

**A shared nonce key is required in production (phase 6 review 2, C12).** A server with `NOEMA_ENVIRONMENT=production` or
`NODE_ENV=production` refuses to start unless `NOEMA_TOOL_NONCE_SECRET` or `NOEMA_RUNNER_SECRET` is set (at least 32
characters, the same on every replica): with a key of its own process, a nonce of `learn.tool_nonce` issued by one replica
would be refused by another behind the load balancer. A development or staging server without either keeps the key of its
process and logs `noema.api.tool_nonce` (`nonce_secret_unset`) once at start.

**Corrected at the end of phase 6: a production server without the shared nonce key starts.** The image sets
`NODE_ENV=production` on every deployment, staging included, so stopping the whole API for one missing setting would take
staging down. Such a server now starts, logs `noema.api.tool_nonce` at level error (`nonce_secret_unset_checks_off`) and
answers `dependency.unavailable` to `learn.tool_nonce` and to every check on the learner's computer; it never grades
with a key of its own process. This replaces "refuses to start" above.

**`NOEMA_PACKS_URL` unset (corrected after review 2, U5).** Without it, a check of a tool task that names its published pack
(`publisher` and `subject`), or an institution's (`tenantId`), is refused: `input.constraint`, rule `tool.published`, reason
`no-source`, not retryable (docs/TOOL_TASKS.md §18). Only a learner's own local pack is graded with the device's list, marked
`assertionsFrom: "device"`. The server logs a warning at start (`noema.api.tool_tasks`) when it checks tool tasks without it.

**`NOEMA_PROXY_HOPS` behind the ingress (phase-4 review S1-R2-02).** The documented deployment sits behind ingress-nginx,
so the socket's peer is the ingress, never the client: with 0 every client would be one, and the per-client limits (the
calendar feeds, a child's sign-in) would count the whole platform as one client. Set `NOEMA_PROXY_HOPS=1` behind
ingress-nginx alone. ingress-nginx then writes the address it saw as the last entry of `X-Forwarded-For`; keep its default
`use-forwarded-headers: "false"` so it never passes on what a client wrote, and give its Service
`externalTrafficPolicy: Local` (or `use-proxy-protocol: "true"` with a load balancer that sends the PROXY protocol) so the
address it sees is the client's and not a node's. With a trusted load balancer in front of the ingress that appends to
`X-Forwarded-For`, set `use-forwarded-headers: "true"`, `compute-full-forwarded-for: "true"` and `proxy-real-ip-cidr` to
that load balancer's range, and `NOEMA_PROXY_HOPS=2`. When the variable is unset (or not a number from 0 to 10) a
production API logs `noema.api.proxy_hops` at level error at start (`proxy_hops_unset`, `proxy_hops_invalid`), and any API
logs it once (`proxy_hops_unset_behind_proxy`) at the first request that came through a proxy; it then takes the entry the
nearest proxy appended as the client (one hop), never the proxy itself. This replaces "default 0" above. The limits count an
IPv6 client by its /64, since a device picks any address inside its network. The calendar feeds also count addresses that
are no feed: a client past `missesPerClientHour` (60) is refused before any look-up, and once everyone's misses in the hour
(`missesPerHour`, 2000) are spent, only the clients that missed are refused, so a calendar app with good addresses keeps
its feeds.

**Request headers.** The Node server takes 32 KB of request headers in all (`maxHeaderSize`, Node's default is 16 KB): a tool
check carries the learner's key in `Noema-Tool-Credential`, up to 14 503 characters with every field at its largest, beside the
JWT in `Authorization` (docs/adr/057). A proxy or ingress in front of it must allow as much.

**Request bodies.** A body may carry 1 MiB with no token, 250 MiB from a person and 500 MiB from the platform's service;
`pedagogy.import_release` takes up to 512 MiB from the service (docs/adr/029, "Body limits"). The server counts a body as
it arrives and keeps it once; past the caller's limit it answers 413. A proxy or ingress in front of it must let the largest
of these through, or it answers 413 itself: for ingress-nginx `nginx.ingress.kubernetes.io/proxy-body-size: "512m"`, with
`proxy-request-buffering: "off"` (the body is streamed to the API, not spooled to the proxy's disk) and read and send
timeouts long enough for such a body (`proxy-read-timeout`, `proxy-send-timeout`: `"600"`); the Node server itself
waits up to 600 s for a whole request (`requestTimeout`, Node's default is 300 s).

Since the phase-3 review (S1R3-03), the 250 MiB and 500 MiB apply only to the operations that carry bulk data:
`pedagogy.import_release`, `plan.import_framework`, `assign.submit` and `learn.share_events` (`BULK_BODY_OPERATIONS` in
`src/interfaces/body.ts`). Every other operation takes 1 MiB from every caller. Files go straight to the file store with
a signed upload, never through the API. Over MCP a bulk tool gets its large limit only when the request names it in
`Mcp-Name` (2026-07-28). The bodies being read share one budget (`NOEMA_BODY_BUDGET_BYTES`, 1 GiB): past it the server
answers 503 with `Retry-After: 5`. An answer sent before the body arrived whole (413, 503, 401) closes the connection
after a grace of 2 s or 1 MiB, so a refused body is not read to its end. The ingress settings above stay as they are: the
ingress must still let a 512 MiB catalogue release through, and the API now refuses the large bodies it does not want.

Since round 4 of the phase-3 review (R4-01), `assign.submit` (2 MiB) and `learn.share_events` (4 MiB) have limits of
their own, sized from their schemas, for every caller; the 250 MiB and 500 MiB apply to `plan.import_framework` and
`pedagogy.import_release` only. One caller holds at most a quarter of the body budget at once; past it the server answers
503 with `Retry-After: 5`. A body larger than the whole budget is refused with 413. A client that keeps sending a refused
body may see the connection reset before it reads the answer: treat that like a 503 (docs/adr/029).

## HTTP

| | |
| --- | --- |
| Query | `GET /v1/<area>/<verb>?input=<URL-encoded JSON>`; answers with an `ETag`, send `If-None-Match` for 304 |
| Command | `POST /v1/<area>/<verb>`, JSON body; `Idempotency-Key` makes a retry safe; `If-Match` gives the expected revision |
| Job | `POST`, answers 202 with `Location` (read it with `jobs.get`) |
| Sign-in | `Authorization: Bearer <Supabase access token>` |
| Errors | `application/problem+json` with `code`, `failureClass`, `retryable` and `correlationId` |
| Headers | `X-Correlation-Id`, `traceparent`, `RateLimit-Policy`, `RateLimit`, `Retry-After` (429), `Deprecation`, `Sunset` |
| Health | `GET /healthz` (alive), `GET /readyz` (ready for traffic) |

The paths and schemas are those of the generated `dist/openapi.json` (`npm run gen`).

## MCP

`POST /mcp`. Protocol 2026-07-28 (stateless: send `MCP-Protocol-Version: 2026-07-28`, `Mcp-Method` and, for a tool
call, `Mcp-Name`; ask `server/discover` what the server speaks) and the older 2025-11-25, 2025-06-18 and 2025-03-26
(`initialize` first). Tools are named `noema_<area>_<verb>` (`dist/mcp-tools.json`). Put `traceparent` and
`noema/idempotencyKey` in the call's `_meta`.

## Telemetry

Every call is one span (`http <operation>` or `mcp <operation>`) and two metrics, `noema.operation.calls` and
`noema.operation.duration` (ms), with the operation, the transport and the outcome (`ok` or the error code). No personal
data is exported: `src/adapters/otel/pii.ts` drops it, and `noema.pii_dropped` counts what was dropped.

## Tenants and memberships

`org.create_tenant`, `org.get_tenant`, `org.update_tenant`, `iam.list_my_memberships` and `iam.switch_membership`
(docs/adr/014) run as the signed-in person: each unit of work sets `noema.person`, and the row-level security of
`cloud/sql/institutions/002_tenancy.sql` decides what that person sees. Apply that file after `001_platform.sql`, as the
database's owner, with the `noema_app` role already created (the API must connect as `noema_app`, never as the owner, or
the policies do not apply). Then apply `003_authz.sql` (relations, service principals, grants), `004_audit.sql` (the audit log and the oversight
queue), `005_consent.sql` (consents, under-age marks, guardian requests, DPA signatures), `006_retention.sql` (retention periods, erasure requests and their steps, the sweep, the erasure saga's queue), `007_enrolment.sql` (invitations and enrolments) and the generated `090_policies.sql` (the row-level security of every table, from `src/contracts/authz.ts`; apply it again whenever it
changes). `iam.list_roles`, `iam.create_service_principal`, `iam.issue_grant` and `iam.disable_service_principal` decide
through authorize() (docs/adr/015). `audit.search` and `audit.verify_chain` read a tenant's audit log (docs/adr/023); an
agent's or a service's call to an operation that needs approval answers `human.approval_required` until a manager
approves it (docs/adr/024). `iam.request_guardian_consent`, `iam.record_consent`, `iam.withdraw_consent`,
`iam.get_consents`, `audit.sign_dpa` and `audit.get_dpa` keep a learner's consents and the tenant's DPA (docs/adr/023).
`audit.get_retention`, `audit.set_retention`, `audit.request_erasure`, `audit.get_erasure` and `audit.request_export`
keep the retention periods, run an erasure through every context and export a person's data (docs/adr/023).
`enrol.create_invitation`, `enrol.get_invitation`, `enrol.accept_invitation` and `enrol.revoke_invitation` let people
join a tenant with a link or a code (docs/adr/018). A person may open a tutor's practice; a centre, a school or a university is created by the
platform's service. `python3 tests/rls_isolation.py` proves the isolation on a local PostgreSQL.
`008_classroom.sql` (class spaces, their streams and the Roadmaps attached to them) runs after `007_enrolment.sql` and
before `090_policies.sql`. `class.create_space`, `class.list_spaces`, `class.get_space`, `class.post`, `class.get_stream`
and `class.attach_roadmap` run a class: a learner sees only the classes they are enrolled in (docs/adr/018).
`009_share.sql` (share contracts and the events they let through) runs after `008_classroom.sql` and before
`090_policies.sql`. `learn.set_share_contract`, `learn.get_share_contract`, `learn.share_events` and
`learn.get_shared_events` run the share contract of an enrolment: only what the learner accepted reaches the server, and
the teacher and the learner read the same (docs/adr/018). `enrol.portability_preview` and `enrol.export_my_learning`
show and hand over what the server holds of a person's learning.
`010_notify.sql` (notifications, their deliveries and each person's choices) runs after `009_share.sql` and before
`090_policies.sql`. `comm.get_notifications`, `comm.mark_read`, `comm.get_preferences` and `comm.set_preferences` give a
person their notifications and choices (docs/adr/033).
`011_webhooks.sql` (webhook subscriptions and their deliveries, and the worker's queue `integrations_webhooks`) runs
after `010_notify.sql` and before `090_policies.sql`. `hooks.subscribe`, `hooks.unsubscribe`, `hooks.list` and
`hooks.replay` let a tenant's managers send its events to their own systems (docs/adr/034).
`012_push.sql` (each person's Web Push devices) runs after `011_webhooks.sql` and before `090_policies.sql`.
`comm.get_push_key`, `comm.subscribe_push` and `comm.unsubscribe_push` let a person get their notifications as pushes on
their devices; the API gives the VAPID public key from `NOEMA_VAPID_PUBLIC_KEY` (docs/adr/033).
`013_assignments.sql` (assignments, each learner's variant and extension) runs after `012_push.sql` and before
`090_policies.sql`; `010_notify.sql` and `006_retention.sql` run again with it (a new notification kind, the erasure of
assignments). `assign.*` let a class's teachers give work and its learners see what is due (docs/adr/035).
`014_submissions.sql` (submissions, their parts, the files waiting to be removed, and the private Storage bucket
`submissions`) runs after `013_assignments.sql` and before `090_policies.sql`; `006_retention.sql` runs again with it
(the retention and erasure of submissions). `assign.start_submission`, `assign.upload_part`, `assign.submit`,
`assign.get_submission` and `assign.list_submissions` let a learner hand in work, files included, and a class's teachers
read it (docs/adr/036). Parts go straight to Supabase Storage with `NOEMA_STORAGE_URL`, `NOEMA_STORAGE_PUBLIC_URL` and
`NOEMA_STORAGE_SERVICE_KEY`; without them, parts cannot be sent.
`015_feedback.sql` (rubrics, grades and comments) runs after `014_submissions.sql` and before `090_policies.sql`;
`010_notify.sql` and `006_retention.sql` run again with it (the notification kind `assign.graded`, the erasure of what a
person graded). `assign.set_rubric`, `assign.get_rubric`, `assign.grade_with_rubric`, `assign.comment_inline` and
`assign.get_feedback` let a class's teachers grade with a rubric and comment, and a learner read their feedback
(docs/adr/037).
`014_submissions.sql`, `015_feedback.sql` and `006_retention.sql` run again for asking for work again (versions of a
submission, of its parts, grades and comments; the erasure of who asked), and `010_notify.sql` for the notification
kind `assign.resubmit`. `assign.request_resubmission` lets a class's teachers ask for handed-in work again (docs/adr/038).
`016_groups.sql` (group work) runs after `015_feedback.sql` and before `090_policies.sql`, with `014_submissions.sql` and
`006_retention.sql` again; `assign.form_groups` lets a class's teachers form an assignment's groups (docs/adr/039).
`017_peer.sql` (peer review) runs after `016_groups.sql` and before `090_policies.sql`, with `010_notify.sql` (kind
`assign.peer_review`) and `006_retention.sql` again; `assign.assign_peer_reviews`, `assign.submit_peer_review` and
`assign.get_peer_feedback` run peer review (docs/adr/040).
`018_ai_draft.sql` (Claude's drafts) runs after `017_peer.sql` and before `090_policies.sql`, with `006_retention.sql`
again; `assign.draft_from_lesson` lets Claude draft an assignment that only a person publishes (docs/adr/041).
`019_tutoring.sql` (private tutoring: clients, notes, availability, bookings; installs `btree_gist`) runs after
`018_ai_draft.sql` and before `090_policies.sql`, with `006_retention.sql` again; the `tutor.*` operations need the
scopes `tutor:read` and `tutor:write` (docs/adr/042).
`020_payments.sql` (a tutor's ledger and lesson packages, append-only) runs after `019_tutoring.sql` and before
`090_policies.sql`, with `006_retention.sql` again; payments go through the `manual` provider until a vendor (docs/adr/043).
`021_reports.sql` (a tutor's progress reports; the worker's lesson reminders) runs after `020_payments.sql` and before
`090_policies.sql`, with `006_retention.sql`, `010_notify.sql` (the kinds `tutor.report` and `tutor.reminder`) and
`019_tutoring.sql` again; the worker reminds of lessons a day ahead (docs/adr/044).
`022_gradebook.sql` (a class's gradebook, scales of the tenant's own, grade entries) runs after `021_reports.sql` and
before `090_policies.sql`, with `006_retention.sql` again; the `grade.*` operations need the scopes `grade:read` and
`grade:write`, `report.get_outcome_progress` the scope `report:read` (docs/adr/045).
`023_pending.sql` (the pending-work board's read model: `inst.pending_work` as the caller, `inst.pending_ward_work` for a
guardian; no table) runs after `022_gradebook.sql` and before `090_policies.sql`; `report.get_pending_work` needs the scope
`report:read` (docs/adr/046).
`024_class_insight.sql` (the reteaching lessons of the class picture) runs after `023` and before `090_policies.sql`,
with `006_retention.sql` again; `report.get_class_insight` and `report.get_class_misconception_map` need the scope
`report:read`, `plan.add_reteach` the scope `plan:write` (docs/adr/047).
`025_quality.sql` (the statistics of exercises from shared answers, written only by the worker) runs after the files
before it and before `090_policies.sql`, with `006_retention.sql` again; `library.get_distractor_stats` needs the scope
`library:read`; the worker works the statistics out every five minutes (docs/adr/048).
`026_org.sql` (a single-level organisation's settings) runs before `090_policies.sql`; `org.get_settings`,
`org.update_settings` and `org.get_setup` keep a tutor's or small centre's practice settings and show how far its setup
is (docs/adr/049).
`report.get_dashboard` (the dashboards per role, worked out from the gradebook and the board when asked) needs no SQL of
its own and the scope `report:read` (docs/adr/051).
`027_pedagogy.sql` (the pedagogy catalogue's releases, never changed, and proposed corrections; platform tables without a
tenant) runs after `001_platform.sql`, in any order with the others; `pedagogy.get_axis`, `pedagogy.get_term` and
`pedagogy.search_terms` need the scope `pedagogy:read`, `pedagogy.propose_correction` the scope `pedagogy:write`, and
`pedagogy.import_release` the scope `pedagogy:import`, which only a service-role token holds: the platform operator posts
a release written by `tools/pedagogy_import` (`POST /v1/pedagogy/import-release` with `{"release": <the file>}`;
the same release again changes nothing) (docs/adr/055, docs/PEDAGOGY.md).
`pedagogy.list_axes` (the catalogue's home) needs the scope `pedagogy:read` too.
`028_iam.sql` (the phase-2 review's server fixes: members' display names and the people directory, the guards of
memberships, the worker's leases, the audit log's actor kind and anchors, outsiders' refusals, the erasure gaps, the
worker-only functions behind `noema_worker`) runs after `027_pedagogy.sql` and before `090_policies.sql`; the `iam.*`
member and relation operations need it. `029_features.sql` (the indexes the features' reads need) runs after
`028_iam.sql` and before `090_policies.sql`. `030_review_fixes.sql` (a shared daily total is replaced only by a newer
one) runs after `029_features.sql` and before `090_policies.sql`. The whole order is `001_platform.sql`, then `002` to
`030` by their numbers, then `090_policies.sql`; `tests/rls_isolation.py` applies them in that order. `032_features_r2.sql` (the
feature servers' fixes of the review's second round: the board's window on rows, the free text an erasure keeps, the
statement-level answer marks, the recount that judges voided exercises afresh, and the one-time backfills recorded in
`inst.schema_backfills`) runs after `031_platform_r2.sql` and before `090_policies.sql`, and so after every file up to
`031`.
`033_lesson_plans.sql` (lesson plans, learning outcomes, outcome frameworks and their maps) runs after
`032_features_r2.sql` and before `090_policies.sql`, with `006_retention.sql` again; the `plan.*` lesson-plan operations
need the scopes `plan:read` and `plan:write`, `plan.import_framework` a manager, and `pedagogy.suggest_from_class_data`
the scope `pedagogy:read` (docs/adr/060). Publishing a plan Claude drafted (`plan.draft_with_ai`) settles the review item
of its drafting call (the trigger `inst.lesson_plan_ai_settle` of the same file, docs/adr/061).
`034_teacher_dev.sql` (teacher development, docs/adr/062 and 063: a teacher's rehearsals and simulation runs, each the
teacher's own, and the tenant's switch `tdev.enabled`) runs after `032_features_r2.sql` and before `090_policies.sql`,
with `006_retention.sql` and `028_iam.sql` again (erasure and export of the runs); the `tdev.*` operations need the
scopes `tdev:read` and `tdev:write`, which every person's token carries.
`035_pedagogy_runtime.sql` (a tenant's pedagogy bindings and published policies, and teachers' predictions for a
class) runs after `032_features_r2.sql` and before `090_policies.sql`; `pedagogy.list_bindings`, `pedagogy.get_coverage`,
`pedagogy.preview_plan` and `pedagogy.explain_decision` need the scope `pedagogy:read`, `pedagogy.save_binding` and
`pedagogy.publish_policy` the scope `pedagogy:write` (and the tenant's owner or an admin), `plan.record_class_prediction`
the scope `plan:write` and `plan.list_class_predictions` the scope `plan:read` (docs/adr/064).
The operator switches a feature of the institutions' area off for every tenant at once (docs/adr/016) with a row of
`inst.platform_settings` (`039_feature_switches.sql`), written as the database's owner — the app's role only reads it:
`insert into inst.platform_settings (key, value, set_by, set_at) values ('plan.enabled', 'false', 'operator:<name>',
<epoch ms>) on conflict (key) do update set value = excluded.value, set_by = excluded.set_by, set_at = excluded.set_at;`
(the keys `tdev.enabled`, `plan.enabled`, `pedagogy.enabled`). Off wins over every tenant's switch; deleting the row, or
setting it to `true`, gives the tenants' own switches back.
`048_messaging.sql` (a school's announcements and conversations, docs/adr/082: announcements with who they reached,
one conversation per pair and its messages, the school's rules for conversations and each guardian's, the feature
`comm`, the notification kinds `comm.announcement` and `comm.message`) runs after `042_school.sql` and before
`090_policies.sql`, with `006_retention.sql` and `028_iam.sql` again (erasure and export); the `comm.*` operations of
announcements and conversations are the person's own, and the worker sends the scheduled announcements that are due every
minute, each as its author (`noema.worker.announcements`).
`050_workload.sql` (the homework load across a learner's classes and the short oral check, docs/adr/086: an
assignment's estimated minutes and kind, the load limits per unit that a unit only lowers, the record of work published
over a limit, the oral checks, `inst.learner_load`, the features `workload` and `oral_checks`) runs after
`042_school.sql` and `014_submissions.sql` and before `090_policies.sql`, with `006_retention.sql`, `028_iam.sql` and
`031_platform_r2.sql` again (erasure, export and the retention category `oral_checks` of the worker's sweep).
`051_exams.sql` (a school's exams, docs/adr/087: the item bank and its versions, exams of a term with their plan,
variants, each learner's sitting with the accommodations applied sealed, the marks of oral and practical sheets; the feature
`exams`) runs after `048_messaging.sql` and before `090_policies.sql`, with `006_retention.sql` and `028_iam.sql` again
(erasure and export); the `assess.*` operations are the person's own (an agent's change is refused), and the
accommodations an exam applies are sealed with the same key ring as the student record (`NOEMA_RECORD_KEYS`).
`053_marking.sql` (marking a school's exams, docs/adr/089: the marking setup, each learner's script under an anonymous
code, the answers, insert-only marks with their history, appeals, item analyses and flags on item versions) runs after
`051_exams.sql` and before `090_policies.sql`, with `006_retention.sql` and `028_iam.sql` again (erasure and export); the
marking operations are the person's own (an agent's change is refused) and results reach learners only by a person's
release.
`052_office_hours.sql` (office hours, their bookings and the staff's public profiles, docs/adr/088: each staff member's
weekly windows and days off, the bookings of their slots, each profile's settings and the parts others may read, the
feature `office`, the notification kinds `office.booked`, `office.cancelled` and `office.reminder`) runs after
`048_messaging.sql` and before `090_policies.sql`, with `006_retention.sql` and `028_iam.sql` again (erasure and export);
`tutor.get_public_profile` with a profile's link is anonymous, and the worker reminds a day before each booked slot every
five minutes (`noema.worker.office_reminders`).
`054_exam_diagnosis.sql` (the diagnosis after an exam's score is final, docs/adr/090: an exam's diagnosis map and each
learner's diagnosis, a draft for its staff until a person approves it; the feature `exam_diagnosis`) runs after
`051_exams.sql` and before `090_policies.sql`, with `006_retention.sql` and `028_iam.sql` again (erasure and export); the
`assess.*` operations of the diagnosis are the person's own (an agent's change is refused) and read an exam's final results
through the narrow port `FinalResultsSource` (S1-MARK's release plugs in there).
`056_lti.sql` (LTI 1.3 Advantage, docs/adr/092: a tenant's learning platforms and their deployments, the links of the
platforms' users to people and of their courses to classes, line items, the launches waiting to be taken, and the outbox
of scores; the feature `lti`; `inst.lti_platform_find` for a login, and `inst.lti_score_claim` / `inst.lti_score_finish`
for the worker alone) runs after `055_grades_reports.sql` and before `090_policies.sql`, with `006_retention.sql` and
`028_iam.sql` again (erasure and export).
`058_school_reports.sql` (the school's reports, the staff's workload, the anonymous course evaluation and the exports,
docs/adr/095: kept report snapshots, questionnaires, evaluations, the ledger of who answered apart from the answers and the
free text, which are read only through security-definer functions once an evaluation is closed with at least five answers,
and the receipts of exports; the features `school_reports`, `course_evaluation` and `report_exports`) runs after
`057_programmes.sql` and before `090_policies.sql`, with `006_retention.sql` and `028_iam.sql` again (erasure and
export); answering an evaluation and reviewing its free text are a person's own (an agent's call is refused).
`059_programme_learning.sql` (the school's learning aggregates, docs/adr/096: coverage of learning outcomes and results per
unit, at least five learners in every cell shown; the feature `programme_learning` and the unit action `learning.overview`)
runs after `058_school_reports.sql` and before `090_policies.sql`, with `006_retention.sql` again (a learner's erasure asks
for the next run); only the worker writes it, through functions that refuse a person, every quarter of an hour for the
schools that are due (a day after the last run, or an hour after a refresh was asked for: `noema.worker.programme`).
`060_lrs_wellbeing.sql` (a school's learning record store and its wellbeing alerts, docs/adr/097: the LRS configuration with
its sealed credentials and pseudonym key, which the API's role writes and never reads, the send queue and record of
statements, the worker's queue `integrations_lrs`, the wellbeing thresholds, alerts and their history, the unit roles
`counsellor` and `wellbeing_reviewer`, the features `lrs` and `wellbeing_alerts`, the notification kinds
`wellbeing.escalated` and `wellbeing.contact`) runs after `059_programme_learning.sql` and before `090_policies.sql`, with
`006_retention.sql`, `031_platform_r2.sql` (the retention categories `wellbeing_alerts` and `lrs_statements`) and
`028_iam.sql` again; `integ.configure_lrs` needs `NOEMA_SECRETS_KEY` on noema-api (without it: `no_secrets`).

### Applying migrations (staging and production)

The migrate Job applies `cloud/sql/institutions/` with `psql -v ON_ERROR_STOP=1 -f <file>` as the database's owner,
before the image that needs them rolls out. It runs every file on every run, in order: `001_platform.sql`, then the
others by their names, then `090_policies.sql` (docs/adr/014 §Migrations). Every file is
idempotent, so a database on any earlier release reaches today's schema by one run of the whole list.
There is no file of grants: each file grants `noema_app` the rights to what it makes, where that role exists.
`tests/rls_isolation.py` builds a database from the newest release tag's files, runs every one of today's files the same
way and compares the schema with a fresh build.

## noema-worker

`npm run worker` (needs `NOEMA_DATABASE_URL`; the same telemetry settings as the API). Every second it moves new events
from `inst.outbox` to the pgmq queue of each subscriber, runs each subscriber's consumer and the queued jobs
(docs/adr/030). A dead letter stays in the queue's pgmq archive (`pgmq.a_<subscriber>`). Before the first run, apply
`cloud/sql/institutions/001_platform.sql` (pgmq must be an allowed extension). Each subscriber's queue is made by the
migration that adds it (`pgmq.create` needs more rights than the API's role has; the worker uses a queue that exists):
`compliance_erasure` (the erasure saga) by `006_retention.sql`. The worker also runs the export job
(`audit.request_export`) and, every hour with the outbox purge, the retention sweep.
After each tick it sends the notifications that are due (docs/adr/033): e-mail through Brevo with `NOEMA_BREVO_API_KEY`
and `NOEMA_MAIL_FROM` (e.g. `Noema Academy <no-reply@example.org>`), linking to `NOEMA_SITE_URL`, in the texts of
`i18n/email` (another folder with `NOEMA_EMAIL_I18N_DIR`). Without the key, e-mails are skipped; notifications still
reach the app.
Pushes go to the person's devices with `NOEMA_VAPID_PUBLIC_KEY`, `NOEMA_VAPID_PRIVATE_KEY` and `NOEMA_VAPID_SUBJECT` (a
`mailto:` or `https:` contact the push services can reach) and `NOEMA_SITE_URL`; without them pushes are skipped.
`noema vapid-keys` (or `node --experimental-strip-types src/composition/vapid-keys-node.ts`) prints a new key pair as
two env lines: keep the private one in the worker's encrypted secret.
Every minute it removes from Storage the files of parts that are gone (an erasure, the retention sweep), with the same
`NOEMA_STORAGE_URL` and `NOEMA_STORAGE_SERVICE_KEY` (docs/adr/036).
It also sends the webhooks that are due (docs/adr/034), signed by Standard Webhooks; it needs no setting, and calls no
endpoint whose name resolves to a private or cluster address.
Every hour it anchors each tenant's audit chain with `NOEMA_AUDIT_ANCHOR_KEY` (the same secret as the API's; without it
no anchor is made). Once the cluster has the login role `noema_worker`, the worker connects as it: `028_iam.sql` gives
that role the worker-only functions and takes them from `noema_app`. `028_iam.sql` is applied after 027 and before
`090_policies.sql`.
Every quarter of an hour it syncs the roster sources that are due (docs/adr/079), with `NOEMA_AUTH_URL`,
`NOEMA_AUTH_SERVICE_KEY` and `NOEMA_SECRETS_KEY`, and needs `NOEMA_RECORD_KEYS` (the same key ring as the API's): an
enrolment a source ends keeps its line of history, its reason sealed with it, and without it a sync that would end one is
refused (`no_key`).
It also sends the statements due to each school's learning record store (docs/adr/097), in its own loop, opening the
schools' credentials and pseudonym keys with `NOEMA_SECRETS_KEY` (the same key as the API's; without it nothing is sent
and what waits stays waiting); it calls no LRS whose name resolves to a private or cluster address.

## Image and deploy

One image serves both (`Dockerfile`): `noema api` (default) or `noema worker`. `.github/workflows/image.yml` builds it on
GitHub Actions, checks `/healthz`, and pushes (up to five tries, since ghcr.io now and then answers "unknown blob") `ghcr.io/anrpg/noema-api:main-<UTC timestamp>` on every push to main and
`release-<UTC timestamp>` on a `v*` tag. Flux image automation in the gitops repo (proj-palee/gitops, folder
`noema-academy/`) picks the newest tag: `main-…` to staging (`api-staging.noema-academy.com`), `release-…` to production
(`api.noema-academy.com`). To release: `git tag v<version> && git push origin v<version>`.

`/healthz` names the build that runs (`main-<UTC timestamp>+<commit>`, the image's `NOEMA_API_VERSION`).
`.github/workflows/staging-smoke.yml` waits after every main image until staging runs it, then checks the API (`/healthz`,
`/readyz`, a 401 Problem Details, CORS for the app), file storage and the app from outside; it also runs every 30 minutes.
Its hosts come from the repository variables `STAGING_API` and `STAGING_WEB`. An image is built only after the `verify`
job (type check, unit tests, row-level security) passes.
Rollback in one step: `sh tools/noema-rollback.sh api main-<timestamp>` in the gitops repo pins staging's image policy to
that build (`--latest` follows main again); merge it and Flux moves the api and worker within about two minutes. The SQL is
additive, so an older build runs on the newer schema.

## The app and the connector (noema-web)

`docker/web.Dockerfile` builds the app the way Netlify did (`python3 tools/build.py site`, then the pinned Pyodide) and
serves it with `src/composition/web-node.ts` on port 8080: the files of dist/site with the rules of its `_headers`, `/policy`
and `/terms`, and the functions of dist/functions at their paths (the Claude connector at `/mcp` and
`/.well-known/oauth-protected-resource…`, the picture fetcher at `/api/img`…). `NOEMA_SITE_URL` (e.g.
`https://staging.noema-academy.com`) is the address it is served at: it replaces `siteUrl` in /config.js and in the
connector's OAuth metadata. The connector's secrets come from the environment as on Netlify (`NOEMA_GEMINI_API_KEY`,
`NOEMA_EMBED_MODEL`, `NOEMA_TUTOR_PAYWALL`). `.github/workflows/image.yml` builds `ghcr.io/anrpg/noema-web` with the same
`main-…` / `release-…` tags as noema-api. Locally: `python3 tools/build.py site && node --experimental-strip-types src/composition/web-node.ts`.
The app itself calls noema-api for the institutions area (docs/adr/054): the typed client generated from the registry
(`src/contracts/generated/ops-sdk.ts`) over `src/adapters/http-ops/transport.ts`, at the `apiUrl` noema-web writes into
/config.js from `NOEMA_API_URL`, signed with the learner's Supabase session; `NOEMA_INSTITUTIONS=on` shows the area. The
app's origin must be in the API's `NOEMA_API_ORIGINS`.

Give noema-web the API's `NOEMA_RUNNER_DESKTOPS` too (off, published or all; docs/adr/072, the second review of phase 4,
S11): noema-web writes it into /config.js as `tools.desktops`, and with `off` the app hides Settings › Advanced (Test my
connection could only fail there). Set both from one value.

### Sign in with Google

Supabase Auth's Google provider (docs/adr/031): the sign-in form shows "Continue with Google" when the server's public
settings (`/auth/v1/settings`) list it. The app sends the learner to `<supabaseUrl>/auth/v1/authorize?provider=google` with a
PKCE challenge and comes back to the address it was opened from with `?code=…`, which `src/features/cloud` exchanges for a
session. Google's OAuth client has one redirect URI, `https://auth.noema-academy.com/auth/v1/callback`; every address the app is
served at must be in Supabase Auth's allowed redirect list (`GOTRUE_URI_ALLOW_LIST`).

### A school's sign-in, SCIM and children's cards

A school's single sign-on, SCIM provisioning, children's cards and rosters (docs/adr/079) need Supabase Auth's admin API
(`NOEMA_AUTH_URL`, `NOEMA_AUTH_SERVICE_KEY`) and `NOEMA_SECRETS_KEY` on noema-api and noema-worker. The providers are the
operator's to switch on in Supabase Auth, once for every school:

- **Google:** as above (`GOTRUE_EXTERNAL_GOOGLE_ENABLED`); a school names its Workspace domains.
- **Microsoft (Entra ID):** the `azure` provider (`GOTRUE_EXTERNAL_AZURE_ENABLED`, `…_CLIENT_ID`, `…_SECRET`, and
  `GOTRUE_EXTERNAL_AZURE_URL` `https://login.microsoftonline.com/common` so that any school's directory may sign in);
  the redirect URI is the same callback as Google's.
- **SAML 2.0:** `GOTRUE_SAML_ENABLED=true` and `GOTRUE_SAML_PRIVATE_KEY` (an RSA key in base64 DER); `iam.test_sso`
  registers each school's identity provider through the admin API once its checks pass and a domain is proved. The
  school's identity provider takes Supabase Auth's SAML metadata from `<supabase>/auth/v1/sso/saml/metadata`.
- **OpenID Connect:** a custom provider of Supabase Auth named `oidc`; until it is there, `iam.test_sso` fails its check
  `provider_on`, and a school is better served by its provider's SAML.

A domain is a school's once the DNS TXT record the connection shows is found (`_noema-verify.<domain>`); its IT sets it,
or the Noema Academy team does with them. The SCIM base URL is `<NOEMA_API_PUBLIC_URL>/scim/v2`, with the token
`iam.configure_sso` showed once. The children's sign-in page of a class is `/#/kids?c=<code>` in the app. noema-worker
syncs the roster sources that are due every quarter of an hour (`noema.worker.rosters`), and skips them with a warning
(`roster_settings_incomplete`) while any of the three settings is missing.

A person's calendar feed (docs/adr/085) is served at `<NOEMA_API_PUBLIC_URL>/calendar/v1/<token>.ics` (GET or HEAD,
no sign-in: the token is the secret); `integ.get_feed_url` gives the person their address.

### LTI 1.3 (learning platforms)

A learning platform (Moodle, Canvas, Blackboard, Brightspace…) launches Noema Academy as an LTI 1.3 tool (docs/adr/092).
noema-api serves, beside HTTP and MCP: `<NOEMA_API_PUBLIC_URL>/lti/v1/login` (the OIDC login initiation URL, GET or
POST), `/lti/v1/launch` (the redirect URI, the target link URI and the deep-linking URL), `/lti/v1/jwks` (the tool's
public keys) and `/lti/v1/deep-link-return` (the page that posts a teacher's deep-linking response on to the platform).
`integ.register_lti_platform` answers with these addresses for the platform's administrator. The tool's keys are
`NOEMA_LTI_KEYS` on noema-api and noema-worker; accounts for the platforms' users go through Supabase Auth's admin API
(`NOEMA_AUTH_URL`, `NOEMA_AUTH_SERVICE_KEY`, as for rosters). noema-worker sends the queued scores every minute
(`noema.worker.lti_scores`) and tries again when a platform does not answer. The platforms' JWKS, token, AGS and NRPS
endpoints are reached through the pinned fetch (public addresses only).

### Certificates and verifiable credentials

Certificates and credentials (docs/adr/104, docs/adr/105) are checkable by anyone, so noema-api serves, without sign-in and
whatever the tenant's switch `credentials`: `<NOEMA_API_PUBLIC_URL>/cred/v1/issuers/<tenant>` (the issuer's profile and
the document of its public keys, Multikey and JsonWebKey), `/cred/v1/issuers/<tenant>/jwks`, `/cred/v1/status/<tenant>/<list>`
(the Bitstring Status List credential, made at most once a minute, `Cache-Control: public, max-age=60`, so a revocation is
seen within five minutes) and, for wallets (OID4VCI 1.0, pre-authorized code),
`/cred/v1/issuers/<tenant>/offers/<code>`, `/token`, `/nonce` and `/credential`, with the metadata at
`/.well-known/openid-credential-issuer/cred/v1/issuers/<tenant>` and
`/.well-known/oauth-authorization-server/cred/v1/issuers/<tenant>`. These addresses are part of every credential issued:
`NOEMA_API_PUBLIC_URL` must not change once credentials are issued. The certificate's QR code opens the app's check page
`<NOEMA_SITE_URL>/#/check/<code>`, which asks cred.public_verify. Signing needs `NOEMA_SIGNING_KEYS`; no other secret.
The automatic micro-credentials are swept by noema-worker (docs/adr/104), which therefore needs the same
`NOEMA_SIGNING_KEYS`, `NOEMA_PDF_FONT`, `NOEMA_API_PUBLIC_URL` and `NOEMA_SITE_URL` as noema-api; without the keys it
sweeps nothing (`signing_keys_unset` in its log).
