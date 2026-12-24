# ADR 030 · noema-worker: the outbox dispatcher, consumers with an inbox, and jobs with leases and checkpoints

* **Status:** accepted (2026-12-22); phase 2, PR 2 of docs/plan/INSTITUTIONS_PLAN.md (F1-DSP, P0-WRK). Implements ADR 013 on the server with pgmq (decision Α2) in schema `inst` of the self-hosted Supabase database (phase 2 decision Δ2).
* **See:** ADR 013 (events), 017 (API in the cluster), 029 (noema-api), cloud/sql/institutions/001_platform.sql, docs/API_SERVER.md

## Context

Commands on the server write events; projections, other contexts and webhooks need them once each, and long tasks (imports,
rebuilds, exports) must survive a pod that is moved or killed half way.

## Decision

- **Outbox** `inst.outbox`: written in the same transaction as the change. The **dispatcher** reads pending rows in order
  and sends each event to the pgmq queue of every subscriber; an event with no subscriber is only marked dispatched and
  stays until retention (30 days by default) purges it. A **subscription registry** names each subscriber (its queue),
  its kind (context, projection, webhook) and the events it takes (by name, or `<context>.*`).
- **Consumers** read their queue with a visibility timeout and claim each event id in `inst.inbox` with a lease (the
  visibility timeout) before handling it; the claim is marked handled only after the handler succeeded, and only a
  handled event is a duplicate, so a second delivery is removed without running and the claim of a worker that died is
  taken over once its lease ends (no event is lost). Acknowledging (handled, then the queue delete) sits outside the
  handler's error path: a failed delete only means one more delivery, dropped as a duplicate. A failing handler releases its claim; the message shows again after
  2^reads seconds (at most 15 minutes); after 8 reads it is **archived** (pgmq's archive is the dead-letter list).
- **Jobs** `inst.jobs`: an operation of kind job creates a row and answers 202. A worker **claims** the oldest runnable
  job with a lease (`for update skip locked`); the handler saves **checkpoints** (progress and the state to resume from),
  each renewing the lease. A job whose lease expires is claimed again and **resumes from its checkpoint**. A cancel takes
  a queued job at once and a running one at its next checkpoint, and writes `JobCancelled` to the outbox in the same
  transaction (the `PlatformUnitOfWork` port, one Postgres transaction). A retryable
  failure is run again up to 3 times; any other failure ends the job.
- **noema-worker** runs the event loop (dispatcher, then each consumer, one pass a second) and a few **job lanes**
  (`NOEMA_WORKER_JOBS`, default 2) side by side, so a long job never holds up events; it runs these loops over Postgres (`NOEMA_DATABASE_URL`, the `postgres` driver behind the
  `SqlClient` port), traces each consumed event as a consumer span continuing the event's `traceparent`, and stops
  cleanly on SIGTERM (no new pass and no new job, the ones under way finish, telemetry is flushed, the connection
  closes; a job cut off by the pod's grace period resumes elsewhere from its checkpoint).
- **One image** for both (Dockerfile, `noema api` by default, `noema worker`), built by GitHub Actions
  (`.github/workflows/image.yml`) into `ghcr.io/anrpg/noema-api`: `main-<UTC timestamp>` on every push to main (Flux
  deploys it to staging), `release-<UTC timestamp>` on a `v*` tag (production). The cluster pulls it with a read-only
  token kept SOPS-encrypted in the gitops repo (proj-palee/gitops, `noema-academy/`). pg_cron
  purges the inbox after 30 days.
- **AsyncAPI 3.0** of the events is generated from the catalogue (`npm run gen` → dist/asyncapi.json).

## Consequences

- Gates: `src/composition/noema-worker.test.ts` — dispatch (no message without a subscriber, one per subscriber, once in
  effect, retry with backoff, dead letter) and jobs_resume (a job cut off half way resumes from its checkpoint).
- The Postgres adapters run against the cluster's database; pgmq must be allowed in `supautils.privileged_extensions`
  before cloud/sql/institutions/001_platform.sql is applied.

## Phase-2 review, round 1 (2026-12-24)

- The worker checks the database at start and exits with an error when it does not answer (review S1-22). A job that
  kills its worker is given up after its `maxAttempts` (review S1-17); a `NOEMA_WORKER_JOBS` that is not a whole number
  keeps two lanes (review S1-18).
- Periodic tasks run at start and then once per period across all replicas, decided by a lease in
  `inst.worker_leases`; the dispatch runs on one replica at a time (review S1-19).
- The functions only the worker calls belong to the role `noema_worker` once the cluster makes it (a member of
  `noema_app`); the API's role then cannot call them (review S2-25, `028_iam.sql`).
