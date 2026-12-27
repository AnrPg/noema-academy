# Data protection impact assessment

For each function of [TECHNICAL_FILE.md](TECHNICAL_FILE.md) that processes personal data, and for each institution before it
turns one on (GDPR art. 35; AI Act art. 27 for the fundamental-rights impact). §1–5 are the template an institution
fills in; §6 is the provider's assessment of phase 2, one section per task of [RISK_MAP.md](RISK_MAP.md) with personal data.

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
  paying guardian and the tenant's managers; they are never changed. An erasure keeps a client with money on record,
  anonymised, for the tax law's period (`tutor_ledger`), then the sweep deletes it with its books. No card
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
  A practice's settings (ADR 049): one row per tenant with no person's data (its clock, language, currency, lesson,
  notice, week and subjects); members read them, managers change them, and the audit log keeps who changed which fields.
  The dashboards (ADR 051): worked out when asked from the gradebook and the board, they store nothing and add no
  reader: a learner sees their own, a guardian their ward's, a class's teachers the class, a manager every class and
  the tenant. A number about fewer than five learners is left out, so a mean or a share never stands for one person.
  The pedagogy catalogue (ADR 055) is reference data about teaching, with no personal data; a proposed correction keeps
  its author's id and their text, read back only by the author, and its event carries ids only. No AI system is
  involved: the catalogue is imported by a deterministic tool and read as it is.

- Webhooks (ADR 034, P0-HOOK): a tenant's managers may send the tenant's events (ids only; none about a learner's
  learning) to endpoints of their own, signed; the tenant is the controller of what it receives. What was sent is kept
  for `webhook_deliveries` (default 30 days); an erasure deletes what names the person.

## 4. Measures and residual risk

- List the measures in force, the residual risk and the decision (go, go with conditions, no go). Sign-off by the DPO.

## 5. Fundamental-rights impact (AI Act art. 27, deployers)

- Affected groups, the specific harms, human oversight in the institution, complaint routes, and the monitoring plan.

## 6. The provider's assessment of phase 2

The provider's own assessment of each task of phase 2 that processes personal data ([RISK_MAP.md](RISK_MAP.md),
ADR 050), as a starting point for each institution's DPIA. Each section: the processing, the main risks, the measures,
the residual risk and the decision (go, go with conditions, no go). `tests/compliance_file.py` checks that each such task
has its section. A section of a task still in progress says what must hold before the gate closes
([GATE.md](GATE.md)).

**Overall:** go with conditions, the open items of GATE.md. The processing is necessary for teaching organised by the
institution; consent per purpose, share contracts, minimisation (ids only outside the records, no birth dates),
tenant isolation by row-level security, human oversight and the audit log bring the risks to medium or low. The owner
approved it on 2026-12-23; the gate closes once its open items are done.

### F1-DSP

- **Processing:** events with ids between contexts, the worker's inbox (ADR 013, 030).
- **Risks:** ids linking a person's acts across contexts. **Measures:** ids only, no names or content; per-tenant
  queues; events cleaned with their context's retention; an erasure leaves ids linked to nobody.
- **Residual:** low. **Decision:** go.

### P0-API

- **Processing:** sign-in (e-mail, name, Google id) and every call to a tenant's data.
- **Risks:** a policy error exposing one tenant to another; a stolen token. **Measures:** `authorize()` plus generated
  row-level security, proven by `tests/rls_isolation.py` and `tests/authz_matrix.js`; OAuth with PKCE; a person's own acts not served to agents over MCP.
- **Residual:** low. **Decision:** go.

### I1-TEN

- **Processing:** tenants and memberships with roles.
- **Risks:** a person kept in a tenant after leaving it. **Measures:** managers end memberships; erasure ends them; every
  change audited.
- **Residual:** low. **Decision:** go.

### P0-HOOK

- **Processing:** a tenant's events to its own endpoints, signed (ADR 034).
- **Risks:** data leaving to a system the provider does not control. **Measures:** ids only, no event about learning;
  only managers subscribe; deliveries kept 30 days by default, erased with the person; the tenant is the controller of
  what it receives.
- **Residual:** low. **Decision:** go.

### P0-WRK

- **Processing:** jobs naming who asked (exports, erasure steps, reminders).
- **Risks:** an export file lying around. **Measures:** exports belong to the person, deleted with an erasure and when
  they expire; jobs deleted by the platform step of an erasure.
- **Residual:** low. **Decision:** go.

### I1-AUTHZ

- **Processing:** roles, relations between people (`guardian_of`, `teacher_of`), grants, service principals.
- **Risks:** a wrong `guardian_of` shows a child's data to the wrong adult; a forgotten service principal keeps access.
- **Measures:** only managers make relations and grants; every grant and refusal audited; service principals have a
  sponsor and are disabled with the sponsor's erasure.
