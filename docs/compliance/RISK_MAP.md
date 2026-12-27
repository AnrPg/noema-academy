# Risk map of phase 2

Status: **living document** (docs/adr/050). One section per task of phase 2 of docs/plan/INSTITUTIONS_PLAN.md: how the
AI Act classifies it, whether it processes personal data, how high its risk to people is, who oversees it, and where the
rest is written. `tests/compliance_file.py` checks that every task of phase 2 has its section, that a task with a
high-risk code ([high_risk.json](high_risk.json)) says so, and that every task with personal data has its section in
[DPIA.md](DPIA.md) §6 and a record in [RECORDS_OF_PROCESSING.md](RECORDS_OF_PROCESSING.md). A later phase adds its own
tasks here in the same way before it closes.

## Method

- **AI Act** is one of: `high-risk` (Annex III point 3: (b) evaluates learning outcomes or steers the learning process
  by them, (c) assesses the appropriate level; the technical file has a section per code), `not high-risk` (an AI
  system or part of one, outside Annex III: transparency only, art. 50), `no AI system` (fixed rules a person wrote,
  arithmetic, storage, transport: art. 3(1) does not apply). No task of phase 2 is a prohibited practice (art. 5): no
  emotion recognition, no social scoring, no manipulation.
- **Personal data** is `yes` when the task stores or moves data about a person on the server (ids count: they are
  pseudonymous, not anonymous), `no` otherwise.
- **Risk** to the rights and freedoms of the people concerned, before the measures: `low`, `medium` or `high`
  (GDPR art. 35(1); children, evaluation, large scale and new technology raise it). The DPIA gives the residual risk.
- **Oversight** names the person who decides, and the queue (`approve`, `review`) when an agent may act (ADR 024).
- Every change and every refusal of a tenant's data is written to the audit log with a hash chain (X1-AUD); entries hold
  ids and reason codes, never names or free text.

## Summary

| Task | AI Act | Personal data | Risk | Records |
|---|---|---|---|---|
| F3-OBS | no AI system | no | low | — |
| F1-DSP | no AI system | yes | low | P15 |
| P0-API | no AI system | yes | medium | C1, P1 |
| I1-TEN | no AI system | yes | medium | P1 |
| P0-HOOK | no AI system | yes | medium | P14 |
| P0-WRK | no AI system | yes | low | P15 |
| I1-AUTHZ | no AI system | yes | medium | P1 |
| O1-ORG | no AI system | no | low | P1 |
| P0-DEP | no AI system | yes | medium | C1, P1 |
| X1-AUD | no AI system | yes | medium | P4 |
| E1-INV | no AI system | yes | medium | P2 |
| I1-CONS | no AI system | yes | high | P3 |
| M2-RET | no AI system | yes | medium | P5 |
| C4-SPACE | no AI system | yes | medium | P6 |
| E1-SHARE | no AI system | yes | high | P7 |
| TH1-NOT | no AI system | yes | low | P13 |
| A1-ASG | not high-risk | yes | high | P8 |
| LX-CLASS | high-risk | yes | high | P10 |
| LX-QUAL | no AI system | yes | low | P11 |
| T1-TUT | no AI system | yes | high | P12 |
| A1-BOARD | no AI system | yes | low | P9 |
| G1-BOOK | no AI system | yes | high | P9 |
| G1-DASH | no AI system | yes | medium | P9 |
| UI-2 | no AI system | no | medium | — |
| PD1-CAT | no AI system | yes | low | C5 |
| PD2-PLAN | no AI system | yes | low | P16 |
| PD2-AI | not high-risk | yes | low | P16 |
| TD0-BASE | no AI system | yes | medium | P17 |
| LX-TDX | no AI system | yes | medium | P17 |
| LX-PED | not high-risk | yes | low | P18 |
| UI-3 | no AI system | no | medium | — |
| S1-HIER | no AI system | yes | low | P19 |
| S1-ENR | no AI system | yes | medium | P20 |
| S1-LIB | no AI system | yes | low | P21 |
| S1-SSO | no AI system | yes | medium | P22 |
| D1-SYL | no AI system | yes | low | P23 |
| S1-CLS | no AI system | yes | medium | P24 |
| TH1-COMM | no AI system | yes | low | P25 |
| L4-ICS | no AI system | yes | low | P29 |
| S1-ASG | no AI system | yes | medium | P26 |
| S1-ASM | no AI system | yes | high | P27 |
| S1-MARK | no AI system | yes | high | P30 |
| S1-OFF | no AI system | yes | low | P28 |
| LX-EXAM | no AI system | yes | high | P31 |
| S1-GRD | high-risk | yes | high | P32 |
| U1-LTI | no AI system | yes | medium | P33, P10 |
| U1-PROG | no AI system | yes | low | P37, P20 |
| U1-GRAD | no AI system | yes | medium | P38, P37, P10 |
| C1-CRED | no AI system | yes | medium | P39, P38, P37, P10 |
| U1-QA | no AI system | yes | low | P34, P37, P10 |
| S1-REP | no AI system | yes | medium | P34 |
| LX-INST | no AI system | yes | medium | P35 |
| S1-LRS | high-risk | yes | high | P36 |
| TD1-SIM | not high-risk | yes | medium | P17 |
| UI-6 | no AI system | no | medium | — |

## Tasks

### F3-OBS

