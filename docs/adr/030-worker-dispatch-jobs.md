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
- **Consumers** read their queue with a visibility timeout and record each event id in `inst.inbox` before handling it,
  so a second delivery is removed without running. A failing handler releases its claim; the message shows again after
  2^reads seconds (at most 15 minutes); after 8 reads it is **archived** (pgmq's archive is the dead-letter list).
- **Jobs** `inst.jobs`: an operation of kind job creates a row and answers 202. A worker **claims** the oldest runnable
  job with a lease (`for update skip locked`); the handler saves **checkpoints** (progress and the state to resume from),
  each renewing the lease. A job whose lease expires is claimed again and **resumes from its checkpoint**. A cancel takes
  a queued job at once and a running one at its next checkpoint, and writes `JobCancelled` to the outbox. A retryable
  failure is run again up to 3 times; any other failure ends the job.
- **noema-worker** runs these loops every second over Postgres (`NOEMA_DATABASE_URL`, the `postgres` driver behind the
  `SqlClient` port), traces each consumed event as a consumer span continuing the event's `traceparent`, and stops
  cleanly on SIGTERM (no new pass, the current one finishes, telemetry is flushed, the connection closes). pg_cron
  purges the inbox after 30 days.
- **AsyncAPI 3.0** of the events is generated from the catalogue (`npm run gen` → dist/asyncapi.json).

## Consequences

- Gates: `src/composition/noema-worker.test.ts` — dispatch (no message without a subscriber, one per subscriber, once in
  effect, retry with backoff, dead letter) and jobs_resume (a job cut off half way resumes from its checkpoint).
- The Postgres adapters run against the cluster's database; pgmq must be allowed in `supautils.privileged_extensions`
  before cloud/sql/institutions/001_platform.sql is applied.