- **Residual:** medium (a manager's mistake). **Decision:** go; the institution checks guardians' identity offline.

### O1-ORG

- **Processing:** the tenant's practice settings and setup checklist; no personal data.
- **Risks:** none. **Measures:** members read, managers change from the revision they read; every change audited.
- **Residual:** low. **Decision:** go.

### P0-DEP

- **Processing:** the whole database in backups.
- **Risks:** a backup restoring erased data; a copy outside the controls. **Measures:** backups encrypted, in the EU,
  expiring within 35 days; after a restore, the erasures done since the backup are
  run again from their receipts.
- **Residual:** low once in place. **Decision:** go with conditions (GATE.md G8).

### X1-AUD

- **Processing:** who did what, as ids and reason codes, for years; oversight items and decisions.
- **Risks:** a long-lived record of a person's acts. **Measures:** no names or free text; read only by managers; after
  an erasure its ids are linked to nobody; hash chain against tampering.
  The chain's head is signed hourly with a key the database never sees, so even the database's owner cannot rewrite it
  unseen (ADR 023, review S1-09). Refusals by people outside the tenant are only counted, without entering its log, and
  the counts go after 90 days.
- **Residual:** low. **Decision:** go.

### E1-INV

- **Processing:** invitations by link, code or QR; enrolment on acceptance.
- **Risks:** a leaked link admits a stranger to a class of children. **Measures:** expiry and a number of uses,
  revocation, a class's capacity, refusal while the tenant has signed no DPA; every acceptance audited.
- **Residual:** medium. **Decision:** go: admitting learners requires the tenant's signature of the DPA version in
  force (`DPA_VERSION`; G6 done).

### I1-CONS

- **Processing:** consents per purpose and text version; under-age marks (no birth date); guardians' consent; the DPA.
- **Risks:** a child consenting alone; a wrong guardian; consent texts not understood. **Measures:** a learner marked
  under age cannot consent, only a guardian in `guardian_of` can; withdrawal stops processing from the next event on
  (`withConsent`); consents kept as proof, anonymised after erasure; the age per country (Greece 15).
- **Residual:** medium (an unmarked child consents alone; the institution marks). **Decision:** go with conditions: the
  five consent texts published in the learners' languages (GATE.md G4).

### M2-RET

- **Processing:** retention sweeps, erasure saga, export.
- **Risks:** a context missed by the erasure; deleting what the law requires to keep. **Measures:** one step per context
  with a receipt; minimum periods by law; new contexts must add their step (ADR 023).
- **Residual:** low. **Decision:** go: grades, class posts and an erased tutor client's books have their periods
  (`grades`, `class_posts`, `tutor_ledger`; G7 done).

### C4-SPACE

- **Processing:** a class's stream, material, Roadmaps; posts by members.
- **Risks:** a post naming a learner stays after their erasure. **Measures:** only members read; posts anonymised by
  author on erasure and deleted after `class_posts` (default 730 days).
- **Residual:** medium (free text). **Decision:** go; the institution's rules for posts apply.

### E1-SHARE

- **Processing:** learning events a learner accepted to share, raw or as daily totals (ADR 018).
- **Risks:** an institution profiling a learner beyond what they agreed. **Measures:** five-step contract the learner
  accepts; filtering on the device and again on the server; never reflections, predictions or self-explanations; the
  learner sees what the teacher sees; ending the contract stops the stream; `shared_learning` retention.
- **Residual:** low. **Decision:** go once the task is done (GATE.md G1).

### TH1-NOT

- **Processing:** notifications, e-mail addresses at sending time, push endpoints.
- **Risks:** a message revealing a learner's situation to someone reading the mailbox. **Measures:** no names or content
  in e-mails or pushes; quiet hours; each person chooses channels; Brevo receives only the address.
- **Residual:** low. **Decision:** go.

### A1-ASG

- **Processing:** assignments, submissions with files (photos, audio), rubrics, grades, comments, versions, groups,
  peer review, Claude's draft from a lesson.
- **Risks:** evaluation errors; a learner's face or voice in a file; peer reviews used to shame. **Measures:** grades
  worked out from the rubric by a teacher, every grade kept; files in a private bucket with 10-minute links, consent
  purpose `media`; peer review anonymous by default and never a grade; Claude's draft only through a person's publishing
  (`review`); no reason for an accommodation stored.
- **Residual:** medium. **Decision:** go.

### LX-CLASS

- **Processing:** the class picture from shared evidence; teachers' observations; counter-evidence; disagreement.
- **Risks:** labelling learners in front of their teacher; groups that stigmatise; observations as hidden judgements.
- **Measures:** only learners who share; the picture is never stored, a cell under 5 learners is never shown, each
  share has its 95 % interval (ADR 047); groups are proposals; a learner sees observations about them
  and may disagree; no ranking; high-risk sections Ξ22, Ξ23 of the technical file and the instructions for use.
- **Residual:** medium. **Decision:** go with conditions: Ξ22 is built; Ξ23 (observations, counter-evidence,
  disagreement) and its tests of what a learner sees are built before the gate closes (GATE.md G2).

### LX-PED

- **Processing:** a tenant's pedagogy bindings and policies; the automatic selector's preview of a plan; teachers'
  predictions for a class, compared with the class's shared answers.
- **Risks:** a selector that overrides a teacher unseen; a myth or an emotion inference presented as pedagogy;
  predictions used to judge a teacher. **Measures:** the teacher's choices are kept and checked on every answer
  (`teacherChoicesKept`), every rejection carries a reason code and is explained; myths and the law's rules are refused
  with a reason code; predictions are read by their teacher alone, compared only over at least 5 learners, never a
  grade (ADR 064).
- **Residual:** low. **Decision:** go.

### LX-QUAL

- **Processing:** counts per exercise and option from the answers learners share with their class (ADR 048).
- **Risks:** small counts identifying a learner. **Measures:** no row names a learner; an exercise with fewer than five
  learners is not kept; teachers read their class's, managers the tenant's; an erasure has the counts worked out again
  without the person; an agent's tag waits for approval.
- **Basis:** the basis of the sharing it reads, the learner's consent to `learning_data` (a share contract runs only
  while it is in force), not the consent purpose `research`: the counts serve the
  class's own exercises and never leave the tenant (ADR 048). `research` stays the purpose of any analysis that leaves
  the tenant. An exercise the analysis voided counts for nothing in its class's picture; it is not yet fed back into the
  evidence on the learner's device.
