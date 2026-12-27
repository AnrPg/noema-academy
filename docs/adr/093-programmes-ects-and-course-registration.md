# ADR 093 · Programmes, ECTS and course registration

* **Status:** accepted (2026-12-26); plan task U1-PROG of phase 5 (docs/plan/INSTITUTIONS_PLAN.md, code Β7; the design
  row Β7: CourseEnrolment, EnrolmentWindow, a Specification for prerequisites, capacity with a row lock and the
  registration window; settings `enrolment.window` and `enrolment.capacity_policy`); the owner's decisions that hold for
  every phase (the app is unreleased: replace, do not layer; no knowledge graph; an AI's output needs a person's approval;
  aggregate views need groups of at least five; every user-visible noun through the tenant's own words). ECTS as the
  ECTS Users' Guide 2015 counts them (credits per course unit, 60 a full-time year, 30 a semester).
* **See:** ADR 002 (hexagonal architecture), 010 (contexts: C3 enrolment), 011 (the operation registry), 016 and 039 (the
  settings registry and the switches), 029 (body limits), 073 (the tenant's own words), 075 (S1-HIER: the tree, its roles
  and the calendar's terms), 077 (S1-ENR: intakes, applications and the waitlist, the enrolment lifecycle, the history),
  094 (the CASE 1.1 import of the same task).

## Decision

### The catalogue: courses and programmes

- A course (`co_…`, `inst.courses`) is an entry of the tenant's catalogue: a code (once in the catalogue), a title, its
  ECTS credits (0.5 to 60, in halves) and its prerequisites (the courses a learner must have completed first, all of them;
  at most 20; never the course itself and never a circle, checked against the whole catalogue on every change). A retired
  course takes no new sections and no registrations; what was earned in it stays. A course may belong to a unit of the
  tree (a department); null is the institution's.
- A programme (`pg_…`, `inst.programmes`) is a programme of study: a code, a name, the ECTS it asks for in all (1 to 720),
  the most a learner of it takes in one term (`maxTermEcts`, 1 to 90; 30 by default, a full-time semester) and its
  courses, each compulsory or elective, each once. A learner is admitted to a programme (`inst.programme_members`, one
  running admission per programme and person).
- enrol.define_course, enrol.list_courses, enrol.define_programme, enrol.list_programmes and enrol.admit_to_programme keep
  them. They are not in the plan's list for the task (which names the three operations of registering), but registering
  needs a catalogue that something writes and reads: these are the minimum, with no screens (UI-5 builds them). The
  office (owner, admin, staff) writes them, or a role that allows `enrolment.manage` in the unit that keeps the course or
  programme; every member reads the catalogue.

### Sections and their seats: S1-ENR's intakes

- A section is a class of the tenant (the class spaces of phase 2) offered as a section of a course, for a term of the
  school's calendar (S1-HIER) or none: `inst.course_sections`, one per class. enrol.offer_section offers it with its
  places, and keeps its seats as an intake of S1-ENR (ADR 077) named after the course and the class, closed to outside
  applications: the intake counts the running learner enrolments in the class and the offers still open, and keeps the
  waitlist. A CourseEnrolment is an enrolment of `inst.enrolments` whose class is a section: the history, the student
  record and the lifecycle stay S1-ENR's. Nothing is duplicated.
- The office places the class where it can find it: a class it does not teach is one placed in the school's tree.

### The settings of registration

- Three settings of the registry (ADR 016), each kept per tenant, per programme (the window only) and per section in
  `inst.registration_settings` and resolved by the registry's resolver (the narrowest level set wins; a lock binds the
  levels below):
  - `enrolment.window`: the days registration is open, `opens` and `closes` both included, and `dropUntil` (the last day
    to drop; else the window's close). Days in the tenant's time zone (its org settings). None set: registration is
    closed (`window_unset`), so a section never opens by accident.
  - `enrolment.capacity_policy`: what a full section does: `hard` refuses, `waitlist` (the default) puts the learner on
    its waitlist, `overbook_percent` takes more first.
  - `enrolment.overbook_percent`: how far a section is overbooked under that policy (0 to 100 %, 10 by default).
- enrol.set_registration_setting sets one (the office); the window a learner meets is the section's, else the
  programme's (the programme that holds the course and the learner is admitted to), else the tenant's.

### Registering: a Specification, the last seat under a row lock

- `src/features/enrolment/domain/registration.ts` is the Specification: the class is a section, the course is not
  retired, today is inside the window, the learner is not registered in the course (nor waiting for this section) and has
  not completed it, every prerequisite is completed, and the term's ECTS stay within the limit (the learner's running
  courses of sections of the same term, plus this one, at most the programme's `maxTermEcts`, else 30). Every reason
  that fails is told, in that order, as a rule code with flat params (`window_not_open` with `opens`, `ects_over_limit`
  with `ects` and `limit` …); the seats come last.
- enrol.check_eligibility answers the outcome (`enrol`, `waitlist` or `refuse`) with the reasons, the seats and the
  term's ECTS, changing nothing; the learner asks for themself, the office for any learner.
- enrol.enrol_in_section checks the same and then registers under the section's row lock: the SQL function
  `inst.enrol_in_section` (security definer) locks the section's row (`select … for update`), counts the running
  enrolments and open offers of its class and enrols only if a seat is free, so two learners for the last seat never
  both get it (the memory adapter runs one unit of work at a time). The function is also the row rule: it registers the
  learner themself, or anyone for the office or a role allowing `enrolment.manage` in the class's unit, and only a member
  who is a learner; a teacher registers no one. A full section under `waitlist` puts the learner on its waitlist:
  `inst.join_section_waitlist` keeps an application of S1-ENR of the new kind `registration` on the section's intake
  (once per learner while it waits); S1-ENR's promotion offers the freed seat to the first in line (an invitation the
  learner accepts). Only the learner joins a waitlist; the office registering someone into a full section is told
  `section_full` with `waitlist: true`.
- enrol.drop_section: the learner (or the office) drops a running registration until `dropUntil` (else the window's
  close), at the revision read; `inst.drop_section` ends it in the new state `dropped` with a history line of the new
  action `drop` and the sealed reason (the learner's words, or the code `section_dropped`). After the drop period the
  office withdraws instead (enrol.withdraw), which stays on the record as a withdrawal.
- A drop does not promote the waitlist by itself: S1-ENR's promotion runs where the office acts (enrol.withdraw …, or
  enrol.promote_from_waitlist). A learner's drop in the drop period is frequent and the office promotes when it closes
  the period; making the drop promote is a decision left to the screens of UI-5.
- A seat someone waits for is not free (phase-5 review S1-08): eligibility counts a section's free seats as its
  capacity less the places taken and less the other learners in its registration line (waitlisted or submitted), and
  `inst.enrol_in_section` counts them too under the section's lock; so a seat freed by a drop stays for the first in
  line, whom the office offers it, and a learner who registers meanwhile joins the line behind them (or is told
  `section_full`, with `waiting`, under the other policies). Any active member may know how many wait
  (`EnrolmentStore.intakeSeats`, `inst.intake_waiting`, security definer), not who; enrol.list_sections shows those
  seats as not free, and a learner's place in line counts everyone waiting.
- A learner's registrations run one at a time (phase-5 review S1-21): enrol.enrol_in_section takes a lock on the
  tenant and learner (`ProgrammeStore.lockRegistrations`, `inst.lock_registrations`: a transaction-scoped advisory
  lock) before it reads their running courses, so two registrations at once (two tabs, a basket registering every
  section) cannot both pass the term's ECTS limit or take two sections of one course.
- Refusals are `input.constraint` with `params.rule` (and `rules`, every rule that failed), audited with their rule;
  their words are `inst.enrol.problem.<rule>` in i18n/inst-enrol in English, Greek, Russian, German and French
  (`REGISTRATION_RULES` and `CATALOGUE_RULES` in src/contracts/programmes.ts, part of `ENROL_RULES`). The nouns in them
  are the tenant's own words (ADR 073): `{courseWord}`, `{programmeWord}`, `{classWord}`; the terms `course`, `courses`,
  `programme`, `programmes` join `ORG_TERMS` (a university says course unit and degree programme by default).

### Completion and the read port of U1-GRAD

- A course is completed when the learner's enrolment in one of its sections ended `graduated` (enrol.graduate, S1-ENR),
  archived since or not (its history has the graduation); its ECTS are then earned, each course once.
- `ProgrammeStore.progress(tenant, person)` (and `readProgrammeProgress` in the application, behind
  enrol.get_programme_progress) gives the learner's programmes, every course registration the asker may read (running,
  completed, dropped …), the courses completed and the ECTS earned: the clean read U1-GRAD builds on. The learner reads
  their own, the office and the learner's guardians and teachers as the row rules of enrolments allow.