- **AI Act:** no AI system. Traces, metrics and logs of noema-api and noema-worker.
- **Personal data:** no. ADR 022 keeps personal data out of attributes and logs: operation names, codes and durations
  only; the exporter goes to Grafana Cloud (the owner's account).
- **Risk:** low. A field added by mistake would leak ids to a third party; reviews and the telemetry tests guard it.
- **Oversight:** the owner.

### F1-DSP

- **AI Act:** no AI system. The outbox, inbox and dispatcher of the server's events (pgmq).
- **Personal data:** yes. Events carry the ids of tenants and people, never names or the content of work (ADR 013).
- **Risk:** low. Events are kept until dispatched and then cleaned with the retention of their context.
- **Oversight:** the owner.

### P0-API

- **AI Act:** no AI system. One HTTP API and one MCP endpoint from the operation registry (ADR 029).
- **Personal data:** yes. Sign-in through Supabase Auth with Google (ADR 031): the person's e-mail address and name;
  every call is authorised by `authorize()` and the database's row-level security.
- **Risk:** medium. The API is the door to every tenant's data; a mistake in a policy exposes one tenant to another.
- **Oversight:** the owner. Gates: `tests/rls_isolation.py`, `tests/authz_matrix.js`. Calls over MCP are an agent's
  (ADR 024): operations that are a person's own act are not served there.

### I1-TEN

- **AI Act:** no AI system. Tenants, memberships, switching between them.
- **Personal data:** yes. Who belongs to which institution, in which role.
- **Risk:** medium. Wrong membership opens another institution's data.
- **Oversight:** the tenant's owner and managers; every change is audited.

### P0-HOOK

- **AI Act:** no AI system. A tenant's events to its own systems, signed (ADR 034).
- **Personal data:** yes. Ids only, and no event about a learner's learning; the tenant is the controller of what it
  receives.
- **Risk:** medium. The data leaves our systems; the tenant chooses the endpoint.
- **Oversight:** the tenant's managers; every subscription, change and replay is audited.

### P0-WRK

- **AI Act:** no AI system. Jobs with leases and checkpoints, the dispatcher, scheduled work.
- **Personal data:** yes. Jobs name the person who asked (an export, an erasure step).
- **Risk:** low.
- **Oversight:** the person who started the job may cancel it; the owner runs the worker.

### I1-AUTHZ

- **AI Act:** no AI system. Roles, relations (`teacher_of`, `guardian_of`, `co_teacher`) and attributes decide every
  access (ADR 015); the row-level policies are generated from the same table.
- **Personal data:** yes. Relations between people (a guardian and a child), service principals and their sponsors.
- **Risk:** medium. A wrong relation shows a child's data to the wrong adult.
- **Oversight:** the tenant's managers make relations and grants; every grant, refusal and service principal is audited.

### O1-ORG

- **AI Act:** no AI system. A tutor's or small centre's practice settings (time zone, default message language,
  currency, usual lesson length, free-cancellation hours, week start, subjects taught) and its setup checklist
  (`org.get_setup`: settings saved, DPA signed, invitation out, learners in). Units of an organisation stay in S1-HIER.
- **Personal data:** no. One row of settings per tenant; who changed them is only in the audit log.
- **Risk:** low.
- **Oversight:** the tenant's owner and admins.

### P0-DEP

- **AI Act:** no AI system. Charts, secrets, network policies, backups with point-in-time recovery.
- **Personal data:** yes. Backups hold the whole database.
- **Risk:** medium. A backup outlives an erasure until it expires, and is a copy to protect.
- **Oversight:** the owner. Backups must be encrypted, kept in the EU and expire
  within 35 days (DPA Annex 2); the gate waits for this task.

### X1-AUD

- **AI Act:** no AI system. It is the record-keeping (art. 12) and human oversight (art. 14) of the agents: the audit log
  with a hash chain and the queues `approve` and `review` (ADR 023, 024).
- **Personal data:** yes. Who did what to which record, as ids and reason codes.
- **Risk:** medium. The log is kept for years; it holds no names or free text, and an erasure leaves ids linked to
  nobody.
- **Oversight:** the tenant's managers read the log and decide the queues; only a person decides.

### E1-INV

- **AI Act:** no AI system. Invitations by link, code or QR; accepting gives a membership and an enrolment.
- **Personal data:** yes. Who invited whom into which class.
- **Risk:** medium. A leaked link admits a stranger to a class of children; a link may carry an expiry and a number of
  uses, can be revoked, and admitting learners is refused while the tenant has signed no DPA.
- **Oversight:** the class's teachers and the tenant's managers.

### I1-CONS

- **AI Act:** no AI system. Consent per purpose and text version, a guardian's consent for a learner under the age of
  consent, the DPA's signature (ADR 023).
- **Personal data:** yes. Children's status (under the age of consent, no birth date), guardians, consents.
- **Risk:** high. Children's data; processing without a valid consent is unlawful.
- **Oversight:** the learner and their guardians give and withdraw; the tenant's owner signs the DPA. Giving,
  withdrawing and signing are a person's own acts, never an agent's.

### M2-RET

- **AI Act:** no AI system. Retention periods, the erasure saga, the data export (ADR 023).
- **Personal data:** yes. It deletes and exports them; the receipt keeps ids and counts.
- **Risk:** medium. An erasure that misses a context leaves data behind; one context per step, each recorded.
- **Oversight:** the person, a guardian of a learner under age, or a manager asks; the receipt shows what was done.

### C4-SPACE

- **AI Act:** no AI system. A class's stream, material and Roadmaps.
- **Personal data:** yes. Posts and who wrote them; a post's text may name people.
- **Risk:** medium. A post stays, anonymised, after its author's erasure; its words may still name someone.
- **Oversight:** the class's teachers and the tenant's managers.

### E1-SHARE

- **AI Act:** no AI system. The share contract decides which of a learner's events reach the institution (ADR 018).
- **Personal data:** yes. A learner's learning events, filtered on the device and checked again on the server.
- **Risk:** high. Learning data of children and their evaluation by an institution.
- **Oversight:** the learner (or their guardian) accepts the terms and may end them; nothing outside them is sent.

### TH1-NOT

- **AI Act:** no AI system. Notifications in the app, by e-mail after the quiet hours, by Web Push (ADR 033).
- **Personal data:** yes. The e-mail address read at sending time, push endpoints, what is due.
- **Risk:** low. E-mails and pushes carry no names and no content.
- **Oversight:** each person chooses their channels and quiet hours.

### A1-ASG

- **AI Act:** not high-risk. Assignments, submissions, rubrics, grades, comments, resubmission, groups, peer review
  (ADR 035–041). A grade is a teacher's decision worked out from the rubric; Claude's draft of an assignment from a
  lesson (`assign.draft_from_lesson`, `review`) is text a person publishes, and it evaluates nobody.
- **Personal data:** yes. Learners' work (text, files, photos, audio), grades and comments.
- **Risk:** high. Evaluation of learners, children among them; their work may show their faces or voices (consent
  purpose `media`).
- **Oversight:** the class's teachers grade and publish; Claude's draft reaches learners only when a person publishes it.

### LX-CLASS

- **AI Act:** high-risk (Annex III point 3(b)). The class picture (Ξ22) gathers the evidence and hypotheses of the
  learners who share them into what the class has and has not mastered, its misconceptions and groups, and proposes a
  feedback lesson: it evaluates learning outcomes and steers the teaching. A teacher's observation, counter-evidence,
  a re-estimate and a learner's disagreement (Ξ23) feed the same evaluation.
- **Personal data:** yes. Shared answers, the picture worked out from them each time and never stored (ADR 047),
  teachers' observations about learners.
- **Risk:** high. A wrong picture labels learners in front of their teacher; groups may stigmatise.
- **Oversight:** the teacher decides what the class does; a learner sees and may disagree with what is said about them;
  counter-evidence and a re-estimate correct a state. Sections Ξ22 and Ξ23 of the technical file.

### LX-PED

- **AI Act:** not high-risk. Pedagogy at run time (ADR 064, Ξ21, Ξ24): the automatic selector is a fixed order of seven
  priority levels over the teacher's own choices, the tenant's bindings and the learner's stated preferences; it
  evaluates nobody and changes no teacher's choice (every rejection has a reason code and is shown). It infers no
  emotion: the law's rules (emotion, biometrics, mood from camera or voice, proctoring, public ranking) are refused at
  binding and dropped at run time. A teacher's prediction is the teacher's own reflection, compared with counts of the
  class's shared answers (at least 5 learners), never a grade.
- **Personal data:** yes. Who saved a binding or published a policy (staff); a teacher's predictions for a class and
  the comparison with the class's shared answers, worked out each time and never stored.
- **Risk:** low. A prediction read by others could judge a teacher; only that teacher reads it (row-level security).
- **Oversight:** the teacher decides the plan's pedagogy; the tenant's owner or admins decide its policy
  (`pedagogy.save_binding` and `pedagogy.publish_policy` are `approve`).

### LX-QUAL

- **AI Act:** no AI system. Content quality from mistakes (Ξ27, ADR 048): the worker counts shared answers into
  statistics per exercise and option and flags signs of a defect by fixed thresholds; it judges items, not learners,
  and evidence resting on a defective item is voided in the learner's favour. Tagging a distractor by an agent waits
  for approval (`library.tag_distractor`, `approve`). Today that voiding is done on the server only: a voided exercise
  counts for nothing in its class's picture (`report.get_class_insight`, ADR 047 and 048) and stays voided on later
  passes; on the learner's device it is not yet fed back into their own evidence.
- **Personal data:** yes. It reads shared answers; it keeps counts per item, never per learner, and keeps no exercise
  answered by fewer than five learners.
- **Risk:** low.
- **Oversight:** a person decides every change to the content; the author approves a tag.

### T1-TUT

- **AI Act:** no AI system. Private tutoring: clients, notes, availability, bookings, the ledger, progress reports
  (ADR 042–044).
- **Personal data:** yes. Clients (often children), a tutor's private notes, payments and balances.
- **Risk:** high. A tutor's notes on a child and money records; an erasure keeps a client's financial records,
  anonymised, for the tax law's period (`tutor_ledger`).
- **Oversight:** the tutor; a report is always previewed before it is sent.

### A1-BOARD

- **AI Act:** no AI system. The pending-work board per role (ADR 046): what waits to be handed in, graded or reviewed,
  read when asked from the assignments' tables; nothing stored.
- **Personal data:** yes. Pending work of learners for the class's teachers and managers and the learner; for a guardian,
  their ward's assignment titles, due times and states (handed in, late, missing), which a guardian did not read before.
- **Risk:** low. A guardian learns whether their ward is late; never the work, its files, ids or grade.
- **Oversight:** access only through the class and, for a guardian, the `guardian_of` relation in an active membership.

### G1-BOOK

- **AI Act:** no AI system. The gradebook (ADR 045): a teacher records every grade; the final grade and the progress per
  outcome are weighted means worked out again each time; a later function that proposes grades would be high-risk and
  gets its own code first (TECHNICAL_FILE.md §9).
- **Personal data:** yes. Grades, scales, locked periods.
- **Risk:** high. Official evaluation of learners, kept for years by schools.
- **Oversight:** the class's teachers record and correct (a correction is a new entry with its reason); a locked period
  is changed by nobody.

### G1-DASH

- **AI Act:** no AI system. Dashboards per role; every number says where it comes from.
- **Personal data:** yes. Aggregates of grades, attendance and work per learner, class and school.
- **Risk:** medium. A dashboard of a school could invite ranking: no ranking of learners by default, never of teachers.
- **Oversight:** the readers are those who may already read the underlying records.

### UI-2

- **AI Act:** no AI system. The screens of phase 2; they add no processing of their own.
- **Personal data:** no. They show what the operations above serve, to whom those operations allow.
- **Risk:** medium. Screens decide what people actually see: the oversight queues, consent texts and the learner's
  disagreement must be reachable there (GATE.md).
- **Oversight:** the owner reviews the screens against this map.

### UI-3

- **AI Act:** no AI system. The screens of phase 3 (lesson planning, the pedagogy catalogue, teacher training); they add
  no processing of their own. Claude's draft of a plan is PD2-AI's, shown beside the teacher's plan for a person to
  decide.
- **Personal data:** no. They show what the operations of PD2-PLAN, PD2-AI, TD0-BASE, LX-TDX and LX-PED serve, to whom
  those operations allow; a teacher's training and predictions stay on that teacher's own screens.
- **Risk:** medium. Screens decide what people actually see: an AI draft must read as a draft until a person publishes
  it, and a feature switched off for the tenant (ADR 016) must not show.
- **Oversight:** the owner reviews the screens against this map.

### PD2-AI

- **AI Act:** not high-risk. Claude's draft of a lesson plan (`plan.draft_with_ai`, `review`, ADR 061) is text a person
  publishes; it evaluates nobody and steers no learner by itself. Its structure is checked by fixed rules.
- **Personal data:** yes, minimal. The draft names the teacher whose agent made it and the call it came from.
- **Risk:** low.
- **Oversight:** the draft waits in the oversight queue; the class's learners read nothing of it; only a person
  publishes it, after its check passes, which approves it and settles the queue's item.

### PD2-PLAN

- **AI Act:** no AI system. Lesson plans, learning outcomes and the dimension check (ADR 060): fixed rules over the
  catalogue release; the suggestions from the class picture are fixed rules over its counts and are never applied. The
  class picture they read is LX-CLASS's (high-risk); the teacher chooses what to use. What an agent writes into a plan is
  marked (`aiRef`) and only a person publishes it (PD2-AI).
- **Personal data:** yes, minimal. Who made, changed and published a plan or an outcome; plans name items, not learners.
- **Risk:** low.
- **Oversight:** a person publishes every plan, after its check passes; an agent's or a service's publish is refused.

### PD1-CAT

- **AI Act:** no AI system. The pedagogy catalogue (ADR 055): axes, terms, templates and the dimensions each term asks of
  an item, imported release by release from a fixed source through an anti-corruption layer; nothing about learners.
- **Personal data:** yes, minimal. A proposed correction keeps who proposed it and their words, until it is decided.
- **Risk:** low.
- **Oversight:** a person approves every correction; nothing is applied by itself.

### TD0-BASE

- **AI Act:** no AI system. Rehearsals and short teaching simulations (ADR 062): engines fold a run from a scenario, a
  seed and the teacher's moves by fixed rules; nothing is learnt from data and nothing reaches a learner.
- **Personal data:** yes. A teacher's rehearsals and runs (their moves and scores) are data about how they teach.
- **Risk:** medium. Practice watched by a manager would become an appraisal; the runs are the teacher's alone: row-level
  security without a manager rule, no operation that names another person, events with ids only, practice not audited.
- **Oversight:** the teacher reads and replays every run and its debrief; a manager switches the feature off per tenant
  (`tdev.enabled`), which keeps the data; erasure deletes it.

### LX-TDX

- **AI Act:** no AI system. Virtual learners hold a misconception of a fixed library and answer by its rules; the four
  criteria of diagnostic competence are a fixed rubric (ADR 063). The training suggestions are counts of the class
  picture's patterns mapped to scenarios; no emotion is inferred and nothing reaches a learner.
- **Personal data:** yes. The diagnostic profile and the suggestions are about the teacher; the suggestions read the
  class picture of the teacher's own classes, k-anonymous (no cell under five learners), and name no learner.
- **Risk:** medium. A teacher's weak criteria would harm them in the hands of a head teacher; suggestions are worked out
  when asked and never stored, reach no third person, and neither the audit log nor any event carries them.
- **Oversight:** the teacher decides what to practise; a suggestion decides nothing about anyone.

### S1-HIER

- **AI Act:** no AI system. A school's unit tree, the roles given in its units, its academic calendar, its branding and
  own domain, its rooms and reservations, a class's co-teachers and assistants (ADR 075, 076): fixed rules; nothing is
  inferred about anyone.
- **Personal data:** yes, minimal. Who holds a role in which unit and who gave or ended it; who booked a room and when;
  who helps in a class; who made or changed a unit, a calendar, the branding or a room. No learner is named in any of it.
- **Risk:** low. A role that reached further than meant would widen who sees learners: a role holds in its unit and below
  only, the database answers the same (`inst.person_may_in_unit`), nobody gives more than they may do there themselves,
  and `iam.explain_access` says why in plain words.
- **Oversight:** a person gives and ends every role; every change and every refusal is in the audit log.

### S1-ENR

- **AI Act:** no AI system. Applications, the waitlist, the enrolment lifecycle and the student record (ADR 077): fixed
  rules; a freed place goes to the first on the waitlist; nothing is inferred about anyone.
- **Personal data:** yes, including special-category data: accommodations and individual plans may rest on a learner's
  health; applications name children and their families.
- **Risk:** medium. Sealed under a key the database never sees, each part shown only to the people who need it, every
  change with a reason in the audit log, events with ids only.
- **Oversight:** a person decides every application and every change of enrolment; the waitlist only offers a place.

### S1-LIB

- **AI Act:** no AI system. The institution's library (items, content versions, their approval and publishing), course
  templates and copying a course to a new term (ADR 078): fixed rules; nothing is inferred about anyone. Material an AI
  drafted enters only after a person published or approved it.
- **Personal data:** yes, minimal: who made, sent, approved, returned or published a version (with the note of a
  return), who copied a course where. A version and a copy hold no learner data.
- **Risk:** low. A copy or a library item that carried learners' work or names to another class: a version is built from
  bodies with no learner field, copies are drafts for the whole class, and the gate checks that nothing about learners
  comes along (`tests/course_copy.js`); a draft is seen only by its maker and those who may approve in its unit.
- **Oversight:** a person sends, decides and publishes every version (never its own maker, never an agent); every change
  and every refusal by a rule is in the audit log.

### S1-SSO

- **AI Act:** no AI system. A school's single sign-on connections, SCIM provisioning, children's picture codes and QR
  cards, and rosters imported from its CSV, OneRoster, Google Classroom or School Data Sync (ADR 079): fixed rules; a
  plan is the difference between two lists; nothing is inferred about anyone.
- **Personal data:** yes. Names, school addresses, grades, classes and guardians of whole schools, children included, as
  their sources give them; children's sign-in cards (a picture code and a QR secret); who configured, imported or
  printed what.
- **Risk:** medium. A wrong import would add or remove many people at once, and a guessed card would let someone in as
  a child: every import is shown before it changes anything and applies only the plan seen; a sync that removes much
  waits for a person; a domain signs in only once proved by DNS; cards lock after five wrong codes and a class's page
  pauses after thirty wrong tries; secrets are sealed or kept as hashes; events carry ids and counts only.
- **Oversight:** a manager previews and applies every import, and decides on every sync that waits; teachers print and
  rotate their class's cards; every change, every print of cards and every refusal is in the audit log.

### D1-SYL

- **AI Act:** no AI system. A class's dated syllabus, the schedule on which its material opens in the tenant's time, its
  weekly timetable and the lessons it makes (ADR 080): fixed rules; nothing is inferred about anyone.
- **Personal data:** yes, minimal: who dated, released or timetabled what, which teacher teaches which lesson when and
  where, who cancelled a lesson. No learner is named in any of it.
- **Risk:** low. Material opening early or late, or a teacher or a room booked twice: a release opens at the tenant's own
  time (summer time included), held-back material stays closed while the switch is off, and the database refuses a
  teacher, a class or a room in two lessons at once.
- **Oversight:** a class's teachers and the managers set every date, release and slot; every change and every refusal is
  in the audit log.

### S1-CLS

- **AI Act:** no AI system. A class's standing groups (proposed by fixed rules — mixed levels, the same gap, or at
  random — each with its reason), video links to outside apps, live lessons with questions and answers, and attendance
  with QR check-in and guardians' excuses (ADR 081): nothing is inferred about anyone; no camera, voice or recording.
