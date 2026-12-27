# Records of processing activities (GDPR art. 30)

Status: **living document** (docs/adr/050). Kept by the provider of Noema Academy (the owner of noema-academy): part A as a
controller (art. 30(1)), for the people who use the app on their own; part B as a processor (art. 30(2)), for every
institution (tenant) that signed the [DPA](DPA.md). The [risk map](RISK_MAP.md) names, for each task of phase 2, the
records its processing belongs to; `tests/compliance_file.py` checks that each such record exists here, and that every
retention category (`RETENTION_CATEGORIES`, src/contracts/retention.ts) and every consent purpose (`CONSENT_PURPOSES`,
src/contracts/consent.ts) is named below. A change that adds either updates this file.

## Common particulars

- **Controller (part A) and processor (part B):** the provider of Noema Academy, a natural person established in
  Greece, whose name, postal address and contact for data protection are on the copy of the DPA an institution signs
  (kept out of this public repository). No representative (art. 27) is needed. No data protection officer is designated:
  art. 37 does not require one (the owner's decision, 2026-12-23).
- **Where the data are:** the provider's self-hosted Supabase (PostgreSQL, Auth, Storage) and noema-api / noema-worker
  in the provider's Kubernetes cluster at Hetzner in Falkenstein, Germany (ADR 014, 017). Learners' study data of part A also stay on
  their devices.
- **Sub-processors and recipients:** [DPA.md](DPA.md) Annex 3. No transfer outside the EU/EEA is made by the provider;
  Google sign-in (ADR 031) and the browsers' push services are chosen by the person.
- **Security measures (art. 32):** [DPA.md](DPA.md) Annex 2.
- **Erasure:** the saga of ADR 023 (one step per context, a receipt); the sweep deletes by the periods below.

## A. As controller

### C1 · Accounts and sign-in

- **Purpose:** let a person sign in and keep their account. **Basis:** contract (art. 6(1)(b)).
- **Subjects and data:** users; e-mail address, display name, Google account id, sign-in times, tokens.
- **Recipients:** Google (sign-in, chosen by the person). **Retention:** while the account exists; deleted with it.

### C2 · Self-study and its sync

- **Purpose:** the learner's own subjects, packs, progress and settings on their devices, synced through their account
  (docs/SYNC.md). **Basis:** contract.
- **Subjects and data:** learners; study packs, the learning log (noema.events/v1), decision records of the agents,
  settings. Decision records stay on the device (ADR 024).
- **Recipients:** none. A tutor chat goes to the AI provider whose key the learner put in Settings (their own choice and
  account, not the provider's sub-processor). **Retention:** while the account exists.

### C3 · Social features, the vault and messages

- **Purpose:** buddies, study groups, direct messages and the file vault (docs/SOCIAL.md, docs/VAULT.md). **Basis:**
  contract.
- **Subjects and data:** users; profiles they publish, messages (readable by the server), files they upload.
- **Recipients:** the people the user shares with. **Retention:** while the account exists, or until deleted.

### C4 · Operations and security

- **Purpose:** keep the service running and secure (F3-OBS). **Basis:** legitimate interest (art. 6(1)(f)).
- **Subjects and data:** none by design: telemetry holds no personal data (ADR 022); the access logs of the cluster's
  ingress may hold IP addresses, for the period set in GATE.md item G8.
- **Recipients:** Grafana Cloud (telemetry). **Retention:** the telemetry plan of the owner's account (G8).

### C5 · Corrections to the pedagogy catalogue

- **Purpose:** improve the pedagogy catalogue from its readers' proposals (PD1-CAT, ADR 055). **Basis:** legitimate
  interest (art. 6(1)(f)).
- **Subjects and data:** the person who proposes a correction: their id and the words of the proposal.
- **Recipients:** none outside the provider. **Retention:** until the proposal is decided, then with the person's account.

## B. As processor, for each institution

The controller is the institution (the tenant) that signed the DPA; the categories of processing below are carried out
on its behalf and only on its instructions (art. 28(3)(a)). Consents per purpose (`learning_data`, `ai_features`,
`communications`, `media`, `research`) are collected for the institution where its lawful basis is consent; a public
school relies on public task (art. 6(1)(e)) and uses consent where the law asks for it.

### P1 · Tenancy, membership and access

- **Tasks:** I1-TEN, I1-AUTHZ, O1-ORG, P0-API, P0-DEP.
- **Subjects and data:** the institution's staff, learners, guardians; memberships, roles, relations
  (`guardian_of`, `teacher_of`, `co_teacher`), grants, service principals.
- **Retention:** while the membership lasts; relations and grants a manager made stay anonymised as proof after their
  erasure.

### P2 · Invitations and enrolment

- **Tasks:** E1-INV.
- **Subjects and data:** invited people; invitations (link, code, QR), who invited, enrolments in classes.
- **Retention:** while the enrolment lasts; invitations stay anonymised after their maker's erasure.

### P3 · Consent, age of consent and the DPA

- **Tasks:** I1-CONS.
- **Subjects and data:** learners, children among them, and guardians; consents per purpose and text version, under-age
  marks (no birth date), guardian requests, the DPA's signature (signer's name and role).
- **Retention:** `withdrawn_consents` (default 1825 days), `guardian_requests` (default 365 days); consents in force
  while the membership lasts.

### P4 · Audit log and human oversight

- **Tasks:** X1-AUD.
- **Subjects and data:** every member; actions as ids and reason codes, oversight items and their decisions.
- **Retention:** `audit_log` (default 3650 days, at least 183: AI Act art. 19, 26(6)), `oversight_items` (default 730
  days).

### P5 · Retention, erasure and export

- **Tasks:** M2-RET.
- **Subjects and data:** the person whose data are erased or exported; requests, steps, receipts (ids and counts),
  export files.
- **Retention:** `erasure_receipts` (default 3650 days); an export file until it is downloaded or expires.

### P6 · Class spaces

- **Tasks:** C4-SPACE.
- **Subjects and data:** class members; posts, material, attached Roadmaps.
- **Retention:** `class_posts` (default 730 days); the space and its material while it exists; posts stay anonymised
  after their author's erasure.

### P7 · Shared learning data

- **Tasks:** E1-SHARE.
- **Subjects and data:** learners who accepted a share contract; the kinds of learning events it names, raw or as daily
  totals, for the subjects and days it names.
- **Retention:** `shared_learning` (default 365 days after the contract ends).

### P8 · Assignments, submissions and feedback

- **Tasks:** A1-ASG.
- **Subjects and data:** learners and teachers; assignments, variants and extensions (never their reason), submissions
  with files (photos, audio, video under consent purpose `media`), rubrics, grades, comments, versions, groups, peer
  reviews.
- **Retention:** `submissions` (default 730 days); grades and comments go with their submission.

### P9 · Gradebook, dashboards and the pending-work board

- **Tasks:** G1-BOOK, G1-DASH, A1-BOARD.
- **Subjects and data:** learners and teachers; grade entries, categories, scales, locked periods; aggregates derived
  from them.
- **Retention:** `grades` (default 3650 days from the day a grade was taken, up to 50 years as school law asks);
  deleted with the learner's erasure, which keeps who recorded the rest, anonymised.

### P10 · Class picture, observations and disagreement

- **Tasks:** LX-CLASS.
- **Subjects and data:** learners who share; derived mastery states and hypotheses, teachers' observations,
  counter-evidence, disagreements.
- **Retention:** with the shared learning data (`shared_learning`).

### P11 · Content quality

- **Tasks:** LX-QUAL.
- **Subjects and data:** answers of learners who share, read to count per item; the result is per item, not per person
  (consent purpose `research` where the institution relies on consent).
  The analysis rests on the basis of the sharing it reads, the learner's consent to `learning_data` (a share contract
  runs only while it is in force), not on `research`: its counts serve the class's own exercises and never leave
  the tenant (ADR 048); `research` is the purpose for an analysis that leaves the tenant, and none does today.