- **Residual:** low. **Decision:** go.

### T1-TUT

- **Processing:** clients (often children), a tutor's private notes, bookings, charges, payments, refunds, reports.
- **Risks:** notes about a child read by others; financial records erased that tax law requires; reports sent by mistake.
- **Measures:** notes read by the tutor alone; members see only that a tutor is busy; no card or bank details; ledger
  entries never changed; reports previewed and stale ones refused; reminders without names or times.
- **Residual:** medium. **Decision:** go: an erasure keeps an erased client's books, anonymised, for the tax law's
  period (`tutor_ledger`), and only the tutor and the managers read them (G7 done).

### A1-BOARD

- **Processing:** a view, read when asked from the assignments' tables, of pending work for the class's teachers and
  managers and the learner; for a guardian, their ward's assignment titles, due times and states (ADR 046).
- **Risks:** a guardian learns whether their ward is late. **Measures:** only through the `guardian_of` relation in an
  active membership; never the work; nothing stored, no audit or event.
- **Residual:** low. **Decision:** go.

### G1-BOOK

- **Processing:** grade entries, categories, scales, locked periods (ADR 045).
- **Risks:** a wrong final grade; a grade changed silently. **Measures:** entries never changed, a correction is a new
  entry with its reason; final grades worked out again each time, never stored; locked periods; read by the learner,
  their guardians, the class's teachers and managers.
- **Residual:** low. **Decision:** go.

### G1-DASH

- **Processing:** aggregates of grades and work per role.
- **Risks:** dashboards inviting ranking of learners or teachers. **Measures:** no ranking by default, never of teachers;
  every number shows where it comes from; readers only those who may read the records.
  A tile about fewer than five learners shows no number (`small_cell`). That rule is about display, not access: the
  tile's source gives the same reader every learner's record anyway, so it keeps a small group from being read off a
  dashboard at a glance, and protects nothing beyond that (ADR 051).
- **Residual:** low. **Decision:** go.

### PD2-AI

- **Processing:** Claude's draft of a lesson plan, kept as a draft plan marked with the call it came from (ADR 061).
- **Risks:** AI text reaching learners unchecked; a teacher approving without reading. **Measures:** only a person
  publishes, after the plan's check passes; Claude's publish is refused and audited; the draft stays marked after any
  edit; learners read a plan only once published; the event carries ids only.
- **Residual:** low. **Decision:** go.

### PD2-PLAN

- **Processing:** lesson plans and learning outcomes keep who made, changed and published them (ADR 060); the
  suggestions read the class picture's counts as its readers may.
- **Risks:** a plan published by an agent without a teacher; a suggestion taken as a decision. **Measures:** only a
  person publishes; suggestions are answered with `applied: false` and change nothing; a class's learners read a plan
  only once published; on erasure, who made or published it is anonymised.
- **Residual:** low. **Decision:** go.

### PD1-CAT

- **Processing:** a proposed correction to the pedagogy catalogue keeps who proposed it and their words (ADR 055).
- **Risks:** free text may hold more than a correction. **Measures:** at most 20 open proposals per person; the event
  carries ids only; a person decides each proposal; nothing is applied by itself.
- **Residual:** low. **Decision:** go.

### TD0-BASE

- **Processing:** a teacher's rehearsals and simulation runs, their moves and scores (ADR 062).
- **Risks:** practice turned into appraisal; a run read by a manager. **Measures:** row-level security with no manager
  rule; no operation takes another person; events carry ids only; practice is not audited; the per-tenant switch keeps
  the data; erasure and export cover the runs.
- **Residual:** low. **Decision:** go.

### LX-TDX

- **Processing:** a teacher's diagnoses of virtual learners, graded by four criteria, their diagnostic profile, and
  training suggestions from the class picture of their own classes (ADR 063).
- **Risks:** a teacher's weaknesses reaching a head teacher; a learner read off a suggestion. **Measures:** suggestions
  are worked out when asked and never stored; nobody but the teacher reads them or the profile; they carry counts of
  the k-anonymous picture only (no cell under five learners), never a learner, an exercise or a class; no event and no
  audit entry carries them (`tests/training_suggestions.js`).
