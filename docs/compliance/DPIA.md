# Data protection impact assessment (template)

For each function of [TECHNICAL_FILE.md](TECHNICAL_FILE.md) that processes personal data, and for each institution before it
turns one on (GDPR art. 35; AI Act art. 27 for the fundamental-rights impact).

## 1. Description of the processing

- Function and feature code; purposes; categories of data (learning log events, derived records); data subjects (learners,
  minors?); recipients (the learner only in phase 1; the institution only through the share contract, ADR 018).
- Where it runs (device, server), retention (settings `retention.*`, ADR 023).

## 2. Necessity and proportionality

- Data minimisation: only what changes something the learner sees (principle Σ1 of the learning experience).
- Lawful basis (contract, consent for minors under `consent.age_threshold`, public task for schools).

## 3. Risks to rights and freedoms

| Risk | Likelihood | Severity | Measures |
|---|---|---|---|
| Profiling a learner wrongly | | | support levels, "needs a check", learner disagreement, override |
| Data reaching a third party | | | device-only records, share contract, presenters per audience |
| Discouragement, dark patterns | | | no guilt texts, no default leaderboard, intervention budget |
| Children's data | | | picture or QR login, no messaging with strangers |

- Shared learning data (ADR 018, E1-SHARE): only kinds of events the learner accepted, for the subjects and days named,
  raw or as daily totals, filtered on the device and checked again by the server; never reflections, predictions,
  self-explanations or other personal records. Kept for `shared_learning` (default 365 days) after the contract ends.

- Notifications (ADR 033, TH1-NOT): ids only, to members of the same tenant; e-mail only as the person chose, after
  their quiet hours, naming no one and carrying no content. The address is read from Supabase Auth at sending time and
  sent to Brevo (a processor of the owner) with the e-mail; kept for `notifications` (default 180 days).
  Pushes (ADR 033, Web Push) are encrypted for the person's device: the browser's push service (Google, Mozilla, Apple
  or Microsoft) sees the device's endpoint, the time and the size of a push, never its words. The person adds and
  removes their devices; a device the service says is gone is dropped.

- Assignments (ADR 035, A1-ASG): what a teacher gives a class, to whom, by when; a learner's own variant (other items,
  extra days) and extension name what changes, never why (no reason for an accommodation is stored). A learner never
  sees who else got the work. An erasure deletes the person's variants and extensions and their name on an assignment.
  Submissions (ADR 036): the learner's text, results and files (up to 250 MB each) in a private bucket of the owner's
  own Supabase Storage, read only through links signed for 10 minutes; the learner, the class's teachers and the
  tenant's managers see them, and a teacher's look is audited. The device's time of a hand-in is kept beside the
  arrival. Kept for `submissions` (default 730 days); an erasure deletes the learner's submissions, and the worker then
  removes their files.
  Grades and comments (ADR 037): given by a class's teachers or the tenant's managers with the assignment's rubric; the
  points are always worked out from the rubric, never typed in, and every grade given stays on record (the newest
  counts). Only the learner, the class's teachers and the tenant's managers read them. They go with their submission;
  an erasure of a teacher keeps what they gave, anonymised. A grade is a human's decision: the system only adds it up.
  Work asked for again (ADR 038): what was handed in stays as an earlier version, read by the same people, with the
  teacher's reason; it goes with its submission, and an erasure of a teacher keeps who asked, anonymised.
  Group work (ADR 039): a group's submission, its grade and comments are read by every member; an erasure takes the
  person out of the group, and the group's work stays with the others.
  Peer review (ADR 040): a learner reads only the work they were asked to review, without its authors' names; the
  authors read the reviews without who wrote them unless the teacher chose otherwise. A review is never a grade. An
  erasure keeps a reviewer's reviews for the authors, anonymised.
  Grades in the learner's log (ADR 041): a grade goes to the learner's own learning log only when their share
  contract with the class names that kind of event and covers the pack.
  Private tutoring (ADR 042): a tutor's notes on a client are read by nobody else; a client's learner and the paying
  guardian read the client and its bookings; members see when a tutor is busy, never with whom. An erasure takes the
  person's clients with their notes and bookings.
  A tutor's ledger (ADR 043): charges, payments and refunds of a client are read by the tutor, the client's learner, the
  paying guardian and the tenant's managers; they are never changed, and an erasure takes them with the client. No card
  or bank details are kept: the `manual` provider records what the tutor received.
  Progress reports (ADR 044): a draft is the tutor's alone; a sent report is read by the client's learner, the paying
  guardian and the tenant's managers, and never changed. Reminders and their e-mails carry no names and no times.
  The gradebook (ADR 045): a class's teachers and the tenant's managers record grades and read them all; a learner
  reads their own, a guardian their child's. Entries are never changed: a correction is a new entry with its reason,
  and the audit marks it by codes, never the reason's words. The final grade is never stored. An erasure takes the
  learner's entries and keeps who recorded, set or made the rest, anonymised.
  The pending-work board (ADR 046): read when asked from the assignments' own tables, it stores nothing. A class's
  teachers and the tenant's managers see the class's pending work, a learner their own. A guardian sees, for their
  ward only, each assignment's title, due time and whether it is handed in, late or missing; never the work, its files
  or its grade. Reading it is not audited and sends no event.
  The class picture (ADR 047): worked out every time from the answers learners share with the class under their share
  contract, never stored; read only by the class's teachers and the tenant's managers. A cell counted over fewer than 5
  learners is never shown; each share comes with its uncertainty; who needs help is a list, never a ranking. The pack's
  tags of wrong options come from the teacher's device; the server reads no packs. Reteaching lessons name learners of
  the class only; an erasure takes the person out of them and keeps who planned one, anonymised.
  Content quality from mistakes (ADR 048): the worker counts the answers learners share with their class into
  statistics per exercise and option; no row names a learner and an exercise with fewer than five learners is not kept.
  A class's teachers read their class's (they already read the shared answers), the tenant's managers the whole
  tenant's. An erasure has them worked out again without the person.
  The dashboards (ADR 051): worked out when asked from the gradebook and the board, they store nothing and add no
  reader: a learner sees their own, a guardian their ward's, a class's teachers the class, a manager every class and
  the tenant. A number about fewer than five learners is left out, so a mean or a share never stands for one person.

- Webhooks (ADR 034, P0-HOOK): a tenant's managers may send the tenant's events (ids only; none about a learner's
  learning) to endpoints of their own, signed; the tenant is the controller of what it receives. What was sent is kept
  for `webhook_deliveries` (default 30 days); an erasure deletes what names the person.

## 4. Measures and residual risk

- List the measures in force, the residual risk and the decision (go, go with conditions, no go). Sign-off by the DPO.

## 5. Fundamental-rights impact (AI Act art. 27, deployers)

- Affected groups, the specific harms, human oversight in the institution, complaint routes, and the monitoring plan.
