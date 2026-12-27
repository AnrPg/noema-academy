# ADR 077 · Applications and the waitlist, the enrolment lifecycle, the student record

* **Status:** accepted (2026-12-26); plan task S1-ENR of phase 4 (docs/plan/INSTITUTIONS_PLAN.md; proposal codes Β6, Β8, Β9);
  the owner's choices for the screens of phase 4 (2026-12-24: applications and waitlist as a table with a filter; the
  student record in tabs; a change of enrolment in steps).
* **See:** ADR 018 (invitations and enrolments, which this extends), 075 (units and the roles given in them: "The
  contract"), 016 and 039 (the switch `enrolment`), 023 (erasure and export), 073 (the words of each kind of institution).

## Context

Phase 2 (E1-INV) let people join a tenant with an invitation; an enrolment then only ran or had ended. A school also takes
applications from families who are not members yet, keeps a waitlist, and moves learners through a life: suspended,
withdrawn, graduated, transferred, moved to another section. It keeps a record of each learner with parts that only some
people may see: the office's details, the accommodations a learner needs (which exams read, S1-ASM) and an individual plan.
Those parts are special-category data in many cases (health, disability).

## Decision

### Applications and the waitlist

- An **intake** (`inst.intakes`, `in_…`) is the places a class or a unit (a year group, a section) offers this round,
  whether families may apply (`open`), and how many days an offered place waits (`offerDays`, 1–60, default 14). It names a
  unit or a class (`no_target` otherwise); a class's intake counts in the class's unit. Kept by whoever may manage
  enrolments there (below); read by every member; an open one is read by anyone signed in, so a family sees where to apply.
- An **application** (`inst.applications`, `ap_…`) is made by anyone signed in, who need not belong to the tenant, only
  through `inst.submit_application` (security definer): to an open intake of an active tenant whose switch `enrolment` is
  on (else `intake_closed`). It holds the learner's and the family's details, **sealed** (below).
- Its life: `submitted → offered | waitlisted | declined`; `waitlisted → offered | declined`; `offered → enrolled` (the
  family accepts the offer's code) `| lapsed` (it ran out) `| declined` (the school takes it back). `enrolled`, `declined`
  and `lapsed` are final (`application_closed`). Every decision has a **reason**, sealed, which the office reads and the
  family does not.
- **An offer** is a one-use learner invitation (ADR 018) into the intake's class, or into a class of the intake's unit the
  office picks (`class_outside` otherwise), waiting `offerDays`. Accepting it makes the membership and the enrolment as any
  invitation does; the database marks the application `enrolled` and names the learner and the enrolment
  (`inst.enrolment_from_offer`), and the enrolment names its application. An offer with no free place is refused
  (`no_place`: waitlist instead).
- **Places:** an intake's places less the learners whose running enrolments count in it (its class, or its unit and every
  unit below) and the offers still open (`inst.intake_taken`, a count only).
- **The waitlist** is per intake, in the order applications joined it. **When a place frees up, the first in line is
  offered it**: after a withdrawal, a graduation, a transfer or a change of section that leaves the intake's part of the
  school, an offer taken back, more places, or `enrol.promote_from_waitlist`; offers that ran out lapse first and free
  their places (their invitations are revoked). Nothing else is decided without a person.

### The enrolment lifecycle

- An enrolment (`inst.enrolments`, ADR 018) now has a **state**, a **revision**, the **unit** it counts in (its class's unit
  in the tree, else its application's), the application it came from and the enrolment it continues:

  ```
  active ──suspend──▶ suspended ──resume──▶ active
  active | suspended ──withdraw──▶ withdrawn
  active ──graduate──▶ graduated
  active ──transfer──▶ transferred   (to a class of this school: a new enrolment continues it; to another school: it ends)
  active ──change_section──▶ moved   (a new enrolment in the other section continues it)
  withdrawn | graduated | transferred | moved ──archive──▶ archived
  ```

  `active` and `suspended` run (`until` is null: a check of the table); the others have ended. A suspension may say until
  when (`until_past` otherwise).
- **Every change needs a reason** (`reason_missing`); it is kept in the history sealed, with who changed it, from and to
  which state and class, and where a transfer went.
- **A change the lifecycle does not allow is refused with a reason in plain words**: `input.constraint` with `params.rule`
  (one of `ENROL_RULES`, src/contracts/enrolment.ts) and the state and action; the English message says why and what to do
  instead ("A suspended enrolment can't be graduated: resume it first, then try again"); the screens show
  `inst.enrol.problem.<rule>` of i18n/inst-enrol in the person's language (en, el, ru, de, fr). The rules: `not_learner`,
  `already_suspended`, `not_suspended`, `suspended_first`, `ended`, `archived`, `still_running`, `same_class`, `other_part`
  (a change of section stays within one part of the school: both classes' units under the same parent; transfer
  otherwise), `class_unknown`, `no_target`, `until_past`. Each answer lists the actions the enrolment allows now
  (`allowed`), so a screen greys out the rest.
- The state machine is pure (src/features/enrolment/domain/lifecycle.ts); the application loads, asks and keeps, at the
  revision the caller read (`state.stale_revision`).
- An enrolment ended by the end of a membership (031) ends as `withdrawn` (a trigger of 043 keeps its state in step).

### Who

- **The office**: owner, admin and staff hold `enrolment.manage` tenant-wide (staff gained it: "keeps applications,
  enrolments and the office part of learners' records"). A role given in a unit allows it there and below (ADR 075; the
  built-in unit roles admin and staff allow it), towards the intakes, applications and enrolments that count in those
  units; a transfer or a change of section asks for it where the learner goes too. Offering a place makes an invitation, so
  the office (or a teacher) does it: staff may now make, see and revoke learner invitations. The operation
  `enrol.create_invitation` lets them as the database does, into any class placed in the school's tree too.
- **Support staff**: `record.support` (owner and admin tenant-wide; a role the school defines and gives in a unit, e.g.
  "Learning support") keeps the accommodations and the individual plan.
- Row-level security says the same (`learnerMay`, `inst.person_may_for_learner`: a manager, or a role given in a unit above
  one of the learner's running enrolments, or — for reading — a teacher of a class the learner is in now).

### The student record: who sees what

| part | reads | changes |
|---|---|---|
| details (names, date of birth, number, contact, home languages, emergency contacts) | the learner, their guardians, the office | the office |
| guardians (contact, relationship, responsibility, reports, emergency, order) | the learner, their guardians, the office | the office |
| accommodations | the learner, their guardians, support staff, the learner's teachers now | support staff |
| individual plan | the learner, their guardians, support staff; the learner's teachers when it is shared with them (`audience: teachers`) | support staff |
| history | the learner, their guardians, the office, a role in the unit it counted in | (the lifecycle) |

`enrol.get_record` answers each part only to those it is for, and says which parts the caller may read and change
(`readable`, `writable`). A guardian linked as a member gets the relation `guardian_of` (ADR 015), so they see what a
guardian sees.

### Accommodations as data for exams

An accommodation is structured, so an exam applies it (S1-ASM): its kind (`extra_time` with a percentage 5–200,
`larger_text` with a size 110–400 %, `reader`, `scribe`, `separate_room`, `rest_breaks` with minutes per hour,
`assistive_technology` with the tool, `alternative_format`, `other`), where it applies (`exams`, `classwork`), from and
until (days), what it rests on, and **what of the measured skill it may change** (`alters`: reading, writing, spelling,
calculation, speaking, listening, speed; by default a reader alters reading, a scribe writing and spelling, extra time
speed). `measurementFlags(accommodations, measures)` (domain/record.ts) says, for an assessment that measures some of
these, which accommodations change what is measured: the flag S1-ASM shows and a person decides on.
`readAccommodations(tx, cipher, tenant, learner)` (application/life.ts) gives them to S1-ASM under the caller's rights.

### Field encryption

- Every sensitive value — an application's details and decision, every reason of the history, the record's details,
  accommodations and plan, a guardian's contact — is **sealed before it is stored** by the port `FieldCipher`
  (src/ports/field-cipher.ts): AES-256-GCM with a random IV, the context (tenant, row, part) bound as additional data, so a
  sealed value moved to another row or part does not open (src/adapters/crypto/aes-gcm-cipher.ts). The database, a backup
  or a reader of a table sees no names, needs or reasons; the columns check that they hold `fe1.…` values.
- The keys: `NOEMA_RECORD_KEYS` (`id:base64,…`, 32-byte keys), a secret of the API's deployment; the first seals, every one
  opens what it sealed, so a key is rotated by putting a new one first. A server with a database and no keys answers the
  operations that seal or open with `dependency.unavailable` (`no_key`); one without a database (tests, a demo) uses a key
  of its process.
- **Rotation** (phase-4 review S1-18). `tools/reseal_records.mjs`, run as the database's owner, counts the values each
  key id seals in every sealed column (`SEALED_COLUMNS` of `src/adapters/postgres/record-reseal.ts`, which
  `tests/erasure_columns.py` keeps whole) and, with `--apply`, seals every value another key sealed again with the
  ring's first key, each with the context it was sealed for, in short transactions and only where the value is still
  the one read. An old key leaves the ring once its count is 0, so a leaked key stops being useful.
- Events carry ids only (no names, reasons, kinds of need).

### The switch, erasure and export

- Behind the tenant's switch `enrolment` (039; the settings registry's `enrolment.enabled`): off, every operation here is
  refused with `switched_off` and no family applies; invitations (ADR 018) still work; the data stays.
- A person's history, the applications they made or that enrolled them, their record's parts and guardian links are
  deleted with their erasure; the names they left on others' records are anonymised; all of them are parts of their export
  (sealed as stored).

### The contract

- Migration 043_enrolment_life.sql: the new columns of `inst.enrolments` (`state`, `unit_id`, `application_id`,
  `previous_id`, `suspended_until`, `revision`, `updated_at`; `invitation_id` may be null), `inst.intakes`,
  `inst.applications`, `inst.enrolment_changes` (`ec_…`), `inst.student_records`, `inst.accommodations`,
  `inst.individual_plans`, `inst.guardian_links` (`gl_…`); the functions `inst.person_may_for_learner`,
  `inst.learner_places`, `inst.intake_taken`, `inst.submit_application`; row-level security generated from
  `TABLE_POLICIES` (090).
- `EnrolmentStore` gains `enrolmentsOf`, `learnerPlaces`, `startEnrolment`, `saveEnrolment`, `addChange`, `changes`,
  `saveIntake`, `intake`, `intakes`, `intakeTaken`, `submitApplication`, `application`, `applications`, `saveApplication`,
  `recordPart`, `saveRecordPart`, `guardianLinks`, `saveGuardianLink` (memory and Postgres, in its contract).
- Operations (17): enrol.set_intake, list_intakes, submit_application, list_applications, decide_application,
  promote_from_waitlist; enrol.suspend, resume, withdraw, graduate, transfer, change_section, archive, get_history;
  enrol.get_record, update_record, link_guardian. None is served to agents over MCP with a learner's record.
- Events: IntakeSet (new), ApplicationSubmitted, ApplicationDecided, WaitlistPromoted, EnrolmentSuspended,
  EnrolmentChanged (resume, change of section), EnrolmentWithdrawn, StudentGraduated, EnrolmentTransferred,
  EnrolmentArchived, StudentRecordUpdated (with the part: an exam listens for `accommodations`), GuardianLinked.
- **Retention** (phase-4 review S1-08). An application declined or lapsed, with the family's sealed details, goes one
  admission cycle after the decision: the retention category `applications` (default 365 days, 90 to 1825, counted from
  the decision). An application that led to an enrolment stays with the learner's record.

### Review round 1 (S2-06)

- **An intake's last place is offered once.** Each application's revision guards that application only, so two offers
  made at once (or a waitlist promotion beside a manual offer) could both count the same free place. Counting an intake's
  places (`EnrolmentStore.intakeTaken`) now takes the intake's lock until the transaction ends — on PostgreSQL a
  transaction-scoped advisory lock on `inst.intake:<tenant>:<intake>`, as office hours do for a slot; the memory adapter runs
  one unit of work at a time already. Every path that offers or registers counts first (a decision, a promotion from the
  waitlist, a course registration), so the second waits for the first offer to commit and then counts it. The contract
  test runs two such units of work at once.

### Review round 2 (S2-R2-07)

- **Intakes are locked before they are counted, in one order (S2-R2-07).** Counting (`intakeTaken`) takes no lock any more;
  the paths that offer a place lock first (`EnrolmentStore.lockIntakes`, the intakes' ids sorted, the same advisory
  locks), then count: a decision that offers, a promotion from the waitlist, a registration in a section. Reads that only
  count (eligibility, reports) lock nothing, and two paths that need two intakes take them in the same order, so they
  cannot wait on each other.

## Consequences

- Phase 2's invitations stay the one way into a tenant; an offered place is one of them.
- Exams (S1-ASM) read accommodations as data and flag those that change what is measured; the operation the plan names
  for them there (`enrol.set_accommodation`, event AccommodationChanged) can write the same part of the record.
- A copy of the database without the keys holds no learner's details, needs or reasons.
- The family's view of a waitlist is its own application; the place in line is the office's.