- **Residual:** low. **Decision:** go.

### S1-HIER

- **Processing:** roles given to members in a school's units and who gave them; reservations of rooms and who made them;
  a class's co-teachers and assistants; who made or changed a unit, a calendar, the branding or a room (ADR 075, 076).
- **Risks:** a role reaching more learners than meant; a staff member's bookings read as a record of their days.
  **Measures:** a role holds in its unit and below only, also in row-level security; a learner is seen through a unit
  role only when enrolled in a class below it; nobody gives a role beyond what they hold; events carry ids only; on
  erasure a person's roles and class places are deleted and their name on everything else anonymised; the roles,
  bookings and class places are part of their export; the tenant's switch `school` hides it all.
- **Residual:** low. **Decision:** go.

### S1-ENR

- **Processing:** a family's application and its decision; the waitlist; every change of a learner's enrolment with its
  reason; the student record: details, accommodations, individual plan, guardians and their contacts (ADR 077).
- **Risks:** accommodations and plans often rest on health (art. 9 GDPR) and would harm the learner if read by people who
  do not need them; a family's application read by other families; a change of enrolment made without a reason.
  **Measures:** details, accommodations, plans, contacts and applications are sealed with AES-256-GCM under a key the
  database never sees, bound to their tenant, row and part; each part is shown only to the people its audience names
  (office, support, the class's teachers for what they must apply, the learner and guardians for their own); events carry
  ids only; every change needs a reason and an invalid one is refused in plain words; erasure deletes the person's
  parts and anonymises their name on the rest; all of it is part of their export; the tenant's switch `enrolment` hides
  it all.
- **Residual:** low. **Decision:** go.

### S1-LIB

- **Processing:** who made, sent, approved, returned (with a note) or published a library version, and who copied a
  course into a class for a term (ADR 078). No learner data: versions and copies hold plans, assignments, rubrics and
  Roadmaps only.
- **Risks:** learners' work or names travelling to another class or term with a copy; a teacher's returned versions read
  as a judgement of the teacher. **Measures:** bodies carry no learner field; copies are drafts for the whole class and
  record ids only; a draft or a returned version is seen by its maker and those who may approve in its unit only; events
  carry ids and counts; on erasure a person's name on items, versions and copies is anonymised; the tenant's switch
  `library` hides it all.
- **Residual:** low. **Decision:** go.

### S1-SSO

- **Processing:** whole rosters from a school's sources (names, school addresses, grades, classes, guardians), children
  included; accounts in Supabase Auth for the people they bring; children's sign-in cards; the school's sign-in
  connections and SCIM tokens (ADR 079).
- **Risks:** a wrong or hostile import adding or removing many people; a child's card guessed or seen; a school claiming
  another's domain; roster data leaking through events, logs or a teacher's screen.
  **Measures:** a preview before every change and an apply of exactly the plan seen; a sync that removes more than a
  tenth waits for a person; no import before the DPA is signed; a domain proved by DNS, one school's of all; five wrong
  codes lock a card, thirty wrong tries pause the class's page, a card is rotated in one step; QR secrets of 128 bits,
  SCIM tokens kept as hashes, outside secrets sealed; the map and the runs are the managers' alone, a teacher reads only
  the names on their own class's cards; events carry ids and counts; on erasure the person's cards and map entries go
  and open previews are discarded; the tenant's switch `sso` hides it all.
- **Residual:** low. **Decision:** go.

### D1-SYL

- **Processing:** a class's dated syllabus, the schedule on which its material opens, its weekly timetable and lessons:
  who dated, released or timetabled them and which teacher teaches when and where (ADR 080). No learner data.
- **Risks:** a teacher's week read beyond the school; material opening to learners before the teacher meant it.
  **Measures:** a class's members and the managers read its schedule, its teachers and the managers change it, in their
  own name; a release opens at the tenant's time and stays held back while the switch is off; events carry ids only; on
  erasure a person's name on all of it is anonymised; the tenant's switch `schedule` hides it all.
- **Residual:** low. **Decision:** go.

### S1-CLS

- **Processing:** a class's standing groups and why each was proposed; video links to outside apps; live lessons with
  the devices joined and the answers given; attendance per lesson and guardians' excuses (ADR 081).
- **Risks:** a learner judged by a proposed group; attendance or an excuse (which may name an illness) read by other
  families or staff who do not need it; a camera or voice brought in by a live lesson.
  **Measures:** a proposal is a preview with a reason code that only the teacher turns into groups; a learner reads their
  own attendance and a guardian their child's, without the class's other data; no camera, voice or recording, a video
  link only points to an outside app; events carry ids only; on erasure a learner's answers, devices, attendance and
  excuses are deleted and they leave every group; all of it is part of their export; the tenant's switch `lessons` hides
  it all.
- **Residual:** low. **Decision:** go.

### TH1-COMM

- **Processing:** a school's announcements and who they reached; one-to-one conversations between staff, learners and
  guardians, including learners under 18; the school's and each guardian's rules for them (ADR 082).
- **Risks:** an adult writing to a child unseen; a message reaching someone the school or a family did not want; an
  announcement read by people it was not for; conversations read by staff who are not in them.
  **Measures:** a message to a learner under 18 passes the strictest of the school's and every guardian's rules, and their
  guardians read the conversations with staff by default (each may opt out); the rule in force is shown with every
  conversation; only the two people of a conversation (and those guardians) read it, also in row-level security; an
  announcement is read by whoever may announce there and the people it reached, recipients are written only by whoever may
  send it; nothing that was written goes into an event, a notification or an e-mail; refusals are audited with their rule;
  the tenant's switch `comm` hides it all.
- **Residual:** low. **Decision:** go.

### L4-ICS

- **Processing:** a person's calendar feed: its version, the kinds it holds and when a calendar app last fetched it; on
  each fetch, what the person may read of their (and a guardian's, their ward's) lessons, syllabus days, openings, due
  times, exams, office-hour bookings and school calendar, written as iCalendar and kept nowhere (ADR 085).
- **Risks:** an address passed on or leaked lets someone follow a person's (or a child's) school day; a feed showing more
  than its person may read; the address leaking through logs, events or referrers.
  **Measures:** the token is an HMAC the server derives and never stores (the database keeps its SHA-256), 256 bits,
  compared in constant time; a reset or a disconnect stops it at once, and so does the person leaving the school or the
  switch `calendar`; the contents are worked out as the person under row-level security on every fetch; no classmate,
  grade or work is in it, a ward's events carry a hashed UID; the address is never in an event, the audit log or over MCP,
  and the answer is sent with no-referrer, noindex and private caching; fetches are rate-limited; erasure removes the
  feeds.