- **Retention:** counts are anonymous and kept with the content.

### P12 · Private tutoring

- **Tasks:** T1-TUT.
- **Subjects and data:** tutors, clients (often children), paying guardians; notes, availability, bookings, charges,
  packages, payments and refunds (no card or bank details), progress reports, reminders, calendar files.
- **Retention:** while the client exists. After an erasure, a client with charges, payments or packages stays,
  anonymised, for `tutor_ledger` (default 2190 days from its newest entry, at least five years: tax law); its notes,
  reports and uncharged bookings go at once.

### P13 · Notifications

- **Tasks:** TH1-NOT.
- **Subjects and data:** members; notification ids, preferences, quiet hours, push endpoints, the e-mail address read
  at sending time.
- **Recipients:** Brevo (e-mail), the person's browser push service. **Retention:** `notifications` (default 180 days).

### P14 · Webhooks

- **Tasks:** P0-HOOK.
- **Subjects and data:** ids of members in the tenant's events.
- **Recipients:** endpoints the institution chose (it is their controller). **Retention:** `webhook_deliveries`
  (default 30 days).

### P15 · Events and jobs

- **Tasks:** F1-DSP, P0-WRK.
- **Subjects and data:** ids in events, inbox entries and jobs.
- **Retention:** until dispatched or finished, then with their context.