### The contract

- Migration 057_programmes.sql: the five tables above and `inst.case_links` (ADR 094) with row-level security generated
  from `TABLE_POLICIES` (src/contracts/authz.ts, the rule `registrarOrUnit`); the functions `inst.enrol_in_section`,
  `inst.join_section_waitlist`, `inst.drop_section`; the state `dropped`, the history action `drop`, the application
  `kind` (admission, registration) added to S1-ENR's checks; the feature `programmes` added to the switches.
- Ports `ProgrammeStore` (src/ports/programmes.ts) and `CaseLinkStore` (src/ports/case-links.ts), with memory and Postgres
  adapters and their contract (src/ports/contract/programmes.contract.ts, the race for the last seat included).
- Operations: enrol.define_course, enrol.list_courses, enrol.define_programme, enrol.list_programmes,
  enrol.admit_to_programme, enrol.offer_section, enrol.set_registration_setting, enrol.check_eligibility,
  enrol.enrol_in_section, enrol.drop_section, enrol.get_programme_progress. Events (ids only): CourseDefined,
  ProgrammeDefined, ProgrammeAdmitted, SectionOffered, RegistrationSettingSet, EnrolmentActivated, RegistrationWaitlisted,
  EnrolmentDropped.
- Every operation is behind the tenant's switches `enrolment` and `programmes` (off: refused with `switched_off`, the
  data stays); the setting `programmes.enabled` turns it off for a tenant or the platform.
- Erasure and export: a person's places in programmes go and are part of their export; their name on the courses,
  programmes, sections, settings and admissions they wrote stays for the school, anonymised. Their section enrolments are
  S1-ENR's (erased and exported with the enrolments).
- The gate is tests/enrol_window.js (over the bus in memory; with NOEMA_TEST_DATABASE_URL eight learners race for the last
  seat on PostgreSQL), run by tests/run_e2e.sh and by tests/rls_isolation.py.

## Consequences

- UI-5 builds the screens: the catalogue, the section's seats and waitlist, the window, the learner's registration and
  their programme's progress.
- U1-GRAD reads completion and ECTS earned through `ProgrammeStore.progress`; it does not read the tables itself.
- A school without programmes keeps S1-ENR's flows as they were: an application of kind `admission` is the one it had.
