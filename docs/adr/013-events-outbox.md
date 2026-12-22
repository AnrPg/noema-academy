# ADR 013 · Events: CloudEvents, outbox, inbox, at least one event per command, a queue only with a subscriber

* **Status:** accepted (2026-12-22, the owner approved the institutions architecture and its decisions Α1–Α4).
* **See:** the institutions architecture (https://claude.ai/artifact/LTrkdPGzLPcef1n17vtYhg), docs/plan/INSTITUTIONS_PLAN.md §12.1, C §2, src/contracts/events/, src/features/sync/application/outbox.ts

## Context

Every change of state should be visible to whoever needs it (a projection, another context, a webhook), without losing an
event between the database and the receiver and without counting one twice. The device already keeps a learning log
(noema.events/v1) and an outbox written in the same transaction (docs/SYNC.md).

## Decision

- The server's events wear a **CloudEvents 1.0** envelope: `id`, `source` (the context), `type`
  (`noema.<context>.<Name>.v1`), `subject` (the aggregate), `time`, `tenantid`, `correlationid`, `traceparent`, and a body
  with its own JSON Schema. The catalogue of all events of the architecture lives in `src/contracts/events/catalog.json`;
  events not built yet are stubs (an open object) until their task gives them a schema.
- **Every command and every job emits at least one event** (checked by the operation registry, ADR 011).
- **Transactional outbox.** An event is written in the same transaction as the change. On the device the learning log and
  its sync outbox already are that outbox (an event is kept and queued together, or neither). The device's events are
  mapped to the CloudEvents envelope at the boundary (`toCloudEvent`), so the device's format stays noema.events/v1.
- **Inbox per consumer.** A consumer records the ids it handled; a second delivery is ignored.
- **A queue only with a subscriber** (phase 2, pgmq, decision Α2): the dispatcher enqueues an event only if a context,
  projection or webhook subscribes to it; the others stay in the outbox until retention removes them.
- **Coalescing.** Frequent changes of the same aggregate (settings saved one after another) become one event per window;
  on the device the log's `latest` retention already keeps only the last setting per key.

## Consequences

- Phase 1 adds no server table; the envelope, the catalogue and the mapping are ready for the server of phase 2.
- What the learner does stays in the device's log as noema.events/v1. What the engines derive from it (hypotheses,
  mastery, rechecks) is never logged as an event (ADR 025).
