# ADR 085 · A person's calendar feed: a secret address to the iCalendar of what they may read

* **Status:** accepted (2026-12-26); plan task L4-ICS of phase 4 (docs/plan/INSTITUTIONS_PLAN.md, code Λ4), as Little
  Kenling's own feed (get_my_calendar_feed, reset_my_calendar_feed) does it for a tutor.
* **See:** ADR 010 (contexts: C20 integrations), 013 (outbox), 016 and 039 (the switch `calendar`), 046 (what a guardian
  reads of a ward: inst.ward_classes, inst.pending_ward_work), 075 and 076 (a school's calendar, inherited down its units),
  079 (SCIM: a transport of its own beside HTTP and MCP), 080 (the timetable, syllabus and publication schedule:
  `meetingsOfPerson`), RFC 5545 (iCalendar), RFC 7986 (NAME, DESCRIPTION, REFRESH-INTERVAL).

## Decision

### One secret address per person and tenant

- `inst.calendar_feeds` (049_calendar_feeds.sql; `cf_…`): one row per person and tenant with the feed's version, what it
  holds (`kinds`: `lessons`, `syllabus`, `releases`, `assignments`, `school_calendar`; all by default), when a calendar app
  last fetched it and whether it was disconnected. A person reads and keeps their own feed only, as an active member
  (`TABLE_POLICIES`); nobody deletes one (a disconnect revokes it; erasure removes it).
- **The token is derived, never stored.** token = base64url(HMAC-SHA-256(NOEMA_CALENDAR_KEY,
  `noema.calendar|tenant|person|feed id|version`)): 43 characters, 256 bits. The table keeps its SHA-256 alone, unique
  across every feed; the server signs the stored version again on each fetch and compares in constant time. So the address
  can be shown again (`integ.get_feed_url`) without being kept anywhere, a database leak gives no address, and a new key
  makes every address stop (state `key_changed`: a connect makes a new one).
- **Reset** (`integ.connect_calendar` with `reset`): the version goes up by one, so the old address stops at once. A
  **disconnect** (`integ.disconnect_calendar`) revokes it; connecting again gives a new version. Changing only the kinds
  keeps the address.
- Without NOEMA_CALENDAR_KEY the API makes a key for the process and says so in its log (`calendar_key_unset`): the
  addresses then work until it restarts.
- A production API without NOEMA_CALENDAR_KEY (phase-4 review S1-12) makes no key: it makes and shows no address
  (`dependency.unavailable`, reason `calendar_key_unset`), its feeds answer 503, and its log says `calendar_key_unset_feeds_off`
  as an error. An address made by one replica's own key would answer 404 on another and stop at every deploy.

### The feed: a transport of its own

- A calendar app speaks iCalendar over GET, not the registry's envelope, so the feed is served beside HTTP and MCP, as
  SCIM is (ADR 079): `GET` or `HEAD <API>/calendar/v1/<token>.ics`. The operations that make, show and stop it are in the
  registry (context C20).
- The caller is nobody: `inst.calendar_feed_use` (security definer) answers the live feed of a token's hash while its
  person is an active member and the tenant's switch `calendar` is on, and notes the fetch at most once an hour. The
  feed's contents are then worked out **as that person**, in their unit of work, so row-level security and each feature's
  own rules decide what is in it. Nothing is cached on the server.
- **One answer for every failure**: an unknown, reset, disconnected, re-keyed address, a person who left, a switch that is
  off: 404, the same body. 405 for another method, 429 past 120 fetches an hour of one address.
- **Limits that cost a guess nothing** (phase-4 review S1-11): before any address is looked up, a client address
  (src/interfaces/client-address.ts: the socket's peer, or the address the outermost of NOEMA_PROXY_HOPS trusted proxies
  saw) is held to 3600 fetches an hour (`CALENDAR_LIMITS.fetchesPerClientHour`, generous since a calendar service fetches
  many feeds from few addresses); the 120 an hour of one address are counted only once the address is a feed's. Each
  limiter keeps at most 50 000 counters, the least recently used going first. While the API drains, the feeds are still
  read; each fetch is a server span of the transport `calendar` (S1-10).
- The answer is `text/calendar; charset=utf-8`, `Cache-Control: private, no-cache`, `Referrer-Policy: no-referrer`,
  `X-Robots-Tag: noindex, nofollow`, with an ETag that leaves DTSTAMP out, so If-None-Match gives 304 while nothing
  changed.

### What it holds: what the person may read, no one else's data

From 35 days back to 400 ahead, at most 5000 events:

| kind | a learner | a teacher | a guardian (each ward, named) |
|---|---|---|---|
| lessons | their classes' meetings | the meetings they teach (D1-SYL `meetingsOfPerson`) | the ward's classes' meetings |
| syllabus | the dated steps of their classes | the same | — |
| releases | when content opens to their classes | the same | — |
| assignments | the due time of the work they hand in (their own: variant, extension; not what they were excused from) | the due time of the published work of the classes they teach | the ward's due times, as on the guardian's board (ADR 046) |
| school_calendar | the periods of their classes' units and the school's root | the same | the ward's classes' |
| exams | the scheduled exams of their classes and of the units above them, with their own sitting's minutes and room | the scheduled exams sat in the classes they teach | the ward's, as the ward sits them |
| office_hours | the office-hour slots they booked or were booked into | the slots booked with them | the slots booked for the ward (by the guardian, or the ward's own while the guardian reads them) |

- No classmate, teacher or learner is named; a guardian's events carry the ward's name (the word
  `inst.calendar.item.ward_unnamed` when the guardian may not read it), and a ward's events have UIDs of their own made
  with a hash, never the ward's id.
- Each kind follows its own feature's switch: `schedule` (lessons, syllabus, releases), `school` (the school calendar).
- **Other features add their kinds** through a `CalendarSource` (src/features/integrations/application/calendar.ts): exam
  sittings (S1-ASM) and office-hour bookings (S1-OFF) plug in there when they land; a source of a kind outside
  `CALENDAR_KINDS` is always in the feed.
- S1-ASM's exams are the kind `exams` (ADR 087), behind the switch `exams`: the feed takes them from the use cases
  `examsOfLearner` (a learner's own scheduled exams with their sitting, or a ward's as a guardian reads them) and
  `examsTaughtBy` (the exams of the classes a teacher teaches) in src/features/assessment/application/exams.ts, each event
  titled "Exam: <title>" with its room and the length of the sitting, never which accommodations a sitting applies.
- S1-OFF's office-hour bookings are the kind `office_hours` (ADR 088), behind the switch `office`: the feed takes the
  confirmed bookings of the person and of each ward from `officeBookingsOf` (src/features/communication/application/
  office.ts), titled without anyone's name and placed in their room; the address of an outside video call stays in the
  app.
- Both kinds are in `CALENDAR_KINDS` (a feed holds them by default), and 049_calendar_feeds.sql sets the list a feed may
  hold on every run.
- The words (a step's day, "Opens:", "Due:", a ward's name, the kinds as categories, the calendar's name and description)
  are in the person's language (their notification preferences), from the reviewed catalogues of i18n/inst-calendar, as
  e-mails are (docs/i18n.md: a draft is never served); the school's, classes' and periods' names are the school's own.

### iCalendar (RFC 5545), one writer

- `src/features/integrations/domain/calendar/ics.ts` writes every iCalendar of the app (the feed, `class.export_ics`, the
  tutor's report calendar): CRLF lines folded at 75 octets without splitting a character, TEXT escaped (`\\`, `;`, `,`,
  new lines), times in UTC (`…Z`; no VTIMEZONE needed), all-day items as DATE with an exclusive DTEND, an instant (a due
  time, an opening) without DTEND, a DTSTAMP on each event, stable UIDs (`lesson.<meeting>@noema-academy`,
  `due.<assignment>@…`, `step.<class>.<roadmap>.<step>@…`), TRANSP:TRANSPARENT for what takes no time, NAME and
  REFRESH-INTERVAL (with X-WR-CALNAME and X-PUBLISHED-TTL for the apps that read those).
- `icsProblems` checks a text against those rules; the gate test runs every feed through it.

### The contract

- Port `CalendarFeedStore` (src/ports/calendar.ts) with memory and Postgres adapters and its contract
  (src/ports/contract/calendar.contract.ts).
- Operations (none over MCP: the address is a secret, and an agent or a service is refused with `not_a_person`):
  integ.connect_calendar, integ.get_feed_url, integ.disconnect_calendar. Events (ids, never the address):
  CalendarConnected, CalendarDisconnected. Every command is audited; a refusal is audited with its reason. Behind the
  tenant's switch `calendar` (off: refused with `switched_off`, the feeds answer 404 and stay).
- Erasure removes a person's feeds (006's erase step); a feed is not part of the export (a hash, a version and the kinds:
  nothing about the person, who reads it with integ.get_feed_url).

### Review round 1 (S2-16)

- **An independent check of the feed.** The gate validated the feed only with `icsProblems`, which lives beside the
  writer, so a misunderstanding both shared would pass. `tests/lib_rfc5545.js` is a strict checker written from RFC 5545's
  grammar alone (no iCalendar library is in the dependencies, and the app adds none for a test): CRLF and 75-octet lines,
  folds that never cut a UTF-8 character, content-line and parameter syntax, BEGIN/END pairs, PRODID and VERSION:2.0,
  each VEVENT's required and at-most-once properties, DATE and DATE-TIME values (VALUE=DATE, real days, TZID with its
  VTIMEZONE), DTEND after DTSTART, TEXT escapes, the enumerated values and unique UIDs. `tests/ics_feed.js` runs every
  feed through both, and shows the checker catching seven broken variants of a real feed.

## Consequences

- A person's calendar app follows their school day without the app knowing which calendar app it is.
- Whoever holds the address reads that person's calendar until it is reset: the screens say to keep it like a password.
- A feed can never show more than its person may read now: a lost enrolment, a guardian link ended or a switch turned
  off changes the next fetch.

## Phase-4 review, round 2 (2026-12-27)

- The client a limit counts is never the proxy in front of the API (review S1-R2-02). `NOEMA_PROXY_HOPS` says how many
  trusted proxies there are; when it is unset and a request came through a proxy, the API takes the entry the nearest proxy
  appended (one hop, the documented ingress) and logs `proxy_hops_unset_behind_proxy` once, and a production API logs
  `proxy_hops_unset` at start. Starting is not refused, as with the shared nonce key (docs/API_SERVER.md): the image sets
  production on staging too. An IPv6 client is counted by its /64.
- Beside the fetches per client, the feeds count addresses that are no feed, per client and from everyone. A client past its
  own misses is refused before any look-up; once everyone's misses are spent, only clients that missed are refused. A
  calendar app whose addresses are good never misses, so no client can lock the feeds for everyone.
