# ADR 033 · Notifications: ids in the app, e-mail after the quiet hours, through the worker

* **Status:** accepted (2026-12-23); phase 2 of docs/plan/INSTITUTIONS_PLAN.md, plan TH1-NOT (PR 12, first part). Decision
  Δ8 (the owner: e-mail through their Brevo account).
* **See:** ADR 010 (contexts), 013 (events and the outbox), 023 (retention and erasure), 030 (the worker), docs/i18n.md
  §5.4 and §6.4

## Context

People in a tenant need to hear of what concerns them: a teacher asks to see a learner's progress, a class has a new
post, someone joined with an invitation. Some want an e-mail, most not for everything, and nobody at night. A
notification must not carry what the recipient's role may not read, nor words fixed in one language.

## Decision

- A **notification** names its kind (`share.proposed`, `share.ended`, `class.posted`, `enrol.joined`) and the ids it is
  about; the app says it in the person's language (keys, never stored words). One per person, kind and cause: telling
  again changes nothing. The one who acted is never told of their own act.
- It is written in the same unit of work as the change that caused it, by the person who made the change, in their own
  name, to members of the same tenant only (row-level security, and the database drops one to someone who is not a
  member). The teller cannot read it back, nor whether it was read.
- **Every notification reaches the app.** A person chooses, per kind, the other channels (e-mail now; push with the
  app's subscriptions, PR 12b); before they choose, e-mail for what asks them to act (a proposal, a new member) and the
  app alone for the rest.
- **Quiet hours** in the person's own time zone (IANA, with its changes of the clocks): an e-mail that falls inside them
  waits until they end. The database plans each delivery from the recipient's choices (`inst.notification_plan`,
  `inst.quiet_end`), which the teller cannot read; `quietEnd` (src/contracts/notify.ts) is the same rule, and the tests
  check that both agree.
- **The worker sends** what is due (`inst.claim_deliveries`, `inst.finish_delivery`): an e-mail through Brevo's
  transactional API (key and sender in the worker's settings) that says what happened in the person's language, names
  no one and carries nothing of the content, with a link to the app. A busy or unreachable service is tried again
  (after 1 min, 5 min, 30 min, 2 h; 5 tries); a refusal fails; no service, no address or no push yet: skipped.
- A delivery that comes due, or is tried again, inside the person's quiet hours as they are at that moment waits for
  their end. A claim is named by its try's number: once a stopped worker's claim (10 minutes) is taken over, its late
  word changes nothing. The worker's functions refuse inside a person's unit of work, so the API's requests cannot
  reach other people's deliveries or addresses. One request to Brevo may take 10 seconds; then it is tried again later.
  E-mail is sent only when the worker also knows the app's address (`NOEMA_SITE_URL`) to link to.
- E-mail texts live in `i18n/email` (`email.notify.*`); only reviewed catalogues are used, so a language whose texts are
  still drafts gets English (as the account e-mails, docs/i18n.md §6.4).
- Operations `comm.get_notifications`, `comm.mark_read`, `comm.get_preferences`, `comm.set_preferences` (the plan named
  two; reading one's choices and marking notifications read need their own). Events `NotificationPreferencesSet`,
  `NotificationsRead` (new). None is served to agents.
- **Web Push** (PR 12c, the plan's port Push): a person's device subscribes with the browser's push subscription
  (`comm.subscribe_push`: its endpoint and keys; `comm.get_push_key` gives the server's VAPID public key,
  `comm.unsubscribe_push` stops one). The endpoint must belong to a known browser push service (Google, Mozilla, Apple,
  Microsoft; `PUSH_SERVICES` in src/contracts/notify.ts), so the worker never posts to an address someone picked. A
  person keeps their 10 newest devices; a device subscribed again by another account moves to it. A subscription is the
  person's, not a tenant's (as their choices are). The worker sends a push due on the channel `push` to every device of
  the person: encrypted for the device (RFC 8291, aes128gcm) and signed with the server's VAPID key (RFC 8292, ES256),
  with the e-mail's subject and words and the link to the app, kept by the push service for a day. Sent when one device
  took it; a device whose service answers 404 or 410 is dropped; 429, 5xx or no answer: tried again as an e-mail is;
  no device or no keys: skipped. Keys: `NOEMA_VAPID_PUBLIC_KEY` (API and worker), `NOEMA_VAPID_PRIVATE_KEY` and
  `NOEMA_VAPID_SUBJECT` (worker, a `mailto:` or `https:` contact); `noema vapid-keys` prints a new pair. Events
  `PushSubscribed`, `PushUnsubscribed` (new, never sent to webhooks). Table `inst.push_subscriptions`
  (cloud/sql/institutions/012_push.sql).
- Retention: category `notifications` (default 180 days, 30 to 730). Erasure: the `enrolment` context deletes the
  person's notifications (with their deliveries) and anonymises those they sent.

## Consequences

- The e-mail address is read from Supabase Auth by the worker only, at sending time; it is never stored in the
  institutions schema. Brevo is a processor of the owner (DPIA).
- The screens (the 🔔 with the server's notifications, Settings › Notifications) come with UI-2 (PR 19).
- The push services (Google, Mozilla, Apple, Microsoft) see a device's endpoint, the time and the size of a push, never
  its words (DPIA). The service worker that shows a push and asks the browser for a subscription comes with UI-2.
- UI-2 (PR 19) brings them as the institutions area's section `notify` (src/features/communication/ui/inst*.ts, words in
  i18n/inst-notify): `#/inst/notify` lists the notifications with the number unread beside the section in the area's
  bar (a nav badge, ADR 054), and `#/inst/notify/settings` holds the choices and push on this device. The site's service
  worker (src/composition/sw.ts) shows a push and opens the notifications when it is pressed; the push's old link
  `#/notifications` leads there too.

## Phase-2 review, round 1 (2026-12-24)

- The database is as strict as the application (review S1-20): only staff tell a notification, except `enrol.joined`,
  which a learner tells only of their own enrolment and only to its inviter (`inst.notification_origin`).
- A try the pass deferred never started, so it does not count towards the limit of attempts (review S1-29).

## Phase-2 review, round 2 (2026-12-24)

- A notification leads to its item (`notificationLink`): the inbox answers its `link` and `subject` (the title of the
  assignment or class it is about, read by the person themselves), and a push opens the same address; the e-mail keeps
  the inbox's link. `comm.get_push_state` tells a browser whether its device is subscribed, and whether for this account.