### P16 · Lesson plans and learning outcomes

- **Tasks:** PD2-PLAN, PD2-AI.
- **Subjects and data:** teachers and managers: who made, changed and published a lesson plan, an outcome, a framework
  or a map; plans name items and outcomes, never learners.
- **Retention:** with the tenant; on a person's erasure, who made or published them is anonymised.

### P17 · Teacher training

- **Tasks:** TD0-BASE, LX-TDX, TD1-SIM (reflection and the advisor, ADR 099).
- **Purpose:** let a teacher rehearse lessons and practise teaching and diagnosis in simulations, privately (ADR 062,
  063). **Basis:** the institution's legitimate interest in its staff's training, offered and not required.
- **Subjects and data:** the institution's teachers, owners and admins who train; their rehearsals (a title, catalogue
  terms), runs (scenario, seed, moves, scores) and the switch's setter. The suggestions read counts of the class
  picture (P10) of the teacher's own classes and are not stored.
  Their reflections after a lesson (two taps, the plan's catalogue terms and subject, an optional private note of at most
  500 characters) and the advisor's one suggestion a week (a pattern, a catalogue term and its axis, a scenario, the
  evidence size and the ids of their own records it rests on, the rules' version, the decision record and, once due,
  whether they took it up). The insights are worked out from the class picture's shared answers when asked, k-anonymous,
  and are not stored.
- **Recipients:** the teacher alone; no manager, no head teacher. **Retention:** while the person is a member; erased with
  the person (erasure context `enrolment`), carried in their export.

### P18 · Pedagogy policy and teacher predictions

- **Tasks:** LX-PED.
- **Subjects and data:** staff who save a binding or publish a policy (their id); teachers' predictions for a class
  (subject or exercise, basis points, from when), compared with the class's shared answers each time, never stored.
- **Retention:** a policy is kept while its tenant exists; after an erasure its author stays anonymised. A teacher's
  predictions go with the teacher's erasure and are part of their export.

### P19 · A school's structure, rooms and class staff

- **Tasks:** S1-HIER.
- **Subjects and data:** members: the roles given to them in a unit (by whom, when, until when), their reservations of
  rooms (when, a title, a class), their place as a co-teacher or assistant of a class; who made or changed a unit, a
  role, a calendar, the branding or a room.
- **Retention:** with the tenant; on a person's erasure their unit roles and class places are deleted and their name on
  the rest is anonymised; their roles, reservations and class places are part of their export.

### P20 · Applications, the enrolment lifecycle and the student record

- **Tasks:** S1-ENR.
- **Subjects and data:** applicants and their families: the application (the child's name and birth date, the family's
  name and contact, a note), its decision and reason, the place on the waitlist; learners: every change of their
  enrolment (from, to, why, who, when), the student record's details, accommodations (special-category data when they
  rest on health), individual plan and guardians with their contacts; who made or changed any of it.
- **Retention:** with the tenant; an application closes with its decision and is kept with the learner's enrolment
  history. On a person's erasure their applications, record parts, accommodations, plans and guardian links are deleted
  and their name on the rest is anonymised; all of it is part of their export.
  Since phase-4 review S1-08, an application declined or lapsed goes after the retention category `applications` (365
  days by default, 90 to 1825, from the decision).

### P21 · The institution's library and course copies

- **Tasks:** S1-LIB.
- **Subjects and data:** staff: who made a library item or a version, who sent, approved, returned (with a note) or
  published it, who copied a course into a class for a term. No learner data: a version holds the body of a plan, an
  assignment with its rubric, a Roadmap or a course — never a class's learners, their work, grades or anything about
  them — and a course copy carries none (ADR 078).
- **Retention:** with the tenant; on a person's erasure their name on items, versions and copies is anonymised; they are
  staff work, not part of a person's export.