- **Residual:** low. **Decision:** go.

### S1-ASG

- **Processing:** the homework load of each learner across their classes against limits per unit; a short oral check of a
  learner's work: the reason it was asked, when and where, the teacher's notes and judgement after the talk, and the facts
  of how the work came together (ADR 086). Learners under 18 included.
- **Risks:** a learner labelled dishonest by a machine or without hearing them; notes about a child's work read by other
  families, other teachers or the family against the learner's interest; a learner's load across classes revealing what
  other classes set.
  **Measures:** no proctoring, camera, voice or AI detection; the outcome is the teacher's judgement with its reason,
  recorded only after the talk; the learner sees only when and where; nothing goes to the family; the checks of a class are
  read by its teachers, those who oversee its unit and the managers, also in row-level security; another class's work
  shows without its title, a year group only as counts; events carry ids only; closed checks go after the retention
  category `oral_checks` (365 days by default) and with the work they are about; on erasure a learner's checks are
  deleted, and they are part of their export; the switches `workload` and `oral_checks` hide it all.
- **Residual:** low. **Decision:** go.

### S1-ASM

- **Processing:** exams of a term and who sits them; the item bank; each learner's variant, minutes, room and the
  accommodations applied from their student record, with whether their result is comparable; the levels and notes of oral
  and practical sheets (ADR 087).
- **Risks:** an unfair exam (one learner's paper harder than another's); accommodations, which often rest on health, read by
  staff who do not need them or applied wrongly; a learner labelled by an accommodation; marks lost, changed, or shown
  before a person released them; surveillance passed off as exam integrity.
  **Measures:** every variant fills the same blueprint and the draw keeps their difficulties within a tolerance (refused
  otherwise, with a report a person reads); the applied accommodations are sealed with AES-256-GCM under the record's key
  ring and opened only for a teacher of the learner's class, support staff, a manager, the learner and their guardians; one
  that changes what is measured is applied only by a person's decision, and the result is then flagged not comparable,
  never hidden; the learner's sheet shows no marks until a person releases the results; marks keep the time they were
  given (offline marks reconcile, the latest wins); no proctoring, no camera, voice or emotion inference; agents may read
  the bank and the reports but change nothing; events carry ids only; erasure deletes the person's sittings and marks and
  anonymises their name on the rest; their sittings and marks are part of their export; the tenant's switch `exams` hides
  it all.
- **Residual:** low. **Decision:** go.

### S1-MARK

- **Processing:** learners' answers to a school's exams under anonymous codes, their marks (with who gave them, when, the
  rubric levels and the history of changes), results per item and in total, the release into the gradebook, appeals by
  learners or guardians and their decisions, and item analysis over the scripts (ADR 089).
- **Risks:** a marker biased by knowing whose paper it is; a mark changed without trace; results shown before a person
  released them, or to the wrong people; a learner identified through statistics of a small group; markers or teachers
  judged by their learners' results; an appeal decided by the person who gave the mark.
  **Measures:** the code ↔ learner link is in one table markers cannot read; the staff see names only after the reveal,
  an early one with a reason kept and audited; marks are insert-only (row-level security grants no update or delete),
  each change names the mark it replaces and why; final marks are locked; results reach learners and guardians only
  through a person's release (row-level security on the script's status); appeals are reviewed by someone who did not mark
  the answer where possible and a regrade keeps the original; item analysis shows nothing under five scripts and names no
  learner, marker or teacher; events carry ids and counts only; erasure deletes the learner's scripts, answers, marks and
  appeals and anonymises markers and reviewers on the rest; scripts, answers, marks and appeals are part of the learner's
  export; the tenant's switch `exams` hides it all.
