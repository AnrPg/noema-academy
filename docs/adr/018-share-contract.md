# ADR 018 · The share contract per enrolment

* **Status:** accepted (2026-12-22); built in phase 2 of docs/plan/INSTITUTIONS_PLAN.md, the decision is fixed now so that phase 1 does not close it off.
* **See:** the institutions architecture (https://claude.ai/artifact/LTrkdPGzLPcef1n17vtYhg), docs/plan/INSTITUTIONS_PLAN.md §12.2

## Context

The learning log belongs to the learner. An institution needs to see the learning of its courses, and nothing else.

## Decision

- An enrolment carries a **share contract**: which courses and Roadmaps, which kinds of events, raw or aggregated, from when
  to when, under which consent.
- The device filters its log by the contract and sends the matching events tagged with the enrolment; the server keeps
  them idempotently per event id. When the enrolment ends or consent is withdrawn, the stream stops and retention applies.
- What a teacher sees, the learner sees too: every teacher read model has a matching learner query.
- Personal derived records (evidence, hypotheses, metacognition) stay on the device outside the contract (decision Σ-Β,
  learning experience §13.2).

## Consequences

- Phase 1 shows the learner everything first (ADR 028); no hypothesis leaves the device without a contract.

## Implementation of invitations and enrolment (E1-INV, phase 2)

- An invitation (`cloud/sql/institutions/007_enrolment.sql`, `src/contracts/enrolment.ts`) lets people join a tenant with
  one role (teacher, staff, learner or guardian: never owner or admin), in a class when it names one (the class space
  comes with C4-SPACE), up to a number of uses (at most 500) and until a time (at most 90 days). It is shared as a link
  (`/#/join/<code>`), an 8-character code from 31 characters without look-alikes (no 0/O, 1/I/L), or a QR code the app
  draws from the link. A manager invites to any of those roles, a teacher invites learners; they see and revoke their
  own, a manager every one (`enrol.create_invitation`, `enrol.revoke_invitation`).
- Anyone signed in may look a code up (`enrol.get_invitation`): the tenant's name and kind, the role and whether it can
  still be used, nothing more. Accepting (`enrol.accept_invitation`) runs in `inst.accept_invitation`, since the person
  is not a member yet: in one transaction the membership (made, started again when it ended, or given the role when the
  person is a member already) and the enrolment. One enrolment per invitation and person: accepting again, also while
  another acceptance races it, answers the same enrolment and the same `InvitationAccepted` (its id is the enrolment's;
  the outbox writes an event id once). No learner is admitted before the tenant's owner signed the DPA, nor past the
  tenant's member limit (a membership that ended starts again only if there is room). An invited membership becomes
  active by accepting. Nobody joins while their erasure runs: the acceptance and the erasure's enrolment and identity
  steps take the same lock per tenant. A learner who says they are under the age of consent is marked so, and the answer asks for a
  guardian next (docs/adr/023).
- Codes cannot be guessed: 31^8 of them, the API's limit per caller, and at most 10 unknown codes per person in 15
  minutes. Every change and refusal is audited.
- Erasure (docs/adr/023) has an `enrolment` context: the person's enrolments go, the invitations they made stay under an
  id linked to nobody (others joined through them).
- Gates: `tests/invite_accept.js` and `tests/rls_isolation.py` (four acceptances at once in separate connections).

## Implementation of class spaces (C4-SPACE, phase 2)

- A class space (`cloud/sql/institutions/008_classroom.sql`, `src/contracts/classroom.ts`) belongs to one tenant (and to
  one unit, once a tenant has units). A manager or a teacher of the tenant makes one and is its first teacher. Its other
  teachers are those enrolled in it as teachers (an invitation that names the class) and its maker's co-teachers
  (relation `co_teacher`); its members are those and everyone else enrolled in it whose enrolment has not ended. The
  rule `inClass` of `src/contracts/authz.ts` (`inst.person_in_class`) says so to the generated policies, so a learner
  reads only the classes they are enrolled in, whatever the API is asked. A class's teachers see its enrolments.
- An invitation names a class only when the class is the tenant's and the person who invites teaches it or manages the
  tenant (`enrol.create_invitation`); someone who cannot see the class is told it does not exist.
- Its stream: posts by its teachers and the tenant's managers (text, at most 10 attachments: a pack, a Roadmap, a file
  of the class's vault folder, a web page; pinned or not). A post is never changed through the API; the stream gives it
  its place (`seq`), which is the cursor of `class.get_stream` (newest first, pinned posts on the first page).
- Its material: shared Roadmaps attached to it by id (`class.attach_roadmap`), once each; attaching again answers the
  same `ClassRoadmapAttached`. `class.get_space` lists them for every member, and each member's app adds them to its
  library through the shared-Roadmap path (the screens come with UI-2).
- Its vault folder is `classes/<tenant>/<class>`; the app keeps the class's files there (UI-2).
- Operations: `class.create_space`, `class.list_spaces`, `class.get_space`, `class.post`, `class.get_stream`,
  `class.attach_roadmap` (the three queries are served over MCP too). `class.list_spaces` and `class.get_space` are added
  to the plan's four: a member needs to find their classes and a class's material.
- Erasure: the `enrolment` context also anonymises what the person made in classes (the class, its posts, the Roadmaps
  they attached): the other members still learn from them.
- Nobody writes in a tenant's classes while their erasure is open: a write first calls `inst.class_write_allowed`, which
  takes the lock the erasure's enrolment and identity steps take, so the write either commits before the step (and is
  anonymised by it) or is refused. Once a tenant is switched off, only its managers read its classes (as authorize()
  decides). A post and an attachment name their class together with its tenant (a composite foreign key), so nothing of
  one tenant is filed under another's class.

