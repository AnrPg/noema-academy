# ADR 082 · A school's announcements and conversations, under the school's and the guardians' rules

* **Status:** accepted (2026-12-26); plan task TH1-COMM of phase 4 (docs/plan/INSTITUTIONS_PLAN.md, codes Θ1, Θ2); the
  owner's decisions for phase 4 (a message to a learner under 18 follows the guardian's and the school's rules, and the
  rule in force comes back with the conversation; a guardian sees teacher–minor conversations by default, with an opt-out
  per guardian; messages outside school hours are allowed) and the owner's choices for the screens of phase 4 (announcements:
  write, choose who, send or schedule; messages: a conversation with the rule on top).
* **See:** ADR 010 (contexts: C11 communication), 013 (outbox), 016 and 039 (the switch `comm`), 075 (units and the roles
  given in them: audiences by unit), docs/SOCIAL.md (the rules every conversation of the app keeps), TH1-NOT (the
  notifications that deliver both).

## Decision

### Reuse, not a parallel system

- **Delivery is TH1-NOT's.** An announcement and a message tell each person through `inst.notifications` (new kinds
  `comm.announcement` and `comm.message`): the app always, e-mail and push as each person chose (by default e-mail), held
  until the end of their quiet hours (`inst.quiet_end`). Nothing of what was written goes into a notification or an e-mail:
  they name the announcement or the conversation, and the app shows it.
- **The rules of docs/SOCIAL.md are one definition.** `SOCIAL_LIMITS` (src/contracts/messaging.ts: at most 4000 characters
  a message, 30 messages a minute) and the pure rules `messageBody`, `withinRate` and `answers` (anyone may answer a
  conversation the other person started; src/features/social/domain/rules.ts) are shared by the learners' own conversations
  and a school's; the school adds its rules on top.
- **Audiences by unit go through S1-HIER's contract** (ADR 075): an announcement to a unit reaches the unit and every unit
  below it (the closure table), and whoever holds `announcement.publish` there (a new unit action; built in for a unit's
  admin and staff) may make it, inherited down the tree, never up or beside.

### Announcements

- `inst.announcements` (`an_…`): scope `school`, `unit` (a unit and everything under it) or `class`; an audience of one to
  three of `staff`, `learners`, `guardians` (the guardians of those learners); a title (≤ 200) and a text (≤ 4000); status
  `scheduled` → `published`, or `cancelled` before it goes, or `failed` when its author can no longer send it.
- **Who may announce**: a manager of the tenant anywhere; whoever holds `announcement.publish` in the unit or above it; a
  teacher (or co-teacher) of the class for a class. A school-wide announcement in a tenant with units names the root unit.
- **Sent now** (`comm.announce`) or **scheduled** (`comm.schedule_announcement`, at least a minute and at most a year ahead).
  A scheduled one is changed (any of its parts, at the revision it was read) or cancelled (`comm.cancel_announcement`) until
  it goes; then it is neither. Its author or a manager may change it.
- **Who it reaches is worked out when it goes** (`inst.comm_audience`, security definer: the person may not read every
  enrolment) and kept in `inst.announcement_recipients`, the people of that moment; at most 20 000. The one who sends it is
  not among them. An announcement that would reach nobody now is refused (`no_recipients`).