### P22 · A school's sign-in and rosters

- **Tasks:** S1-SSO.
- **Subjects and data:** members, children included: the records a school's sources give (the source's id, given and
  family name, school e-mail address, grade, role, classes, guardians), kept in the ExternalIdMap with the values last
  applied; each import's planned changes; a child's sign-in card (a picture code, a QR secret, its version, wrong tries
  and lock); a class's sign-in page; who configured a sign-in connection, issued a SCIM token, connected a source, ran or
  applied an import, or issued and printed cards.
- **Retention:** with the tenant; an import's whole roster only until it is applied or discarded (a week at most); on a
  person's erasure their cards, map entries and the planned changes about them are deleted, open previews are discarded
  and their name on the rest is anonymised; their cards (without the code or the secret) and map entries are part of
  their export.
  Since phase-4 review S1-08, a run that no longer waits (with its changes) and a map entry the source removed go after
  the retention category `roster_runs` (90 days by default, 30 to 365); a child's card goes 30 days after its membership
  ended.
  Since phase-4 review S1-06, a person whose data is erased or whose membership a manager ended leaves in each source only
  the SHA-256 of their external id, kept so that no import brings them back by itself, until a manager readmits them.
  Since phase-4 review S1-19, a child's sign-in also keeps, per class and per card, a count of each client's wrong tries
  under a hash of the client's address (never the address), deleted once its ten-minute window and wait are over, when a
  teacher unlocks the card, or with the card.
  Since phase-4 review S1-R2-06, the sources keep nothing of such a person: the tenant keeps a suppression list instead,
  with no id, name or address, only HMAC-SHA-256 keys of their addresses and of each source's id for them under the
  tenant's own random salt (pseudonymous data, the salt never leaving the database), so that no source, one connected
  later included, brings them back by itself. A key goes 180 days after a source last listed the person, when a manager
  readmits them, or with the tenant; the list is not part of a person's export, since nothing in it can be found by
  their account.

### P23 · A class's schedule: the dated syllabus, releases and the timetable

- **Tasks:** D1-SYL.
- **Subjects and data:** staff: who dated a class's syllabus, who scheduled or held back a release of material, who set a
  class's timetable, which teacher teaches which lesson when and in which room, who cancelled a lesson. No learner data:
  the syllabus, releases and timetable belong to the class, and a learner only reads them (ADR 080).
- **Retention:** with the class; on a person's erasure their name on the syllabus, releases, timetable and lessons is
  anonymised and the rows stay for the class; they are staff work, not part of a person's export.

### P24 · A class at work: groups, video links, live lessons, attendance

- **Tasks:** S1-CLS.
- **Subjects and data:** class members: the standing groups they are in and why the app proposed them (a reason code,
  never a score shown to a learner); a live lesson's devices joined and the answers given to each question; attendance
  per lesson (present, late or absent, minutes late, a note, how it was marked: by hand or by a QR check-in), excuses a
  guardian gave (the span, a kind and an optional note), which turn an absence into an excused one. Video links hold only an outside address; no
  camera, voice or recording is processed.
- **Retention:** with the class; on a learner's erasure their answers, devices, attendance and excuses are deleted, they
  leave every group (a group of only them goes), and the names of staff on the rest are anonymised; their groups,
  answers, attendance and excuses are part of their export.
  Since phase-4 review S1-08, attendance marks and excuses go after the retention category `attendance` (1825 days by
  default, 365 to 18250), live answers after the category `live_answers` (365 days by default, 30 to 1825).

### P25 · A school's announcements and conversations

- **Tasks:** TH1-COMM.
- **Subjects and data:** members: the announcements they made or that reached them (who it reached when it went), the
  messages they wrote in a conversation with another member and when they last read it; for a learner under 18, that a
  conversation with staff is theirs (so their guardians may read it); a guardian's choices for a ward (who on the staff may
  write to them, messages with other learners, whether the guardian reads them); the school's rules for conversations.
- **Retention:** with the tenant; on a person's erasure their messages, read marks, received announcements and the
  guardian choices by or about them are deleted, and their name on the conversations and announcements that stay is
  anonymised; their conversations, messages, received announcements and guardian choices are part of their export.
  Since phase-4 review S1-08, messages and announcements no longer scheduled go after the retention category `messages`
  (730 days by default, 180 to 3650).

### P26 · Homework load and oral checks

