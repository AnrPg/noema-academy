# ADR 023 · Retention, erasure and the audit log

* **Status:** accepted (2026-12-22); built in phase 2 of docs/plan/INSTITUTIONS_PLAN.md, the decision is fixed now so that phase 1 does not close it off.
* **See:** the institutions architecture (https://claude.ai/artifact/LTrkdPGzLPcef1n17vtYhg), docs/plan/INSTITUTIONS_PLAN.md §12.3

## Context

Schools must keep grades for years; learners may ask for erasure; every sensitive action must be traceable.

## Decision

- Each category of data has a retention policy as a tenant setting (`retention.*`).
- Erasure under GDPR is a saga across every context with a catalogue of dependencies, and it produces a receipt.
- The audit log is append-only with a hash chain per tenant, so any tampering shows.

## Consequences

- On the device the learner's log already never deletes: an undo is an event (log.restored, subject.reset).

## Implementation of the audit log (X1-AUD, phase 2)

- `inst.audit_log` (`cloud/sql/institutions/004_audit.sql`): one chain per tenant, numbered without gaps. The API's role
  only reads it (a tenant's managers, `audit.read`) and appends through `inst.audit_append`, which names the person
  asking as the actor, takes a per-tenant lock and hashes the canonical form of `canonicalEntry()` in
  `src/contracts/audit.ts` (built the same by `inst.audit_canonical`: each field as its UTF-8 byte length, a colon and the
  text, a missing one as `-`, the reasons as their count and each reason so, then SHA-256; no two entries give the same
  text). Nobody updates or deletes an entry.
- What is written: every successful change of the tenancy and authorisation operations, and every refusal of
  authorize(): an outsider's refused attempt too, so attempts show (nothing for a tenant that does not exist). Entries
  hold ids and reason codes, never names or free text, and commit with the change they record.
- `audit.search` pages through a tenant's log; `audit.verify_chain` checks it end to end in pages and names the first
  entry where it breaks (`hash`, `link`, `gap`, `tenant`). Someone who rewrites the whole chain from the start can make it
  hold again: its head then differs from a head read earlier, so heads kept outside the database (a later task) close that.
- Gates: `tests/audit_chain.js` (every field of every entry changed in turn, an entry removed, swapped, forged and re-hashed)
  and `tests/rls_isolation.py` (the SQL hashing recomputed in Python, tampering by the database's owner found).

## Implementation of consent and the DPA (I1-CONS, phase 2)

- A consent (`cloud/sql/institutions/005_consent.sql`, `src/contracts/consent.ts`) is for one purpose (`learning_data`,
  `ai_features`, `communications`, `media`, `research`) and one version of its text (`<text id>@<date>`). The learner
  gives it for themselves; while they are under the age of consent a guardian (a person in `guardian_of` to them) does,
  and only then (the policies also refuse a guardian's consent for a learner with no under-age mark).
  The learner and their guardians withdraw it at any time; a withdrawal is never undone, a new consent is given instead,
  and it changes only the withdrawal columns (the API's role may update no others: the consent's evidence stays).
  The learner, their guardians and the tenant's managers read them (`iam.get_consents`); nobody else does.
- Who is under the age of consent is marked by a manager or a guardian (`iam.request_guardian_consent`, which also asks a
  guardian to consent), with an optional day the learner comes of age, from which they consent for themselves. No birth
  date is stored (data minimisation; chosen 2026-12-23, easy to change). A learner may mark themselves (it only
  restricts them); moving or lifting a mark is a manager's or a guardian's. The age per country is `CONSENT_AGE` (Greece 15).
- Withdrawal stops the processing from the next event on: a consumer of events about a learner wraps its handler in
  `withConsent` (`src/features/identity/application/consent.ts`), which asks `inst.consent_in_force` (a yes or no for any
  member of the tenant, nothing more) before every event and skips the event without consent.
- The DPA (GDPR art. 28): the tenant's owner alone signs the version in force, once (`audit.sign_dpa`, with the signer's
  name and role, which stay out of events); every member sees whether that version is signed (`audit.get_dpa`:
  `signed`, `currentVersion`, and the newest signature). The version in force is `DPA_VERSION` in
  `src/contracts/consent.ts`, `inst.dpa_version()` in `005_consent.sql` and the **Version:** line of
  docs/compliance/DPA.md (`tests/compliance_file.py` checks they agree); signing any other version is refused
  (`not_current`). Admitting learners is refused (`no_dpa`) until the tenant signed the version in force: an older
  signature does not count, so a new text of the DPA stops new learners until the owner signs it (2026-12-23, the
  compliance gate's item G6).
- Giving, withdrawing and signing are a person's own acts: they are served over HTTP, not to agents over MCP. Every
  change and refusal is audited. Gates: `tests/consent_withdraw.js` and `tests/rls_isolation.py`.

## Implementation of retention, erasure and export (M2-RET, phase 2)

- Each category of server data has a period (`RETENTION_CATEGORIES` in `src/contracts/retention.ts`): a default and the
  range a tenant's managers may set it in (`audit.set_retention`; the minimum is what the law asks to keep, e.g. six
  months of logs under AI Act art. 19 and 26(6)). Every member reads them with their legal basis (`audit.get_retention`).
  The worker's hourly sweep (`inst.retention_sweep`) deletes rejected or used oversight items, withdrawn consents,
  guardian requests and erasure receipts older than their period, and each later package's data with a category
  (shared learning, notifications, webhook deliveries, submissions; grades from the day they were taken, a correction
  with the grade it replaced; a class's posts; an erased tutoring client kept for its money, see below), never later than the database's own clock (a caller's
  clock running ahead cannot shorten a period). The audit log is not swept: trimming its chain needs
  an archived head (a later task).
- An erasure (`audit.request_erasure`) is asked by the person, by a guardian of a learner marked under age, or by a
  manager (`src/features/compliance/domain/retention.ts`); an active owner hands the tenant over first. The request and
  `ErasureRequested` commit together; the worker's subscriber `compliance_erasure` runs the saga: one step per context of
  `ERASURE_CONTEXTS` (consent, oversight, platform, audit, enrolment, identity), each in its own transaction through
  `inst.erase_step`, as the person who asked, and done once, so a saga cut off half way resumes without redoing a step.
  Every step checks again, with the subject's membership locked, that they are not an active owner by now (the request
  then fails).
  Each step deletes what is personal, anonymises what must stay as proof (consents, GDPR art. 7(1); oversight
  decisions, AI Act art. 14; what the person did as a manager: relations they made, grants they issued) under
  `erased:<request>`, an id linked to nobody, and records what it kept and why. Services the person sponsored are
  disabled. The platform step deletes the person's jobs and every export of their data, a guardian's too. Identity
  comes last: its transaction writes the audit entry first (while the person who asked is still a member), ends the
  membership, closes the request and emits `ErasureCompleted`. The closed receipt (`audit.get_erasure`) holds ids and
  counts only and names the person no more (the subject, and whoever asked when it was the person themselves, become
  `erased:<request>`), so it cannot be joined to the anonymised proof; a manager reads it. The audit log is the one
  record that stays identifiable, separately and as the law requires. A later package that keeps
  personal data on the server adds its context to `ERASURE_CONTEXTS` (before identity) and its step to `inst.erase_step`.
- Money of an erased tutoring client (2026-12-23, the compliance gate's item G7): tax law requires a tutor to keep their
  books, so the erasure's tutoring step keeps a client with ledger entries or packages, anonymised: the client's name
  becomes `erased` and the person's id `erased:<request>` on the client, its entries, packages and charged bookings;
  its notes, reports and uncharged bookings go. Nobody reads it but the tutor (if they are not the one erased) and the
  tenant's managers. The sweep deletes it, with its books, once its newest entry is older than the category
  `tutor_ledger` (default 6 years, at least 5). A client without money on record goes at once, as before. A paying
  guardian who is erased stays on a client only as `erased:<request>`.
- Export (`audit.request_export`, GDPR art. 15 and 20) is a job of the person themselves or of a guardian of a marked
  learner: the worker reads, as that person, their membership and every relation naming them (`inst.export_subject`,
  which a guardian may call for a marked learner), consents, under-age mark and guardian requests into one
  `noema.export/v1` document, the job's result (`jobs.get`).
- Asking for an erasure or an export is a person's own act, served over HTTP only; reading the periods and a receipt is
  served to agents too. Gates: `tests/erasure_saga.js` and `tests/rls_isolation.py`.

## Phase-2 review, round 1 (2026-12-24)

- The chain has one writer, `inst.audit_write` (no grant to the API's role); `inst.audit_append` calls it for the person
  of the unit of work. Someone who holds no membership of a tenant leaves no entry in its chain: their refusals are only
  counted, per tenant, actor, action and hour, in `inst.security_events`, which the worker sweeps after 90 days
  (review S1-10).
- A hash chain alone shows edits only by someone who cannot recompute it. So the worker anchors it (review S1-09): every
  hour it signs each tenant's head (tenant, sequence number, hash, time) with HMAC-SHA-256 under
  `NOEMA_AUDIT_ANCHOR_KEY`, a key the database never sees, and keeps the anchor in `inst.audit_anchors`, which only
  definer functions reach (the worker writes, a tenant's managers read the newest). It also logs each anchor's sequence
  number and MAC to the telemetry, a copy outside the database. `audit.verify_chain` checks the chain and then the newest
  anchor: an anchored entry that changed, or an anchor not signed with the key, breaks the chain with the problem
  `anchor`. The chain is checked from the start in one call; with an anchor, a later change of the check may start from
  it.
- An erasure always closes (review S1-13): when the person who asked holds no membership any more, its completion is
  recorded by `service:erasure` (`inst.erasure_audit`, through the chain's one writer). A request that stopped is taken
  up again by its requester with `audit.resume_erasure`, which tells `ErasureRequested` again; the steps are idempotent.
  A message the worker buries is logged as an error naming its subscriber.
- Export is `noema.export/v2` (review S1-12): one part per context (`EXPORT_PARTS`, read by `inst.export_parts`), each
  holding only the subject's own rows; what names other people is cut to the subject (an assignment's learners, a class
  re-teach list), and an anonymous peer review keeps no reviewer. `tests/erasure_columns.py` checks that every table that
  names a person is exported, or explained in its list of tables not exported, and that every person column is erased,
  anonymised or explained (reviews S1-11, S1-30).
- The retention sweep deletes in batches (review S1-27): `inst.retention_sweep(now, limit)` deletes at most `limit` rows
  per category, and the worker calls it again, each time in its own transaction, until every category has fewer left;
  each category's predicate has an index.
- A DPA signature keeps the SHA-256 of the text signed (`DPA_TEXT_SHA256`, checked against docs/compliance/DPA.md by the
  unit tests, so a changed text needs a new version), and only the tenant's managers see who signed; other members see
  the role and the day (review S1-30).

## Phase-2 review, round 2 (2026-12-24)

- What the anchors protect against (review R2-S1-04): the worker logs each anchor with its tenant id, sequence number,
  entry hash, time and MAC, so the log alone can re-check an anchor; anchors cannot be changed or deleted while their
  tenant exists; and `audit.verify_chain` reports an entry that no anchor covered within six hours
  (`ANCHOR_GRACE_MS`) as `unanchored`, from `NOEMA_AUDIT_ANCHORED_SINCE` (kept outside the database) or else from the
  tenant's first anchor. A database owner who deletes the anchor rows and the tenant together is found only by the log.
- The worker anchors the heads kept in `inst.audit_heads`, the longest-waiting first, and `audit.verify_chain` checks a
  long chain in parts (`afterSeq`, `next`) and every anchor on the way (reviews R2-S1-14, S1-27).
- The retention sweep's predicates use their indexes through a global bound (`inst.retention_floor`), and each pass
  runs again only the categories that reached the batch limit (`inst.retention_sweep_batch`, review R2-S1-05). The sweep
  also deletes `inst.security_events` older than 90 days (review R2-S1-06).
- The worker-only grants are given and taken in `090_policies.sql`, which always runs last, so rerunning an older file
  gives the API's role nothing back (review R2-S1-08). The worker warns at start when `NOEMA_AUDIT_ANCHOR_KEY` is unset.