- **The worker sends a scheduled announcement as its author** (`publishDueAnnouncements`, every minute; the scheduled ones
  are found across tenants by `inst.comm_due_announcements`, callable only outside a person's unit of work): in the author's
  unit of work, so row-level security and their right to announce there hold as they are then. An author who left the
  tenant or lost the right: the announcement goes to nobody, marked `failed`. While the switch `comm` is off it waits.
- **A sending that fails is tried again, and does not hold up the others** (phase-4 review S1-03, S1-13).
  `inst.comm_due_announcements` takes at most 500 at a time, only from tenants whose switch `comm` is on, by when each is
  next due (`retry_at`, else `send_at`). An error while sending sets the next try (`inst.comm_announcement_retry`: after 1,
  5, 15 and 60 minutes, `ANNOUNCE_RETRY_MS`) and counts it (`attempts`); after `ANNOUNCE_MAX_ATTEMPTS` (5) the announcement
  is marked `failed`. An announcement is counted as sent only once its unit of work is committed; one its author may no
  longer send is refused (`forbidden`) without an error, and marked `failed`.
- **Who reads it**: whoever made it, the managers, whoever may announce in its unit, its class's teachers, and the people it
  reached (`inst.person_announced_to`). Recipients are written only by whoever may send that announcement
  (`inst.person_sends_announcement`), so nobody adds themselves to one.

### Conversations

- **One per pair** of members of a tenant (`inst.conversations`, unique by the two ids in order; `cn_…`), started by the
  first message (`comm.send_message` with `to`), with its messages (`ms_…`, never changed) and each reader's mark.
- **Who may write to whom** (src/features/communication/domain/messaging.ts, pure; the database answers the facts about the
  pair with `inst.comm_pair_facts`):

  | between | allowed when |
  |---|---|
  | staff ↔ staff | always |
  | staff ↔ adult learner | always; a learner starts only when the school lets learners start (they always answer) |
  | staff ↔ learner under 18 | the contact in force: the school's (`teachers`: their teachers and the school's management and office; or `staff`: any staff), narrowed by each guardian (`teachers` or `none`), the strictest winning; learners start as above |
  | guardian ↔ staff | the teachers of a ward of theirs, the management and office |
  | guardian ↔ learner | their own ward |
  | learner ↔ learner | when the school allows it, learners of one class, unless a guardian of a minor of the two said no |
  | guardian ↔ guardian | never (the school speaks to them by announcements) |

  A learner is **under 18** when marked under the age of consent (I1-CONS) until the day they come of age, or when they
  have an active guardian in the tenant.
- **The rule in force comes back with the conversation** (`RuleInForce`: who the two are for the rules, allowed or the rule
  that refuses, for a minor the contact in force and whether the school or a guardian set it, whether guardians read it and
  who, and `outsideSchoolHours: 'allowed'`), on `comm.send_message`, `comm.list_conversations` and `comm.get_conversation`
  (also before a first message, with `with`), so the screen shows it on top. A refusal is `input.constraint` with
  `params.rule` (`COMM_RULES`; words `inst.comm.problem.<rule>` in i18n/inst-comm) and, for a minor, `by`.
- **Guardians read a ward's conversations with staff by default** (the owner's decision): a conversation between staff and a
  learner under 18 keeps that learner (`minor_id`), and each of their guardians reads it unless that guardian opted out
  (`sees: false`, one by one: `inst.person_in_conversation`). A watching guardian reads and never writes in it (`observer`).
- **Any hour**: school hours bound nothing here (the owner's decision); the recipient's quiet hours hold their e-mail and
  push (TH1-NOT).

### The rules' settings

- The school's (`inst.messaging_rules`, one row; none means the defaults): `learnersMayMessageLearners` (default no),
  `learnersMayStart` (default yes), `minorContact` (default `teachers`). Set by a manager (`comm.set_messaging_rules`, at
  its revision); every member reads them (`comm.get_messaging_rules`).
- A guardian's, per ward (`inst.guardian_messaging_rules`): `staffContact` (`school`, `teachers`, `none`), `peers` (default
  yes), `sees` (default yes). Only ever narrowing the school's; set by the guardian for their own ward only
  (`comm.set_guardian_rules`); the ward and the managers read them.

### The contract

- Migration 048_messaging.sql: the seven tables, row-level security generated from `TABLE_POLICIES` (rules
  `inConversation`, `announcedTo` and the new `sendsAnnouncement`), the security-definer answers above, the feature
  `comm`, the notification kinds and the unit action `announcement.publish` added to the lists other files check.
- Port `MessagingStore` (src/ports/messaging.ts) with memory and Postgres adapters and its contract
  (src/ports/contract/messaging.contract.ts); `DueAnnouncements` for the worker.
- Operations (none over MCP: what reaches a learner or a family is written by a person): comm.announce,
  comm.schedule_announcement, comm.cancel_announcement, comm.list_announcements, comm.get_announcement, comm.send_message,
  comm.list_conversations, comm.get_conversation, comm.mark_conversation_read, comm.get_messaging_rules,
  comm.set_messaging_rules, comm.set_guardian_rules. Events (ids only, never what was written): AnnouncementPublished,
  AnnouncementScheduled, AnnouncementCancelled, MessageSent, ConversationRead, MessagingRulesSet, GuardianMessagingRulesSet.
- Every command is audited; a refusal is audited with its rule. Behind the tenant's switch `comm` (off: refused with
  `switched_off`, the data stays, a scheduled announcement waits).