- **Tasks:** S1-ASG.
- **Subjects and data:** learners: the work due for them across their classes (estimated minutes, kind, due day) and the
  days and weeks it goes over a limit; oral checks of their work: why it was asked, when, how long and where the talk is,
  the teacher's notes, judgement and its reason; staff: the limits they set, the work they published over a limit
  (counts only), the checks they asked for, scheduled, recorded or called off.
- **Retention:** closed oral checks after the retention category `oral_checks` (365 days by default, 30 to 1825), and with
  the work they are about; limits and the records of work published over a limit with the tenant; on a learner's erasure
  their oral checks are deleted and staff names on the rest are anonymised; their oral checks are part of their export.

### P27 · A school's exams: the item bank, variants, accommodations and oral sheets

- **Tasks:** S1-ASM.
- **Subjects and data:** staff: the items, versions, exams, blueprints and variants they made; learners: the exams they sit,
  their variant, minutes and room, the accommodations an exam applies to them (sealed, read from their student record,
  P20) and whether their result is comparable, the levels and notes their oral and practical sheets give them, and who gave
  them when; guardians read their ward's.
- **Retention:** with the tenant; on a person's erasure their sittings and marks are deleted, and their name on the items,
  versions, exams, plans, variants, sittings and marks that stay is anonymised; their sittings (without the sealed
  accommodations, which the record's own export carries) and marks are part of their export.

### P28 · Office hours, their bookings and the staff's public profiles

- **Tasks:** S1-OFF.
- **Subjects and data:** members of the staff: their weekly office hours (times, a room of the school or the link to an
  outside video call, days off) and their profile, part by part with who may see each (name, role and title, photo,
  subjects, a short text about them, qualifications, languages, the classes they teach this term, and an e-mail address or
  phone number only if they switch it on); learners, guardians and staff who book: who meets whom and when, who booked it
  (a guardian for a ward), a short note, cancellations and their reason; for a learner under 18, that the booking is theirs
  (so their guardians may read it).
- **Retention:** with the tenant; on a person's erasure their office hours, the bookings they are in as staff member or
  attendee and their profile are deleted, and their name as the one who booked or cancelled others' bookings is
  anonymised; their office hours, bookings and profile settings are part of their export.
  Since phase-4 review S1-08, a booking goes after the retention category `office_bookings` (365 days by default, 30 to
  1825, from its end).

### P30 · Marking, results and appeals of a school's exams

- **Tasks:** S1-MARK.
- **Subjects and data:** learners: their answers under an anonymous code, the marks each answer received (points, rubric
  levels, notes, round, replaced marks and the reasons), their result per item and in total, its release and the
  gradebook entries written from it, their appeals (reason, status, the points before and after, the decision and its
  reason) — a guardian's for a ward under 18; staff: the marks they gave, the setups, moderation, reveals, releases,
  reviews and decisions they made, the item flags they raised or reviewed. Item analysis holds figures over at least five
  scripts and no person.
- **Retention:** with the tenant; on a learner's erasure their scripts, answers, marks and appeals are deleted, and a
  person's name as a marker, reviewer or the one who acted is anonymised on what stays; their scripts, answers, marks and
  appeals are part of their export.

### P29 · Calendar feeds

- **Tasks:** L4-ICS.
- **Subjects and data:** members of a school who connect a feed: its version, the hash of its secret address, the kinds it
  holds, when it was made, changed, last fetched and disconnected. What a feed shows (their own and, for a guardian, their
  ward's lessons, syllabus days, openings, due times, exams, office-hour bookings and school calendar, with the ward's
  name) is read from P8 (due times), P9 (a ward's pending work), P19 (the school's calendar), P23 (the timetable,
  syllabus and releases), P27 (exams) and P28 (office hours) on each fetch and not kept.
- **Retention:** with the tenant while the person is a member; on a person's erasure their feeds are deleted; a feed is
  not part of the export (it holds nothing about the person but a hash, a version and the kinds).

### P31 · The diagnosis after an exam's score is final

- **Tasks:** LX-EXAM.
- **Subjects and data:** staff: the diagnosis maps they set, the diagnoses they ran and approved, their notes; learners
  (often minors): per exam and learning outcome their points on their own and with support, the state, the misconceptions
  their chosen options point to, their rubric levels, the next step, the approving note; guardians read their ward's
  approved reports.
- **Retention:** with the tenant; on a person's erasure their diagnoses are deleted, and their name on the maps and on the
  diagnoses of others they ran or approved is anonymised; their diagnoses are part of their export.

### P32 · Early warnings, progress reports, normalisation and the portfolio

- **Tasks:** S1-GRD.
- **Subjects and data:** learners: the signals of an early warning worked out from their attendance (P24), work (P9) and
  grades (P10) on request and not kept, the staff's reviews of them (signals seen, decision, action, note); their progress
  reports (the period's facts, the comment, whether an AI drafted it, its status, who approved and sent it, the guardians it
  went to); their adjusted grades and the normalisation runs (method, settings, group statistics, who applied and reverted
  them); their portfolio pieces (title, note, link, goals, date, who reads each) and the staff's comments; guardians: the
  reports sent to them; staff: the school's grade rules they set.
- **Retention:** with the tenant; on a learner's erasure their reviews, reports, adjusted marks, portfolio pieces and the
  comments on them are deleted, and a person's name as the one who set, reviewed, wrote, approved, sent, applied or
  reverted something is anonymised; their reports, adjusted marks, pieces and comments are part of their export (the
  reviews of warnings are not: the staff's working notes, given on an access request by the school as controller).

### P33 · Learning platforms (LTI 1.3)

- **Tasks:** U1-LTI.
- **Subjects and data:** members of a school who come from its learning platform: the platform's user id and the person it
  is linked to, when they last launched; for 10 minutes after a launch its facts as the platform sent them (name,
  address, locale, roles, course, resource link, service addresses); the course linked to a class; for learners, the
  grades queued for and sent to the platform's gradebook (P10), with when and what the platform answered; managers: who
  registered a platform; teachers: who queued scores. The course roster read from the platform is shown and not kept.
- **Recipients:** the school's learning platform (its gradebook receives the scores a teacher sends; the school is its
  controller).
- **Retention:** with the tenant; a launch is deleted a day after it was made; a score sent or failed is deleted a year
  after (retention category `lti_scores`, 30 days to 5 years: the grade itself stays in the gradebook, P10; phase-5
  review S1-19); on a person's erasure their links,
  launches and queued scores are deleted and their name as the one who registered a platform or queued scores is
  anonymised; their links are part of their export (`lti_accounts`).

### P34 · The school's reports, the staff's workload, the anonymous course evaluation and the exports

- **Tasks:** S1-REP.
- **Subjects and data:** learners: aggregates of their attendance (P24), grades (P10), work (P9) and exams (P27) past the
  minimum group of 5, kept as snapshots with who refreshed them; whether they answered an evaluation (a ledger: evaluation
  and person only), their answers (no person, no time) and free text with its review; staff: the workload sheet (classes,
  minutes taught and to teach, marking waiting, office hours and bookings), the questionnaires they wrote, the evaluations
  they opened and closed, the texts they reviewed, the exports they made (receipt: kind, parameters, rows, sha-256, who and
  when; never the content); learners' grades leave in a OneRoster export as ids, scores and dates.
- **Retention:** with the tenant; on a person's erasure their lines in the evaluation ledger are deleted and their name as
  the one who refreshed, wrote, opened, closed, reviewed or exported something is anonymised (a teacher's id leaves the
  evaluations of their course); the answers and the approved free text hold no name and stay; their ledger lines and
  export receipts are part of their export.

### P35 · The school's learning aggregates

- **Tasks:** LX-INST.
- **Subjects and data:** learners: their shared answers on items mapped to outcomes (P11) and their approved exam
  diagnoses (P31) are read by the worker and not kept; what is kept is counts per unit, outcome and week over at least
  five learners, and why a cell is held back, with no person in it; staff: which teacher teaches which class is read to
  hold back a unit of one teacher, and not kept.
- **Retention:** with the tenant; replaced whole by each run (daily); on a learner's erasure the next run is asked for at
  once and drops them; nothing here is part of an export (it holds no person).

### P36 · A school's learning record store and its wellbeing alerts

- **Tasks:** S1-LRS.
- **Subjects and data:** learners: statements about their hand-ins (P9), attendance (P24) and grades (P10) — ids, a
  pseudonym of the school or the roster's id, the verb, the time, a scaled score — sent to the school's learning record
  store, and the record of each sending (status, attempts, the last HTTP status), retention category `lrs_statements`;
  the signals of a wellbeing alert worked out from the times of their hand-ins and the marks of their attendance, the
  alerts, their reviews, notes and the invitations to talk, retention category `wellbeing_alerts`; guardians and teachers:
  an invitation to talk; staff: the LRS's configuration (address, sealed key and secret, sealed key of the pseudonyms) and
  the school's thresholds they set, the reviews they wrote.
- **Recipients:** the school's own learning record store (its controller's), for the statements only.
- **Retention:** statements no longer waiting 30 days by default (7–365); alerts with their history 90 days from the last
  change by default (14–365); a removed configuration is deleted with its secrets at once; on a learner's erasure their
  statements, alerts and reviews are deleted and a person's name on a configuration, rules, alerts and reviews is
  anonymised; alerts and reviews are not part of the export (the staff's working record, given on an access request by the
  school as controller).

