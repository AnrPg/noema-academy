# ADR 034 · Webhooks by Standard Webhooks: a tenant's events to its own systems, signed, retried, replayable

* **Status:** accepted (2026-12-23); phase 2 of docs/plan/INSTITUTIONS_PLAN.md, plan P0-HOOK (PR 12, second part).
* **See:** ADR 013 (events and the outbox), 021 (interoperability), 023 (retention and erasure), 024 (the share
  contract), 030 (the worker), https://www.standardwebhooks.com

## Context

An institution wants its own systems (a student information system, a timetable, a chat) to hear of what happens in its
tenant without asking every minute: a new member, a class, an enrolment that ended. Its endpoint may be down; it must be
able to tell our messages from forgeries, and to ask for what it missed.

## Decision

- **Standard Webhooks.** Each request is a POST with `webhook-id` (the event's id), `webhook-timestamp` (seconds) and
  `webhook-signature` (`v1,` and the base64 HMAC-SHA256 of `id.timestamp.body` keyed with the secret); the body is
  `{ type, timestamp, data }` with the CloudEvent as data. The secret (`whsec_` and 24 random bytes) is made by the
  server and shown once, at `hooks.subscribe`; the database lets the API write it and never read it back (column
  grants), so only the worker uses it.
- **Who and what.** The tenant's managers (owner, admin: action `webhook.manage`) subscribe an https endpoint to kinds of
  the tenant's own events, at most 20 subscriptions per tenant. Only events that carry ids only, and none about a
  learner's learning (contexts C13 to C15) or a person's own notifications, can be named: what a tenant sees of a
  learner's learning goes through a share contract (ADR 024), never a webhook. Nor does a teacher's own practice
  (context C18, teacher development: rehearsals, runs, diagnoses, ADR 062, 063) or their predictions for a class
  (`ClassPredictionRecorded`, ADR 064): a manager's webhook would tell when, how often and how far a named teacher
  practised (phase-3 review S1-04). The list of events (`WEBHOOK_EVENTS`) is derived from the events catalogue by these
  rules, so `hooks.subscribe`'s schema follows it without a version of its own.
- **The worker sends.** Its subscriber `integrations_webhooks` turns each event into one delivery per active
  subscription of the event's tenant that names its kind (once: a repeat of the event adds none), and sends what is due.
  2xx: sent. 408, 429, 5xx, a timeout (10 s) or no answer: tried again after 5 s, 5 min, 30 min, 2 h, 5 h and 10 h,
  then failed. 410: failed, and the subscription stops. Any other answer: failed. A claim is named by its try's
  number, so a stopped worker's late word changes nothing; the worker's functions refuse inside a person's unit of work.
- **No calls inside.** An endpoint must be https to a public host name (no credentials, no private, loopback, link-local
  or cluster address); at sending time the worker resolves the name, refuses it when any address it resolves to is
  private, and connects to the address it checked, following no redirect.
- **Never in the way, never late.** Webhooks are sent in the worker's own loop, four at a time, so a slow endpoint
  never holds up the events; each delivery is claimed just before it is sent (a subscription that stops during a pass
  gets nothing more); one deadline covers the name's lookup and the request, and the connection is closed once the
  status is in. The limit of 20 subscriptions is checked and written one subscription of the tenant at a time.
- **Erasure first.** Events about a person's rights (C21: consents, erasure and export requests) never leave. While an
  erasure of someone is under way in a tenant, no event whose body names them is fanned out; the worker fans events
  out before it runs the erasure saga in each pass, and the saga deletes what was already sent naming the person.
- **Replay.** `hooks.replay` sends again the events named, or those since a time (only the failed ones, if asked), at
  most 1000: each is a new delivery with the same `webhook-id`, signed at its own time. `hooks.unsubscribe` stops a
  subscription; what waits for it is cancelled.
- Operations `hooks.subscribe`, `hooks.unsubscribe`, `hooks.list`, `hooks.replay`; events `WebhookSubscribed`,
  `WebhookUnsubscribed`, `WebhookReplayed`. None is served to agents over MCP.
- Retention: category `webhook_deliveries` (default 30 days, 7 to 90). Erasure: the `enrolment` context deletes what was
  sent naming the person and anonymises the subscriptions they made.

## Consequences

- The tenant's own systems are its business (it is the controller); the DPIA records that events with ids leave to
  endpoints the tenant chose.
- The screens (Settings › Webhooks) come with UI-2 (PR 19).
- UI-2 (PR 19) brings them as `#/inst/notify/hooks`, for owners and administrators. A new secret is a new subscription
  with the same endpoint, events and note (its secret shown once), after which the old one is stopped; there is no
  operation of its own for it. Send failed again replays the failed events since the subscription was made.

## Phase-2 review, round 1 (2026-12-24)

- One slow endpoint does not hold the others up (review S1-26): a claim takes at most one delivery per subscription, and
  none for a subscription with a try in flight.
- A subscription that gets nothing through for five days (`WEBHOOK_FAILING_DAYS`) stops, with the reason `failing`; its
  managers see the reason on the hooks screen.

## Phase-2 review, round 2 (2026-12-24)

- A subscription stops as `failing` only after five days and at least `WEBHOOK_FAILING_TRIES` (10) tries in a row that
  failed; a success resets both (review R2-S1-15).

## Phase-4 review, round 2 (2026-12-27)

- Every event marked `webhook: true` was reviewed one by one against what its emitters put in `data` (review S1-R2-01).
  An event about a named learner's own adjustments (`ExtensionGranted`, `AssignmentVariantSet`), a minor and their family
  (`GuardianConsentRequested`, `GuardianLinked`, `RelationAdded`, `RelationRemoved`), a person's own rights request or
  portfolio export (`LearningExportRequested`, `PortfolioExportRequested`), a learner opening a tool (`LtiLaunched`), an
  appeal's outcome (`AppealResolved`, `AppealUnderReview`), a transcript (`TranscriptIssued`) or a report about one
  learner (`ProgressReport*`, `ReportTextDrafted`, the tutor's `ReportPreviewed` and `ReportSent`) is closed
  (`WEBHOOK_NEVER`). An event nothing emits yet is no longer marked: a reviewer marks it when it has its fields.
- A marked event declares the whole of its data in its catalogue schema (`additionalProperties: false`). Only those fields
  leave (`webhookEvent` cuts the rest off before the delivery is made), and the memory outbox refuses an event that carries
  another field, so every unit test and gate checks the emitters against the declared list.
- The roster leaves on purpose: the enrolment events, `ProgrammeAdmitted`, `StudentGraduated`, `InvitationAccepted`,
  `MembershipChanged` and the role events name the person (`personId`), because they are the facts a student information
  system keeps. Staff named in their own work and a tutor's client in the tutor's own books may also be named. Every field
  that names a person is listed with its reason in `WEBHOOK_PERSON_FIELDS`; any other keeps the event closed.