- **Residual:** low. **Decision:** go.

### S1-OFF

- **Processing:** a member of the staff's office hours and the bookings of their slots by learners, guardians (for
  themselves or a ward) and staff, with their reminders; the staff's profiles, part by part, for the school, the families
  or anyone with a link (ADR 088).
- **Risks:** a child booked to meet an adult unseen by the family; a booking read by people who are not in it; a profile
  showing a private address or phone number, or more than its person chose, to the public; the call's link reaching
  strangers.
  **Measures:** a booking passes the strictest of the school's and every guardian's rules for conversations, and a learner
  under 18's bookings are read by their guardians by default (each may opt out); only the people of a booking, the
  managers and those guardians read it, also in row-level security; a profile is off by default but the name and the role
  for the school, an e-mail address or phone number shows only when switched on, a public link shows only the parts made
  public and never a room's or a call's link; notes and links never go into an event, a notification or an e-mail; refusals
  are audited with their rule; the tenant's switch `office` hides it all.
- **Residual:** low. **Decision:** go.

### LX-EXAM

- **Processing:** each learner's diagnosis after an exam's scores are final: per learning outcome the points on their own
  and with support apart, the state reached, the misconceptions the distractors chosen point to, the rubric's criteria at
  their top and low levels, the next step; drafts for the exam's staff, approved reports for the learner and their
  guardians (ADR 090).
- **Risks:** profiling a minor's learning from one exam; a misconception read from a slip; a report reaching a family
  unchecked; supported performance or an accommodation counted against a learner; a diagnosis drifting from the marks it
  reads; data kept beyond its use.
  **Measures:** a strict check that the scores are final (S1-MARK's release by a person) before anything is worked out or
  read; read-only access to the results (the port has no write); one wrong option is only a weak sign and two isomorph
  families are needed for a next step; supported performance is shown apart and never decides a state, and an
  accommodation's reason is never shown; every report is a draft only the exam's staff read until a person approves it
  (row-level security lets the learner and guardians read approved ones only); an agent approves nothing; a regrade makes
  the diagnosis stale and withdraws a changed approval; the learner model takes only independent evidence and only
  through the learner's own share contract; events carry ids only; erasure deletes the learner's diagnoses and anonymises
  the staff's names; their diagnoses are part of their export; the tenant's switch `exam_diagnosis` hides it all.
- **Residual:** low. **Decision:** go.

### S1-GRD

- **Processing:** early warnings worked out from a learner's attendance, work and grades, and the staff's reviews of them;
  progress reports for families; normalisation runs and adjusted grades; each learner's portfolio and the staff's comments
  (ADR 091).
- **Risks:** profiling a learner as "at risk" in front of them, their family or other staff; a report or an AI's wording
  reaching a family unchecked; a grade changed by an opaque model or lost; teachers judged by their learners' results;
  portfolio pieces shown to more people than the learner chose.
  **Measures:** warnings are worked out on request, never stored, read only by the class's staff and never by the learner,
  the family or an agent, each with its reasons and the school's thresholds, and a person decides; no emotion inference,
  no camera or voice; an AI's draft of a report is marked, and only a person approves and sends it to the learner and the
  guardians who receive reports; a sent report never changes; normalisation keeps raw grades apart and unchanged, needs
  groups of at least 5, is previewed, recorded and undoable and run only by whom the school's rules allow; no view ranks
  teachers; each portfolio piece is read only by whom its learner chose; events carry ids only and the audit codes only;
  erasure deletes the learner's reviews, reports, adjusted marks and portfolio and anonymises names elsewhere; reports,
  adjusted marks and the portfolio are part of the export; each part has its tenant's switch.
- **Residual:** medium (a human reviewer may still over-trust a warning or an IRT result; the instructions for use say
  what each does not know). **Decision:** go.

### U1-LTI

- **Processing:** LTI 1.3 launches from a school's learning platform (the platform's user id linked to a person, the
  launch's name, address, roles and course kept for 10 minutes, the course linked to a class, enrolment with the mapped
  role); deep-linking responses; the outbox of scores sent to the platform's gradebook; the course roster read on request
  (ADR 092).