### P37 · Programmes, ECTS and course registration

- **Tasks:** U1-PROG.
- **Subjects and data:** learners: their admissions to programmes (programme, who admitted them, when); their
  registrations in sections, which are enrolments with their history (P20); the courses completed and the ECTS earned,
  read from those enrolments and not kept apart; staff: who wrote a course, a programme, a section or a setting of
  registration. The CASE identifiers of an imported outcome framework hold no person.
- **Retention:** with the tenant; on a person's erasure their admissions are deleted and their name on the courses,
  programmes, sections, settings and admissions they wrote is anonymised; their admissions are part of their export
  (`programme_members`), their registrations with their enrolments.

### P38 · Graduation rules, the degree audit, what-if and transcripts

- **Tasks:** U1-GRAD.
- **Subjects and data:** learners: their degree audit and what-if answers, worked out from their programmes, completed
  courses and final grades (P37, P10) when asked and not kept; the what-if scenarios they or a manager saved (name,
  changes tried: programmes, planned courses, assumed grades); the transcripts issued to them (a snapshot of name,
  programme, intake year, completed courses with terms, ECTS and grades, the average, whether the rule is met; its
  digest, signature and the PDF's digest; the PDF itself is printed again when asked and not kept); staff: who wrote a
  rule, published a version, saved a scenario or issued a transcript.
- **Recipients:** none (a learner may hand their transcript to whom they choose).
- **Retention:** with the tenant; on a person's erasure their scenarios are deleted, and a transcript issued to them keeps
  only its place in the status list, revoked and emptied of its snapshot (so a copy handed on is answered revoked), and
  their name on the rules, versions, scenarios and transcripts they wrote or revoked is anonymised; their scenarios and
  transcripts are part of their export (`what_if_scenarios`, `transcripts`). A transcript's revocation (who, when, why,
  the one replacing it) is kept with it.