## Implementation of the share contract (E1-SHARE, phase 2)

- A share contract (`cloud/sql/institutions/009_share.sql`, `src/contracts/share.ts`) belongs to one enrolment of a
  learner: which subjects (a subject and the subjects under it, `phys` covers `phys-s01` and `phys:mech`; a Roadmap's own
  events, which name no subject, are matched by the Roadmap's id), which kinds of
  events, raw or as daily totals, from when, and for how many days (none: until it ends). Its terms are set once, by the
  proposal, and never change: different terms are a new contract.
- Its five steps: a teacher of the enrolment's class or a manager of the tenant proposes (`learn.set_share_contract`,
  action `propose`); the learner sees it (`learn.get_share_contract`); the learner accepts, which needs their consent to
  `learning_data` in force, or declines; the device sends what it covers (`learn.share_events`); the learner, a teacher of
  the class or a manager ends it. Its time running out, the enrolment ending or the consent withdrawn stop it too: the
  state `active` needs all of them, and a withdrawn consent shows the contract as `paused` until it is given again.
- Kinds of events: only those of `SHAREABLE_TYPES`; personal derived records and the learner's own words
  (`NEVER_SHARED`: reflections, predictions, self-explanations, metacognition stages, reported error causes, settings,
  imports and the like) are never on offer, whatever the terms say.
- Filter at source: the device filters its log (`src/features/study/domain/share/filter.ts`) and sends only the events
  the contract covers, after the last one it looked at; with daily totals it sends one row per finished day, subject and
  type (a count and, for answers, how many were right), never a day still running, so a row never changes. The server
  checks every event again and refuses the whole call when one is not covered (`input.constraint`, rule
  `outside_contract`, audited); it keeps each event once per contract (by its id), so sending again changes nothing.
  A daily total carries whole counts only (no item; for answers how many were right, never more than the count), and is
  always the whole day counted again from the log: an event dated back to a day already sent sends that day's row again,
  and the server keeps the newer total. The device's place in the log is the last event looked at (stamp, then id), so
  events that share a stamp are never skipped, and a batch holds at most 500 events or rows.
- What the teacher sees, the learner sees: both read the same events (`learn.get_shared_events`, in time order, in pages)
  and the same totals per kind (`seen` of `learn.get_share_contract`). The generated policies let the learner, their
  guardian, the class's teachers and the tenant's managers read a contract, its events and its enrolment (a guardian sees
  their ward's enrolments, so they see the same state); only the learner sends their events, and nobody changes a raw
  event or deletes one by hand. A contract carries its enrolment's class, and an event its contract's enrolment, class
  and detail (checked by the database), so nothing is filed where other readers would see it.
- Portability: `enrol.portability_preview` counts what the server holds of the person's learning in a tenant (enrolments,
  contracts, shared events; the log itself stays on the device) and `enrol.export_my_learning` hands it over whole
  (`LearningExportRequested`, audited).
- Retention: shared events of a contract that ended are kept for the category `shared_learning` (default 365 days, 30 to
  1825) after its end (ended by someone, its time over or its enrolment ended, whichever came first), then the sweep
  deletes them. The export names each event's contract and enrolment. Erasure: the `enrolment` context deletes the person's contracts and
  the events they let through, and anonymises the contracts they proposed or ended for others.
- Nobody sends or changes a contract while their erasure is open (`ShareStore.writable`, the lock of class writes), and
  a batch holds its contract until it commits, so an end either waits for the batch or the batch sees the end.
- Events: `ShareContractChanged` once per change of status (its id names the contract and the status, so answering the
  same request again is the same event) and `LearningEventsShared` for a batch that kept something (its id is a hash of
  the batch). Both carry ids and counts only.
- The learner's screens (UI-2, `src/features/classroom/ui/inst-share.ts`): what they share, and each contract's terms
  shown in full before Accept or Decline, then what the class has seen. A class's invitations are joined at
  `#/inst/class/join/<code>`.
- The gate `tests/share_contract.js` runs 20 events of a log through the filter and the server: only the 7 the contract
  covers leave, and the server refuses each of the others; `tests/rls_isolation.py` proves the policies on PostgreSQL.
- Phase 2 review, round 1: a daily total replaces its row only when its stamp is not older than the row's, so a total
  the device's outbox delivers late never overwrites a newer one (S2-18); `030_review_fixes.sql` refuses the same from
  any other update, and an event id sent twice in one batch counts once. A batch is kept with one statement per detail,
  not one per event, and the preview counts the events from the contracts' totals instead of reading them (S2-16).
- `enrol.export_my_learning` answers in pages (S2-34): each page is the same document (the enrolments, the contracts
  and up to `limit` events, 500 by default and 2000 at most), the events run through the contracts in the order of
  their ids and each contract's in time order, and `next` is the cursor of the following page. Only the first page is
  audited and told (`LearningExportRequested`); every page's receipt names that one event, carried in the cursor. The
  learner's screen joins the pages' events into one file.