- **Personal data:** yes. Which group a learner is in and why it was proposed, a learner's answers in a live lesson,
  attendance per lesson, and the excuses guardians give (an illness, an appointment), learners under 18 included.
- **Risk:** medium. A proposal read as a judgement of a learner, or attendance and excuses read by people who do not need
  them: a proposal is a preview that changes nothing until the teacher forms the groups and its reason is a code, never a
  score shown to a learner; a learner reads their own attendance and a guardian their child's only; events carry ids only.
- **Oversight:** the teacher forms every group, runs every live lesson and marks or corrects attendance; every change and
  every refusal is in the audit log.

### TH1-COMM

- **AI Act:** no AI system. A school's announcements and one-to-one conversations between staff, learners and guardians
  (ADR 082): fixed rules decide who may write to whom; nothing is drafted, ranked or inferred about anyone, and none of it
  is offered to agents.
- **Personal data:** yes. What people write to each other and the announcements that reached them, including learners
  under 18; a guardian's choices for a ward.
- **Risk:** low. A message reaching a child against the family's or the school's wish: the strictest of the school's and
  every guardian's rules decides, the guardians read a ward's conversations with staff unless they opted out, the rule in
  force is shown with the conversation, and row-level security keeps every conversation to its two people (and those
  guardians).
- **Oversight:** people write and send everything; every announcement, rule change and refused message is in the audit
  log.