- **Risks:** a forged, altered or replayed launch signing someone in; login CSRF; a platform taking over an account by
  naming its address; a role raised to manager; grades sent to the wrong person or course, or without the teacher's say;
  tokens or keys leaking.
  **Measures:** the id_token's RS256 signature is checked against the platform's JWKS and every claim the 1EdTech
  certification checks (issuer, audience, azp, deployment, nonce, times, message type, version, roles, user, resource
  link); a nonce is used once; the login's state is signed by the tool's key and bound to the browser by a cookie; an
  address is trusted only on a domain the school proved, otherwise the account gets an address of its own; even on that
  domain, an address stands only for an account made by a launch of this tenant or one that signs in only through the
  tenant's own SSO — never for an account with a password or another sign-in, whose person gets the tenant's own account
  instead (phase-5 review S1-13: a platform's issuer and keys are whatever its registrar typed); only an owner registers
  a platform and the other owners are notified; launch roles
  map to teacher or learner only; launches act for the owner who registered the platform, under row-level security;
  scores leave only on a teacher's request, only for learners linked to that platform, through an outbox that retries;
  the tool's keys are a secret of the deployment, the session travels in the URL fragment, the launch page sends
  no-store and no-referrer; events carry ids and counts only, the audit codes only; erasure deletes a person's links,
  launches and queued scores; their links are part of the export; the switch `lti` turns it all off.
- **Residual:** low (a browser that blocks third-party cookies cannot launch in an iframe and is told to open a new
  window). **Decision:** go.

### U1-PROG

- **Processing:** the course catalogue with ECTS credits and prerequisites, programmes of study and a learner's
  admissions to them, classes offered as sections, registration in a window with a term's ECTS limit, the waitlist of a
  full section, dropping a section, and a learner's progress (courses completed, ECTS earned) read from their enrolments
  (ADR 093); the CASE 1.1 import of outcome frameworks, which holds no person (ADR 094).
- **Risks:** a learner registered by someone without the right, or refused without knowing why; two learners given the
  last seat; a learner's progress read by staff with no business with it; registration opening by accident.
  **Measures:** a learner registers themself, the office or a role allowing `enrolment.manage` in the unit registers
  others, a teacher no one; every failed rule is told; the seat is taken under the section's row lock; progress is read
  as the row rules of enrolments allow (the learner, their guardians and teachers, the office); no window set means
  closed; events carry ids only; on erasure a person's admissions go and their name on what they wrote is anonymised,
  their admissions are part of their export; the switch `programmes` turns it all off.
- **Residual:** low. **Decision:** go.

### U1-GRAD

- **Processing:** a programme's graduation rule kept as data in versions bound to intake years, a learner's degree audit
  and what-if worked out from their programmes, completed courses and grades, saved what-if scenarios, and transcripts:
  a snapshot of the record signed with the institution's key and printed as PDF (ADR 101, 102).
- **Risks:** a learner told wrongly that they graduate or not; a rule change applied to learners admitted under an older
  one; grades shown to someone with no business with them through an audit or a transcript; a forged or altered
  transcript; a signing key leaking.
  **Measures:** the evaluator is pure and deterministic and what it says is missing is exactly what keeps a rule from
  being met (tested on random trees); each learner is bound to the version of their intake year and a version is never
  changed nor published over a bound year; an audit is read by the learner, their guardians and the managers only (the
  same people who read grades); what-if writes nothing; a transcript is signed (Ed25519) over the digest of its snapshot
  and its PDF is made again byte for byte from what was kept, so an altered one is found; the keys are a secret of the
  deployment, never in the repository, a tenant may have its own; events carry ids only; on erasure a person's scenarios
  and transcripts go and their name on what they wrote is anonymised; the switch `graduation` turns it all off.
- **Residual:** low. **Decision:** go.

### C1-CRED

- **Processing:** certificates (PDF with a QR code) and verifiable credentials (Open Badges 3.0, VC 2.0, an EDC mapping)
  issued to learners, micro-credentials awarded from evidence of learning outcomes, offers to a learner's wallet (OID4VCI
  1.0), revocation through a public status list and a public check page (ADR 104, 105).
- **Risks:** a forged or altered credential; a revoked one still taken as valid; a learner's data shown to a stranger who
  checks a code; a holder tracked across verifiers through the status list; a wallet offer taken by someone else; grades
  read through the evidence of a micro-credential by someone with no business with them; a signing key leaking.
  **Measures:** every credential is signed (Ed25519, eddsa-jcs-2022 and VC-JWT) and checked again on each public check;
  the status list is signed, made at most once a minute and valid five minutes, so a revocation is seen within five
  minutes; the public answer gives the status, the institution, what it is for, the dates and only the holder's initials,
  and strangers read only through narrow database functions; a place in the status list is drawn at random from 131,072
  and never given twice; an offer's code (256 bits) and six-digit transaction code are kept only as digests, live ten
  minutes, are used once and end after five wrong transaction codes, and the credential is bound to the wallet's key
  proven with a fresh nonce; evidence is read with the caller's rights, so only those who read grades see it; a
  revocation is final and the holder is told; the keys are a secret of the deployment, never in the repository; events
  carry ids only; on erasure a person's credentials are revoked and emptied; the switch `credentials` turns issuing off
  while what was issued stays checkable.
- **Residual:** low. **Decision:** go.

### U1-QA

- **Processing:** a programme's quality-assurance pack for an accreditation agency, made from the school's reports,
  programmes, registrations, grades and graduation (ADR 106), kept as an export receipt with the pack's checksums.
- **Risks:** a learner recognised in a small cohort or by difference between fields; a teacher ranked through the pack;
  the pack read by someone with no business with it. **Measures:** fields about fewer than five learners are suppressed
  and marked; teachers only as a count; only managers make or read packs; the pack holds aggregates only, never a name.
- **Residual:** low. **Decision:** go.