- Erasure and export: a person's messages, read marks, the announcements that reached them and the guardian rules about or
  by them go; the conversations they were in, the announcements they made and the school's rules they set stay,
  anonymised (a minor's mark on a conversation is cleared). Their conversations, messages, received announcements and
  guardian rules are parts of their export.
- **Retention** (phase-4 review S1-08). A conversation's messages (from their sending) and an announcement that was
  sent, cancelled or failed (from its last change, with its recipients) go after the retention category `messages`
  (default 730 days, 180 to 3650); a scheduled announcement stays.

### Review round 1 (S2-07)

- **An agent writes to nobody without a person's approval.** `comm.send_message`, `comm.announce` and
  `comm.schedule_announcement` carry `risk: { humanOversight: 'approve' }`: the server's existing oversight guard
  (docs/adr/024) holds an agent's or a service's call in the oversight queue until a person approves that very call
  (operation and input), and the next identical call then runs once. MCP stays closed for them; the guard also covers an
  agent that reaches them over HTTP with its OAuth token. A person calling them is the human in the loop and is not
  queued. This keeps the owner's rule that nothing an AI writes reaches a learner, a family or anyone else without a
  person's approval; cancelling a scheduled announcement needs no approval (it sends nothing).

### Review round 2 (S2-R2-05)

- **The approver reads what would be sent (S2-R2-05).** An operation with `humanOversight: 'approve'` may name the input
  fields its approver must read (`approverReads`); for messages these are the recipients and the text
  (`comm.send_message`: to, conversation, class, body; `comm.announce` and `comm.schedule_announcement`: scope, unit, class,
  audience, title, body). The oversight item keeps a copy of those fields (`copy`), shown to whoever may decide it, and
  the copy is cleared as soon as the item is decided or its requester is erased, so it lives no longer than the pending
  approval. The person the agent acted for (the requester) may approve or reject such an item themselves (`decider:
  'requester'`), since a teacher who reads their agent's message is the human in the loop; a manager still may. Other
  approvals stay a manager's (docs/adr/024).

## Consequences

- Office hours and the public profile (S1-OFF) build on these conversations; the screens of UI-4 show the rule on top.
- A message to a minor can never pass the strictest of the school's and every guardian's rules, and their guardians see
  it unless they chose not to.
- A conversation is readable by the server and its readers (as docs/SOCIAL.md decided for the learners' own), never
  end-to-end.

## Phase-4 review, round 2 (2026-12-27)

- **A conversation does not outlive its messages (review S1-R2-08).** The sweep deleted messages one by one and kept the
  conversation itself (its two parties, the minor and the class) and its reads for ever: a record of who wrote with whom.
  Now a conversation whose last message is older than the retention category `messages` goes, with its reads and
  messages. Inside a conversation still in use the period stays a **rolling window**: each message goes when it is older
  than the period, so a long conversation loses its first messages while its later ones stay; this is intended, as the
  period is the time a message is kept, not a thread.
- The sweep of phase 4's categories (applications, roster runs and removed map entries, messages, announcements and
  conversations, attendance and excuses, live answers, office-hours bookings) finds its rows through an index on the
  column it compares, below the shortest period any tenant set (`inst.retention_floor`), and joins each row's tenant's
  period once (a join of `retention_policies`) instead of asking for it per row: a batch no longer scans the whole table.
- **A change at the moment of sending is no failure (review S1-R2-11).** When a person changed or moved a scheduled
  announcement while the worker sent it (the revision moved on), the worker marked it failed for good. Now its unit of
  work rolls back (nothing of the send is kept), no try is counted, and it is due again as it now is; `failed` is kept
  for an author who may no longer send it and for passing errors past the last try.
- **An announcement held too long is not sent with its old words (review S1-R2-14).** While the switch `comm` is off a
  scheduled announcement waits; switched on months later, all of them went at once. Now one the worker finds due more
  than `ANNOUNCE_LATE_MS` (a day) after its time is marked failed (audited with the reason `late`) and its author is told
  (notification `comm.announcement_missed`, by e-mail too by default), to check it and schedule it again.

### Screens of review round 2 (integration)

- The notifications `comm.announcement` and `comm.announcement_missed` open the announcements screen with the
  announcement named (`#/inst/comm/announce?ann=…`), which marks it and scrolls to it; the screen has no page of its own
  per announcement.