### L4-ICS

- **AI Act:** no AI system. A person's calendar feed (ADR 085): a secret address a calendar app fetches, with what the
  person may read of their lessons, syllabus days, openings, due times, exams, office-hour bookings and school calendar,
  by fixed rules; nothing is inferred about anyone, and none of it is offered to agents.
- **Personal data:** yes. That a person keeps a feed, what it holds, when a calendar app last fetched it; the feed itself
  carries the person's own timetable and, for a guardian, their ward's (with the ward's name).
- **Risk:** low. Whoever holds the address reads that person's calendar: the address is a 256-bit secret derived by the
  server and never stored (only its hash), shown only to its person and never over MCP, answers 404 the same way for every
  failure, is reset or disconnected by its person and stops when they leave or the switch is off; a feed holds nothing
  of a classmate or another learner, no grade and no work.
- **Oversight:** each person connects, resets and disconnects their own feed; every change and every refusal is in the
  audit log.

### S1-ASG

- **AI Act:** no AI system. Homework load limits per unit and the load of each learner across their classes, counted from
  the teachers' estimates and the due dates by fixed rules; authenticity by a short oral check with a teacher (ADR 086):
  no proctoring, no camera or voice, no AI detection and no machine verdict; the outcome is the teacher's judgement with
  its reason. None of it is offered to agents.
- **Personal data:** yes. The work due for a learner across their classes and when it goes over a limit; for an oral
  check of a learner's work (learners under 18 included): why the teacher asked, when and where the talk is, the
  teacher's notes and judgement; how the work came together (times, files, hand-in).
- **Risk:** medium. A judgement about a minor's honesty, and assessment data read by people who do not need it: the
  judgement is a person's, with its reason, after a talk the learner knows of; the learner sees the time and place only,
  the family nothing, other teachers nothing of a class they do not teach; load views of many learners show other
  classes' work without titles and the year group's heat map as counts only; events carry ids only.
- **Oversight:** teachers set estimates and decide to publish over a limit (recorded and audited); every check is asked,
  scheduled and recorded by a teacher and audited; a unit cannot raise the school's limits.

### S1-ASM

- **AI Act:** no AI system. Exams of a term, an item bank, blueprints, variants drawn by a seeded generator, accommodations
  and oral sheets (ADR 087): fixed rules and a deterministic draw; nothing is generated, scored, ranked or inferred by a
  model, and no change is taken from an agent (people only). It sits in the context of Annex III point 3 (assessment in
  education): should a later task let a model draft items, mark answers or steer a learner's path, that task is classed
  again (S1-MARK marks, item analysis and appeals; its items drafted by AI would be a person's to approve first).
- **Personal data:** yes. Which exam each learner sits, their variant, minutes and room; the accommodations an exam applies
  (often resting on health, art. 9 GDPR) and whether their result is comparable; the levels and notes of oral and practical
  sheets.
- **Risk:** high. A result that decides a learner's progress: a variant harder than another's, an accommodation applied
  wrongly or seen by people who must not, a mark lost or changed. Variants fill the same blueprint and stay within a
  difficulty tolerance (the comparability report; a draw outside it is refused); an accommodation that changes what is
  measured waits for a person and then flags the result not comparable; the applied accommodations are sealed and opened
  only for whoever may read the student record; marks keep the time they were given and the latest wins.
- **Oversight:** people write every item, define every blueprint, generate the variants, decide every accommodation that
  changes what is measured and give every mark; results reach a learner only once a person releases them (S1-MARK); no
  proctoring (no camera, voice or emotion inference): variants and a short oral check stand in for it; every change and
  every refusal is in the audit log.

### S1-MARK

- **AI Act:** no AI system. Marking an exam, blind marking under codes, moderation, the release of results, appeals and
  item analysis (ADR 089): people give every mark that needs judgement; the key marks choice items and short answers that
  match it, a fixed rule; item analysis is classical statistics a person reads. It sits in the context of Annex III point 3
  (evaluating learning outcomes): should a later task let a model propose marks, they come as drafts a person approves
  and that task is classed again. No proctoring.
- **Personal data:** yes. Each learner's answers, marks with their markers and history, results, appeals and their
  decisions (learners may be under 18; guardians appeal for them); markers' names on their marks.
- **Risk:** high. A wrong, biased or lost mark decides a learner's progress. Blind marking under codes (markers never read
  which learner has which code; an early reveal needs a reason and is audited as such); a sample marked twice with a
  disagreement threshold and an agreed mark; marks never overwritten (a change names the mark it replaces and why); marks
  locked when final; release only by a person's call, into the gradebook; appeals within a window, reviewed by someone
  who did not mark the answer where possible, a regrade replacing (not erasing) the mark and correcting the gradebook
  with its reason; no figure about fewer than five learners; no figure compares markers or teachers.
- **Oversight:** people set up, mark, moderate, finalise, reveal, release, review and decide; an agent's or a service's
  change is refused; item flags only inform the bank's authors, who decide; every change and refusal is audited.

### S1-OFF

- **AI Act:** no AI system. Office hours, booking a slot and the staff's public profiles (ADR 088): fixed rules decide
  which slots are offered and who may book them; nothing is drafted, ranked or inferred about anyone, and none of it is
  offered to agents.
- **Personal data:** yes. Who meets whom and when, including learners under 18 and the guardians who book for them; what
  a member of the staff chooses to show about themselves.
- **Risk:** low. A child meeting an adult the family or the school did not want, or a profile showing more than its person
  chose: a booking passes the rules of the school's conversations and the ward's guardians read it unless they opted out;
  every part of a profile is off until its person switches it on (but the name and the role, which only the school sees),
  an e-mail address or phone number is never shown unless switched on, and the public link never shows the call's link.
- **Oversight:** people publish, book, cancel and choose every part; every change and every refused booking is in the audit
  log.

### LX-EXAM

- **AI Act:** no AI system. The diagnosis after an exam's score is final (ADR 090): fixed rules read each learner's final
  results per learning outcome (shares of points, the distractors a staff member tagged with a misconception, rubric
  levels); nothing is generated, predicted or inferred by a model, nobody is ranked, and no change is taken from an agent.
  It sits in the context of Annex III point 3 (evaluating learning outcomes, steering learning): should a later task let a
  model read responses or write the report, that task is classed again.
- **Personal data:** yes, of minors above all. What each learner has and has not mastered per outcome, the misconceptions
  their answers point to, whether they sat with an accommodation that changes what is measured (shown as "supported",
  never its reason), the approving teacher's note; guardians read their ward's.
- **Risk:** high. A label that follows a child (a misconception read from one slip, a weak result read as a fixed trait), a
  report shown to a family before a person checked it, a diagnosis that changes or second-guesses a mark, help or an
  accommodation counted against a learner. Nothing runs before the scores are final (a strict state check) and nothing
  changes a mark; one wrong option is a weak sign that decides no next step (two isomorph families at least); supported
  performance is shown apart and never decides the state; a regrade makes the old diagnosis stale and withdraws a changed
  approval; the learner model takes only independent evidence, through the learner's own share contract.
- **Oversight:** a person sets the map, runs the diagnosis and approves each learner's report before the learner or a
  guardian sees it; the suggestions of next work stay the teacher's; every change and every refusal is in the audit log.

### S1-GRD

- **AI Act:** high-risk (Annex III point 3(b); codes Ζ5, Ζ6, Ζ7). Early warnings evaluate a learner's attendance, work and
  grades against thresholds; an AI may draft a progress report's comment; normalisation (IRT above all) changes the grade a
  result is read at (ADR 091). The portfolio (ΣΤ9) uses no AI.
- **Personal data:** yes. Attendance, work and grades read for warnings, the staff's reviews and notes; progress reports
  and who they went to; adjusted grades; a learner's portfolio pieces, their notes and links, and the staff's comments.
- **Risk:** high. A learner labelled by a warning or a report, a family reading what the staff did not approve, a grade
  changed unfairly or opaquely by a model, teachers compared by their learners' results. Warnings are suggestions to the
  class's staff only, with their reasons, reviewed by a person; reports reach the family only when a person sends them, an
  AI's draft marked so; normalisation keeps every raw grade, is previewed, recorded and undoable, never compares groups
  under 5 and never ranks a teacher.
- **Oversight:** people review every warning, write, approve and send every report, and apply and undo every
  normalisation as the school's rules allow; agents only draft a report's comment; every change and refusal is in the
  audit log.

### U1-LTI

- **AI Act:** no AI system. LTI 1.3 Advantage (ADR 092): a school's learning platform launches the app, a teacher places
  classes and assignments in it by deep linking, released grades go to its gradebook when a teacher asks, and its course
  roster is read; by fixed rules, nothing is inferred about anyone, and none of it is offered to agents.
- **Personal data:** yes. The platform's user id of each person who came from it and the person it is linked to; the
  launch's facts (name, address, roles, course) for 10 minutes; the course's link to a class; queued and sent scores
  (learner, grade, when, the platform's answer); the course roster read from the platform on request and not kept.
- **Risk:** medium. A forged or replayed launch signing someone in, or making them a manager; a platform naming someone
  else's address to take over their account; grades leaving to the wrong course or person. Every launch's signature,
  issuer, audience, deployment, nonce and time are checked, a nonce is used once, the state is bound to the browser; an
  address is trusted only on a domain the school proved, otherwise the account is the platform's own; even there it
  never stands for an account with a password or another sign-in (phase-5 review S1-13); nobody becomes a
  manager through LTI; scores leave only when a teacher asks, only for learners linked to that course's platform.
- **Oversight:** an owner registers each platform and its deployments (the other owners are notified) and a manager can
  switch LTI off; teachers decide what is
  deep-linked and when grades are sent; every change and refusal is in the audit log.

### U1-PROG

- **AI Act:** no AI system. Programmes, courses with their ECTS credits and course registration in a window, and the
  CASE 1.1 import of outcome frameworks (ADR 093, 094; code Β7) follow fixed rules: prerequisites, the window, the term's
  ECTS limit and the seats are checked as written; nothing is predicted, ranked or inferred, and an imported framework
  becomes learning outcomes a manager keeps.
- **Personal data:** yes. A learner's admissions to programmes (who admitted them, when); their registrations in
  sections, which are their enrolments with their history (P20); the courses they completed and the ECTS earned, read
  from those enrolments and not kept apart; staff: who wrote a course, a programme, a section or a setting.
- **Risk:** low. A learner refused or waitlisted wrongly, or two learners given the last seat; a registration made for
  someone without their say. Every reason of a refusal is told with its rule; the last seat is taken under the section's
  row lock; a learner registers themself, the office or a role allowing `enrolment.manage` in the unit registers others,
  a teacher registers no one; registration is closed while no window is set.
- **Oversight:** the office keeps the catalogue, the programmes, the sections and the window, and can switch
  `programmes` off with the data kept; every change and refusal is in the audit log.

### U1-GRAD

- **AI Act:** no AI system. Graduation rules, the degree audit, what-if and transcripts (ADR 101, 102; codes Η1–Η3) follow
  rules the institution wrote as data, read by a fixed, versioned interpreter; nothing is predicted, ranked or inferred,
  and no model takes part.
- **Personal data:** yes. A learner's audit is worked out from their programmes, completed courses and grades (P37, P10)
  and not kept; their saved what-if scenarios; the transcripts issued to them, a signed snapshot of their record (P38).
- **Risk:** medium. The audit and the transcript speak about a learner's degree: a wrong answer or a rule changed under
  them matters. The evaluator is deterministic and explains every requirement; a learner stays bound to the version of
  their intake year; transcripts are signed and reproducible; grades are shown only to those who read them in the
  gradebook.
- **Oversight:** the office writes and publishes the rules (a version is frozen once published); a manager issues
  transcripts and sees, before issuing, who met the rule and who did not; every change and refusal is in the audit log.

### C1-CRED

- **AI Act:** no AI system. Certificates, micro-credentials, wallet offers, revocation and the public check (ADR 104, 105;
  codes Η4–Η7) follow criteria the institution wrote (learning outcomes, courses, grades) checked by fixed rules; a
  micro-credential set to be awarded automatically issues only when every criterion is met, and nothing is predicted,
  ranked or inferred by a model.
- **Personal data:** yes. The credentials issued to a learner, their awards and the evidence read for them (P10, P31,
  P37), their wallet offers (P39); a stranger who checks sees the holder's initials only.
- **Risk:** medium. A credential speaks for a learner to third parties: a forged, wrongly issued or wrongly revoked one
  matters. Credentials are signed and checkable by anyone with the institution's public key; a revocation is final,
  carries a reason and is seen within five minutes; the public answer gives minimal data.
- **Oversight:** the office defines micro-credentials and chooses how they are awarded (by a person, after a person's
  review, or automatically); a person issues certificates and revokes; agents need approval to award, issue or revoke;
  every change and refusal is in the audit log.

### U1-QA

- **AI Act:** no AI system. A programme's quality-assurance pack (ADR 106; code Κ4) fills a template's fields (ESG 2015,
  HAHE's, or a plugin a deployment adds) with counts, shares and means worked out by fixed rules from the school's reports,
  programmes, registrations, grades and graduation; nothing is generated, predicted, ranked or inferred by a model.
- **Personal data:** yes, read but not kept. The pack aggregates learners' programmes and registrations (P37), grades (P10)
  and the school's reports and evaluations (P34) and keeps only numbers past the minimum group of five; its receipt names
  who made it, as S1-REP's export receipts do (P34).
- **Risk:** low. A learner recognised in a small cohort, or a teacher ranked through a field. Fields about fewer than five
  learners are suppressed and marked; teachers appear only as a count, never ranked; only managers make a pack, so the same
  request gives the same bytes, and the manifest's checksums prove it.
- **Oversight:** a manager previews the pack and its gap check (fields with no data, switched off or to fill by hand) before
  making it; every pack and refusal is in the audit log.

### S1-REP

- **AI Act:** no AI system. The school's reports, the staff's workload, the anonymous course evaluation and the exports
  (ADR 095; codes Κ1, Κ2, Κ3, Κ5) are counts, shares, means and binned distributions worked out by fixed rules; nothing is
  generated, predicted or inferred by a model, and no AI summarises the free text of an evaluation (an agent never receives
  it). Should a later task let a model read evaluations or rank anything, that task is classed again.
- **Personal data:** yes. Reports aggregate learners' attendance (P24), grades (P10) and work (P9) and the exams' calendar
  (P27) and keep only numbers past the minimum group; the workload sheet names members of the staff with their classes,
  minutes taught and to teach, marking waiting and office hours; an evaluation keeps who answered (a ledger), and apart, the
  answers with no person and no time, and free text that may identify its writer or the teacher; export receipts name who
  exported what.
- **Risk:** medium. A learner recognised in a small group or by difference, an evaluation's answers linked back to the
  learner who gave them, free text that hurts or names someone reaching a teacher unchecked, teachers ranked or judged by
  their learners' results, a data export leaving the school with more than it needs. Every number about learners stands on
  at least 5 (smaller cells suppressed, with a second cell beside a lone one; small bins merged); answers carry a random id
  and no person or time, the ledger cannot be joined to them, and results show only once the evaluation is closed with at
  least 5 answers (pools count only evaluations shown on their own); free text reaches the course's teachers only once a
  person who does not teach it approved it; the workload is listed by person, never sorted by a number and never beside
  results; exports carry aggregates or ids only, are audited and keep a receipt (hash, rows) and never their content.
- **Oversight:** a person who does not teach the course reviews every free-text answer; managers and the unit roles the
  school gives decide who reads reports, runs evaluations and exports; every change, export and refusal is in the audit log.

### LX-INST

- **AI Act:** no AI system. The school's learning aggregates (ADR 096): fixed rules count, per unit of the school and
  learning outcome, how many classes plan, teach, assign and examine it and how many learners reached each state (from a
  person-approved exam diagnosis, else from their shared practice); nothing is generated, predicted or inferred by a model,
  nobody is ranked, and nothing reaches anyone as a conclusion. Should a later task let a model read the aggregates or
  write about them, that task is classed again.
- **Personal data:** yes, read and never shown. The worker reads learners' shared answers on mapped items and their
  approved exam diagnoses (P11, P31) and the classes' teachers; what it keeps and shows are counts over at least five
  learners per unit, outcome and week, with no person's id.
- **Risk:** medium. A small group re-identified (a cell of a few learners, two overlapping units subtracted), a teacher
  judged by their classes' results, a class's results read on their own, an old aggregate read as current. Every cell
  shown counts at least five learners (the database refuses fewer); a unit whose learners all have one teacher is held
  back; a unit that differs from a unit shown by one to four learners is held back (differencing, iterated, the smaller
  hidden first); the trend keeps one fixed cohort; a class unit carries coverage only; no view names or orders teachers;
  each run is dated and stale after three days.
- **Oversight:** read only by the managers and by whom a role allowing `learning.overview` was given in a unit (there and
  below); written only by the worker's functions, which refuse a person; every refusal is audited; the tenant's switch
  `programme_learning` hides it all.
- **Residual:** low (a determined reader comparing runs across days could still learn of a learner who left or joined: the
  run is replaced whole and ADR 096 records the residual). **Decision:** go.

### S1-LRS

- **AI Act:** high-risk (Annex III point 3(b); code Μ5). Wellbeing alerts compare patterns of a learner's hand-ins and
  attendance with the school's thresholds and suggest that a counsellor act; an agent may compute them, its output always
  a draft (ADR 097). No model, no emotion inference. The learning record store (Λ3) uses no AI.
- **Personal data:** yes. The times of hand-ins and the marks of attendance read for signals; alerts, their reviews and
  notes, invitations to talk; statements about learning events sent to the school's LRS (pseudonymous by default) and the
  record of what was sent; the LRS's sealed key and secret.
- **Risk:** high. A minor labelled by a pattern, an alert reaching the learner, the family or the teachers unchecked,
  staff reading alerts they have no business with, learning data leaving for a third party with names or without a
  basis. Alerts are read only by the counsellor and the wellbeing alert reviewer of the learner's units, each with its
  signals and thresholds; nothing leaves without a person's review, and an invitation to talk says nothing of the alert;
  statements carry ids and pseudonyms, never a name, a piece of work or a note, only from a school that configured its own
  LRS, and stop at once when paused or removed.
- **Oversight:** people review, dismiss, escalate and route every alert, and configure, pause and remove the LRS; agents
  only raise drafts; every change and refusal is in the audit log.

### TD1-SIM

- **AI Act:** not high-risk. Reflection, insights and the teacher's advisor (ADR 099, code Τ4): the advisor is an agent of
  the L2 framework (fixed rules over counts, governed, its decisions recorded, observe_only) that proposes one technique a
  week to the teacher. It steers the teacher's own training, not a learner's learning: it evaluates no learning outcome,
  assesses no level and decides nothing about a learner, so it is none of Annex III point 3's functions. No emotion is
  inferred; no camera or voice.
- **Personal data:** yes. A teacher's reflections (two taps, the plan's terms, a private note), the insights worked out
  from the class's shared answers (k-anonymous, not stored) and the advisor's weekly records about the teacher.
- **Risk:** medium. Reflections, insights or the advisor's records read by a head teacher would become an appraisal, and an
  indication read as a cause would mislead. They are the teacher's alone (row-level security without a manager rule, no
  operation that names another person, events with ids only, reading not audited); every indication carries its sample,
  its interval and "an indication, not a cause", and small samples are held back; nothing is a score, grade or rank of the
  teacher (`tests/advisor_proposals.js`).
- **Oversight:** the teacher decides whether to follow a suggestion; the advisor only informs; a manager switches the
  feature off per tenant (`tdev.enabled`), which keeps the data; erasure deletes it.

### UI-6

- **AI Act:** no AI system. The screens of phase 6 (the virtual class, the practicum, difficult conversations,
  reflection, insights, the weekly advisor, progress and reviews, observations, practice groups, badges); they add no
  processing of their own. The advisor's suggestion is TD1-SIM's, shown as a suggestion the teacher may set aside.
- **Personal data:** no. They show what the operations of TD1-SIM serve, to whom those operations allow; a teacher's
  training stays on that teacher's own screens, and an observation only on the observer's and the observed teacher's.
- **Risk:** medium. Screens decide what people actually see: no number may read as a score of the teacher (levels in
  words only), and a feature switched off for the tenant (ADR 016) must not show.
- **Oversight:** the owner reviews the screens against this map.