### S1-REP

- **Processing:** the school's reports per unit and term (attendance, results, homework load, exam calendar), the staff's
  workload sheet, the anonymous course evaluation (questionnaires, who answered, the answers, the free text and its review)
  and the exports of reports and of grades as OneRoster results, with their receipts (ADR 095).
- **Risks:** a learner re-identified from a small cell, by difference between rows or between pools of evaluations; an
  answer linked to its learner through a key, a time or the order of rows; free text naming or hurting someone reaching the
  teacher, or summarised by an AI unseen; teachers ranked by their workload or their learners' results; exports carrying
  more than they need or leaving without trace.
  **Measures:** every number about learners stands on at least 5 (complementary suppression, merged bins); a learner's
  answer is kept under a random id with no person or time and returned without ids in a random order, the ledger of who
  answered is not joinable and is read by the learner alone; results show only once closed with at least 5 answers, and a
  pool counts only evaluations shown on their own; free text goes to a person who does not teach the course and only what
  they approve reaches the teachers, never an agent; the workload is a fact sheet by person, never ranked; exports carry
  aggregates (reports) or ids and scores (OneRoster, no names, e-mails or comments), are audited with a receipt (sha-256,
  rows) and never keep their content; events carry ids only; on erasure a learner's line in the ledger and a person's name
  elsewhere go (the answers, holding no name, stay); each part has its tenant's switch.
- **Residual:** low to medium (free text may still identify its writer to the reviewer; the reviewer is told to reject
  it). **Decision:** go.

### LX-INST

- **Processing:** the school's learning aggregates per unit and learning outcome: coverage (how many classes have it in
  their syllabus, plan, teach, assign and examine it) and results (how many learners mastered, are developing or have not
  yet reached it, week by week), worked out daily by the worker from the learners' shared answers and person-approved exam
  diagnoses (ADR 096).
- **Risks:** re-identifying a learner in a small group or by subtracting overlapping units; judging or ranking a teacher by
  their learners' results; reading a class's results on their own; an aggregate read beyond the consent a learner gave.
  **Measures:** only answers a learner shares through their own share contract and only diagnoses a person approved are
  read; at least five learners in every cell shown, enforced by the database too; a unit of one teacher is held back; a
  unit that differs from a unit shown by one to four learners is held back (differencing) and the trend keeps one fixed
  cohort; a class unit has coverage only; no learner's or teacher's id is stored or shown; managers and holders of
  `learning.overview` read it, within their unit; the worker's functions refuse a person; refusals are audited; a
  learner's erasure asks for the next run, which drops them; the tenant's switch `programme_learning` hides it all.
- **Residual:** low. **Decision:** go.

### S1-LRS

- **Processing:** statements about a learner's hand-ins, attendance and grades sent to the school's own learning record
  store and the record of their sending; wellbeing alerts worked out from the times of hand-ins and the marks of
  attendance, their reviews, notes and invitations to talk (ADR 097).
- **Risks:** learning data of minors leaving for a third party with names, without a basis or after the school stopped;
  the LRS's secrets read back; a minor profiled by a pattern; an alert read by staff with no business with it, or reaching
  the learner, the family or the teachers unchecked; signals that infer emotions or read private messages.
  **Measures:** the LRS is the school's own, configured by its managers; key and secret sealed and never shown back; a
  learner is a pseudonym of the school by default (rotatable), the roster's id only when chosen; a basis of consent sends
  only learners with consent given, an erasure under way stops them; statements carry ids only; pausing stops all
  sending, removal deletes the secrets; the record keeps no statement and is deleted after 30 days by default. Alerts:
  explainable signals from times and attendance only, no emotion inference, no camera or voice, no content; read and
  written only by the counsellor and the wellbeing alert reviewer of the learner's units, enforced by the database; a
  draft until a person reviews it, agents never review or route; an invitation to talk carries no signal; events carry
  ids only and the audit codes only; deleted 90 days after the last change by default and on the learner's erasure; each
  part has its tenant's switch.
- **Residual:** medium (a reviewer may still over-read a pattern; the instructions for use say what a signal does not
  know). **Decision:** go.

### TD1-SIM

- **Processing:** a teacher's reflections after their lessons (two taps, the plan's terms, a private note), insights that
  set the plans' pedagogy terms against the class's shared answers afterwards, and the advisor's one suggestion a week,
  kept with its evidence ids, version, decision and outcome (ADR 099).
- **Risks:** a teacher's reflections, notes or weaknesses reaching a head teacher; an indication read as proof; a learner
  read off a small class; the advisor turning into a grade of the teacher. **Measures:** row-level security gives both
  tables to the teacher alone, with no manager rule; no operation takes another person; the note reaches no event, audit
  entry or log; insights are worked out when asked, never stored, with no cell under five learners, each with its sample,
  its 95 % interval and "an indication, not a cause", held back with the reason when too small; the advisor's records keep
  the teacher's own record ids, never a learner's, and no score, grade or rank; erasure deletes and the export carries
  both tables; the tenant's switch keeps the data (`tests/advisor_proposals.js`).
- **Residual:** low. **Decision:** go.