### P39 · Certificates, micro-credentials, wallets and the public check

- **Tasks:** C1-CRED.
- **Subjects and data:** learners: the certificates and verifiable credentials issued to them (their name, what it is for,
  the learning outcomes, ECTS, the day issued and its validity, its place in the status list, the signed credential, its
  VC-JWT and EDC mapping, the printed words and the PDF's digest; the PDF itself is printed again when asked and not kept);
  the awards of micro-credentials (held, issued or declined, with the criteria's results), worked out from their grades
  tagged with outcomes, approved exam diagnoses and completed courses (P10, P31, P37) when asked; the offers to their
  wallet (the SHA-256 of the code and of the transaction code, the state, the wallet's key once taken); a revocation's
  reason and note; staff: who defined, awarded, issued or revoked. A stranger who checks a credential gives its code, file
  or PDF and, if they choose, a name; nothing of it is kept.
- **Recipients:** none (a learner may hand a credential to whom they choose, or put it in a wallet of their choice);
  whoever checks a credential sees its status, the institution, what it is for, the dates and the holder's initials only;
  the status list is public and says only which places are revoked.
- **Retention:** with the tenant; an offer to a wallet, with the wallet's key (a DID that would recognise the wallet
  across issuers), is deleted 30 days after it was redeemed or ran out (retention category `wallet_offers`, 1 to 365
  days: only while a failed transfer may be looked into; phase-5 review S1-19); on a person's erasure their offers and
  awards are deleted and the credentials issued to
  them are revoked and emptied of their name and documents (the place in the status list stays, so no copy stays valid);
  their name on what they defined, awarded or issued is anonymised; their credentials and awards are part of their export
  (`credentials`, `credential_awards`).
