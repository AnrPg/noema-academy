# ADR 100 · Teacher progress as derived records, peer observation, practice groups and training badges

* **Status:** accepted (2026-12-26); plan task TD1-SIM of phase 6 (docs/plan/INSTITUTIONS_PLAN.md, code Τ5), part 3: the
  teacher's progress and community. The owner's rules for phase 6 hold: training is the teacher's own (no manager reads a
  teacher's progress, badges, observations or study, not even counts), practice is not audited (refusals are), no score
  and no ranking of teachers, no emotion inference, no knowledge graph and no strategy loadouts; replace rather than layer.
* **See:** ADR 010 (contexts: C10 credentials, C18 teacher development), 016 and 039 (the switch `tdev`), 033 and 060
  (lesson plans), 049 (the tenant's settings and subjects), 062 (rehearsals, simulations, a scenario and a seed count once),
  063 (diagnostic competence), TH1-NOT (notifications), C1-CRED (signing and offering credentials).

## Context

Phase 3 gave the teacher rehearsals and simulations and a progress figure computed on every read (completed, minutes,
terms, scenarios: ADR 062). Phase 6 asks for progress per training unit that is fast to read, keeps its history and can be
explained (which engine computed it, when, from which rows), a spaced review of what was learned, peer observation with a
common rubric, practice groups per subject, and badges a teacher may later carry elsewhere (Open Badges 3.0).

## Decision

### Progress as derived records

- **The raw rows stay the source of truth**: the runs (`inst.tdev_simulations`, ADR 062), the teacher's own published,
  unarchived lesson plans (`inst.lesson_plans`, when the switch `plan` is on) and the new **study entries**
  (`inst.tdev_studies`: a unit learned or reviewed, at a time; `tdev.record_study`, event `TrainingUnitStudied`).
- **A progress record** (`inst.tdev_progress`) is folded from them by a versioned, pure engine
  (`src/features/teacher-dev/domain/progress.ts`, `PROGRESS_ENGINE = 'tdev-progress@1'`): its unit, the engine, when it
  was computed, through which source time, its state and its sources (the ids of the runs, plans and study entries it
  came from). Records are never changed: the latest per unit is current, the older ones are its history
  (`tdev.get_progress` with `unit` answers it). Unit `''` is the overall record (runs completed, minutes, terms,
  scenarios) that replaces phase 3's computed progress: `tdev.get_rehearsal`'s `progress` now reads it (ADR 062 is
  updated), one fold instead of two.
- **The head** (`inst.tdev_progress_heads`, one per teacher) keeps the engine and a stamp of the sources (the count and
  latest change of the runs, study entries and plans). A read compares it with the sources' own stamp and the engine in
  force: equal, it answers the kept records; different (new source rows, or a new engine version), it folds again and
  appends only the records that changed. So a new engine recomputes everything and the old records stay as history.
  Two folds of the same teacher at once (the training home asks for the rehearsal and the progress side by side) wait
  for each other on a lock held to the end of the transaction (`lockProgress`, an advisory lock per tenant and teacher
  on PostgreSQL), and the second reads the head again, so it appends nothing the first already did (review R2-01). A
  read writes no event (records are derived, not facts) and no audit entry (practice is not audited).
- **Units are the pedagogy catalogue's terms** (the newest release's; their names in the reader's language). Per unit:
  `learned` (first study entry), `practised` (runs that practised the term, each scenario and seed counted once, ADR
  062), `applied` (the teacher's own published plans whose pedagogy names the term), `reviewed` (spaced reviews done).
  Never a score; no ranking; nobody but the teacher reads it.
- **Spaced review**: five steps due 1, 3, 7, 16 and 35 days after learning (`REVIEW_DAYS`) when each earlier step was
  done on time; a late review keeps the gap to the next step (due = the day the last step was done + the gap). UTC days,
  deterministic: a step is due at the start of its day and the first review entry at or after it does it; a review before
  it is due is kept as a source but does no step. `tdev.get_progress` answers the units due now; a review of a unit
  never learned is refused (rule `not_learned`).

### Training badges

- A **TeacherBadge** (`inst.tdev_badges`) is issued once per unit and criteria version (`BADGE_CRITERIA = 'tdev-badge@1'`):
  the unit learned, practised in at least two counted runs, and its first review done. It is issued only by the command
  that completes the criteria (`tdev.record_study`, `tdev.complete_episode`, `tdev.submit_diagnosis`), never by a read,
  with the event `CredentialIssued` (C10's, `noema.cred.CredentialIssued.v1`, ids only: `credentialId`, `kind`
  `tdev.badge`, `unit`) and the record it came from.
- Its body is an **unsigned Open Badges 3.0 `OpenBadgeCredential`** (VC 2.0 context, issuer the tenant, subject the
  person as URNs, an `Achievement` of type `Competency` with name, description and criteria, and the five languages under
  `noema:texts`). Signing and offering it to a wallet is C1-CRED's; no C1-CRED code exists yet, so the schema of
  `CredentialIssued` stays open for its fields.

### Peer observation

- `tdev.request_observation` (event `ObservationRequested`): the teacher observed asks a colleague of the tenant's teaching
  staff (owner, admin or teacher; `peer`) or a mentor (`mentor`: the app has no mentor role, so it is a kind of request)
  to observe, optionally a lesson of a class they teach or one of their lesson plans, with the rubric's criteria to look
  at (`focus`; all when none). Nobody observes themselves (rule `self`). **A lesson is named by its class and when it
  starts** (`classId` and `lessonAt`, both or neither, rule `lesson`): a meeting of the class's timetable (docs/adr/080),
  or any time within 400 days (rule `lesson_time`), of a class the person teaches (rule `not_your_lesson`). UI-6 replaced
  the attendance sheet's id (`lessonId`, docs/adr/081) the first version took: a sheet exists only once attendance is
  opened, so a lesson still to come could not be named. The class's and the plan's titles are copied into the request
  (`classTitle`, `planTitle`), as the lesson's start is, because the observer may read neither the class nor the plan.
  A plan named is one the person made or a plan of a class they teach (rule `not_your_plan`), never a discarded one
  (rule `discarded`), and a plan of the lesson's class when a lesson is named too (rule `plan_class`), as for a
  reflection (docs/adr/099).
- `tdev.submit_observation`, by the observer only (rule `not_observer`), once (rule `answered`), with the revision read:
  per criterion of the focus a level 1…4 and what was seen, and a free comment (event `ObservationSubmitted`); or a
  decline (event `ObservationDeclined`, a new event: a decline is a different fact from an answer). No overall score.
- **The common rubric is data** (`src/features/teacher-dev/domain/observation-rubric.json`, format
  `noema.tdev-rubric/1`, version 1.0.0): six criteria, each tied to catalogue terms (a test checks they exist), four
  descriptive levels per criterion, in English, Greek, Russian, German and French. An observation keeps the rubric
  version it was asked with; a new version refuses an old request's answer (rule `rubric_changed`).
- `tdev.list_observations` (a query, added because the two parties need to find what was asked of them and by them): the
  caller's observations as observed (`asked`) and as observer (`askedOfMe`), the rubric, and colleagues from the caller's
  practice groups as suggested observers. `tdev.find_colleagues` (a query, added with UI-6 for "Someone else": a mentor
  or colleague outside one's groups): the teaching staff whose name holds the text asked (at least two characters), the
  caller left out, at most 20, names only (`CommunityStore.findColleagues`, the security-definer
  `inst.tdev_find_colleagues`, answered only to the teaching staff, as `inst.tdev_colleagues`).
- **Only the two read it** (row-level security: person observed or observer). Both are told through the notifications
  (TH1-NOT, kind `tdev.observation`, e-mail by default, its link the observation's own screen,
  `#/inst/teaching/training/observe/<id>`): the observer when asked, the teacher observed when it is answered or
  declined.
  Its params are the observation's id and what happened (`event`: `requested`, `submitted` or `declined`,
  `OBSERVATION_EVENTS` in src/contracts/notify.ts), so the list item, the e-mail and the push choose their words by it
  (an ICU `select`) instead of hedging; still no name and no text of the observation.
- Colleagues' names come from `inst.tdev_colleagues` (security definer: a teacher may not read others' memberships), only
  for the tenant's active teaching staff and only to them.

### Practice groups

- One group per subject in a tenant (`inst.tdev_practice_groups`, the subject folded: case, accents, spaces), made by its
  first member: `tdev.join_practice_group` (event `PracticeGroupJoined`, `created` when it made the group). Added with it
  because a member must be able to stop: `tdev.leave_practice_group` (event `PracticeGroupLeft`) and
  `tdev.list_practice_groups` (the groups, their members, and the tenant's subjects from its settings to start one).
- Open to the tenant's teaching staff, who see the groups and who is in each; nothing of a member's training is visible
  there. A group is the pool of suggested observers.

### Erasure and export

- Erasure (`006_retention.sql` and the memory adapter): the person's study entries, progress records, head, badges and
  memberships go, with the observations of their own lessons and those asked of them not yet answered. An observation
  they answered stays for the teacher observed (it is that teacher's record of their lesson), with the observer
  anonymised (`observer_id` → `erased:<request>`); a group they created stays, its `created_by` anonymised.
- Export (`EXPORT_PARTS`, `028_iam.sql`): `tdev_studies`, `tdev_progress`, `tdev_progress_heads`, `tdev_badges`,
  `tdev_observations` (both sides), `tdev_practice_groups` (the groups the person started: who started a group, its
  subject and when are theirs, as erasure anonymising `created_by` says) and `tdev_group_members`.
- Every write checks the erasure lock (trigger `inst.tdev_community_write_allowed`). Everything is behind the switch `tdev`.

### The screens of observation and practice groups (UI-6, the owner's phase 6 choices, 2026-12-26)

- Under the Teaching section's Training (`src/features/teacher-dev/ui`, `build/inst-training.js`): the observations hub
  (`#/inst/teaching/training/observe`: to observe, received, asked and waiting, answered by you), asking for an
  observation (`…/observe/ask`), one observation (`…/observe/<id>`, the notification's link) and practice groups
  (`#/inst/teaching/training/groups`). Every screen says who reads it ("Only you and …"); no score in numbers anywhere.
- **Asking** — "A · One form" (who: colleagues from your groups, or "Someone else" found by name; a lesson of your
  timetable's next two weeks or one of your plans; up to three criteria, none meaning all; "as my mentor"), and
  "C · From a lesson" as a second view of the same screen (your lessons by day; a lesson opens a sheet with who and the
  focus as chips). A lesson plan's ⋮ menu offers "Ask for an observation" with the plan filled in. The mockup's free
  message is left out: the request has no message (a note goes through Messages).
- **Observing** — "B · The whole form" (each criterion of the focus with its four described levels and what was seen,
  a comment, Send, Save for later, Decline) and "C · Notes during, levels after" as a second view; both share one draft
  kept on the observer's device (`localStorage`, `noema-inst:tdev-obs:<person>:<tenant>:<observation>`) until it is
  sent or declined, so it is never on the server before the observer sends it. A decline gives no reason (the operation
  takes none).
- **Received** — "A · Read, then act": each criterion with its level drawn as four marks and read as words, the
  rubric's descriptor, the evidence and the comment; Thank and Reply write to the observer through Messages
  (`comm.send_message`, the school's messaging rules apply); Make it a goal starts a rehearsal of the chosen criterion's
  catalogue terms (`tdev.start_rehearsal`), the training's own way to practise.
- **Practice groups** — "B · Mine, then discover": your groups as cards (the members, Ask to observe, Leave), the other
  groups to join, and Start a group for a subject. The mockup's "available to observe" switch is left out: a group is
  the pool of suggested observers, and each request can be declined.
- A screen's second view is a row of pressed buttons ("View"); the owner's choice is the default and the choice is not
  remembered, as no other screen remembers one.
  It is the one View control of the training screens (docs/adr/098 §The screens), so the address's `view` may open a
  view here too.

### Operations and storage

- Operations (`src/contracts/operations/catalog/tdev.ts`, noema-api, scopes `tdev:read` / `tdev:write`, audiences teacher
  and admin): `tdev.get_progress`, `tdev.record_study`, `tdev.request_observation`, `tdev.submit_observation`,
  `tdev.list_observations`, `tdev.find_colleagues`, `tdev.join_practice_group`, `tdev.leave_practice_group`, `tdev.list_practice_groups`.
- The port `CommunityStore` (`src/ports/tdev-community.ts`, `TenancyTx.tdevCommunity`), memory and PostgreSQL adapters,
  contract tests; tables in `cloud/sql/institutions/062_tdev_community.sql` with their policies in `TABLE_POLICIES`.
- The gate is `tests/teacher_community.js`.

## Consequences

- Progress reads are a stamp comparison in the common case; history and explanation come for free; a new engine version
  is a recompute, not a migration.
- The overall progress of ADR 062 now lives in a derived record; a run's completion may issue badges in the same unit of
  work.
- A badge exists before it is signed; C1-CRED adds signing and the offer without changing the record.

## Alternatives considered

- **Compute progress on every read** (phase 3's way). Rejected: no history, no explanation, slower as runs grow.
- **A progress score or level per unit.** Rejected: the owner's rule (no score, no ranking).
- **Issue badges on read.** Rejected: a read would emit events and write facts; the command that completes the criteria
  issues them.
- **Delete an observation an erased observer answered.** Rejected: it is the observed teacher's record of their lesson;
  the observer is anonymised instead.
- **A mentor role.** Rejected for now: `mentor` is a kind of observation; nothing else of the app needs the role.
