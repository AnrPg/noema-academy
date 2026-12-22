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
| `NOEMA_DATABASE_URL` | `postgres://…` the database with schema `inst` (cloud/sql/institutions); unset: jobs and the outbox live in memory |

Without `SUPABASE_JWKS_URL` or `SUPABASE_JWT_SECRET` nobody can sign in, and only public operations answer.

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

## noema-worker

`npm run worker` (needs `NOEMA_DATABASE_URL`; the same telemetry settings as the API). Every second it moves new events
from `inst.outbox` to the pgmq queue of each subscriber, runs each subscriber's consumer and the queued jobs
(docs/adr/030). A dead letter stays in the queue's pgmq archive (`pgmq.a_<subscriber>`). Before the first run, apply
`cloud/sql/institutions/001_platform.sql` (pgmq must be an allowed extension).

## Image and deploy

One image serves both (`Dockerfile`): `noema api` (default) or `noema worker`. `.github/workflows/image.yml` builds it on
GitHub Actions, checks `/healthz`, and pushes `ghcr.io/anrpg/noema-api:main-<UTC timestamp>` on every push to main and
`release-<UTC timestamp>` on a `v*` tag. Flux image automation in the gitops repo (proj-palee/gitops, folder
`noema-lite/`) picks the newest tag: `main-…` to staging (`api.noema-staging.anr.4kq.net`), `release-…` to production
(`api.noema.anr.4kq.net`). To release: `git tag v<version> && git push origin v<version>`.
