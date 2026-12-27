# ADR 081 · A class at work: standing groups, video links, live lessons with one shared state, attendance

* **Status:** accepted (2026-12-26); plan task S1-CLS of phase 4 (docs/plan/INSTITUTIONS_PLAN.md, codes Γ2, Γ5, Γ6, Γ7);
  the owner's choices for the screens of phase 4 (groups in two tabs with an overlay to make or change a group; the live
  lesson's question and answer bars, with the other views in their places; attendance as a tap list, with a button to
  send the check-in QR and one for a summary view).
* **See:** ADR 018 (class spaces), 039 (group work of an assignment), 045 (the gradebook), 075 (units and the roles given in
  them; the two points it left for this task), 076 (a class's staff), 016 (feature switches), 013 (events), 014 and 015
  (row-level security and authorisation).

## Decision

### One place for a class's unit: the tree

- A class's place in a school is **its own unit of kind `class` in the tree** (`inst.org_units.class_id`, ADR 075).
  The column `inst.class_spaces.unit_id`, which nothing filled, is dropped (047). `ClassSpace.unitId` is read from the tree
  (the unit that names the class) and `ClassroomStore.createSpace` takes it null: a class is placed with
  `SchoolStore.createUnit`, never through a column of its own.
- `class.create_space` with `unitId` names **the unit the class goes under**: in the same unit of work the class is made and
  its unit is created there, checked as `org.create_unit` checks a new unit (the switch `school` on, `unit.manage` in that
  unit or above, where a unit may sit), with both events (`ClassSpaceCreated`, `OrgUnitCreated`). Without it the class has
  no place yet, and a manager places it with `org.create_unit` (kind `class`, `classId`).

### Whoever oversees a class reads it

- A role given in a unit that allows `learner.view` there (a head of department, a unit's admin or teacher: ADR 075) now
  **reaches the classes below it**: the row rule `oversees` (`inst.person_oversees_class(tenant, class)`: the person may
  `learner.view` in the class's unit or a unit above it while the switch `school` is on, or manages the tenant) lets them
  read the class, its members, stream, Roadmaps and staff, and everything of this task. It never lets them change
  anything: running a class stays its teachers' and the tenant's managers'.

### Standing groups

- A class's **standing groups** (`inst.class_groups`, `cg_…`; tables, lab teams, reading groups) are separate from an
  assignment's groups (ADR 039) and built on their rules: 1 to 10 learners a group, the same seeded shuffle. A learner is in
  **at most one active group** of a class (checked in the class's lock by a trigger). A group is changed at its revision or
  dissolved (then it never changes again). The teacher's screens may copy them into an assignment's groups
  (`assign.form_groups` takes the members).
- **Groups the app proposes** (`class.auto_group`, pattern Strategy) come from what the learners know — the class's
  gradebook (ADR 045: the entries that count, the final grade or an outcome's mean): `mixed` (each group spans the levels,
  dealt out in snake order; with an outcome, each group has someone who masters it), `same_gap` (those whose weakest outcome
  below the class's mastery threshold is the same work together; no gap, and no grades yet, apart) and `random`. **Each
  proposed group carries its reason** (`GROUP_REASONS`, worded in `inst.class.group.reason.<code>`). The proposal is a
  **preview** by default and changes nothing; the teacher forms it with the same seed (the same seed gives the same
  proposal), and `replace` dissolves the class's active groups first. Nothing reaches a learner before the teacher forms
  the groups.

### Video links

- A **video link** (`inst.class_video_links`, `vl_…`) is an https address of a meeting in an **outside app** (Zoom, Meet,
  Teams, Webex, Jitsi, BigBlueButton, Whereby, or another; the provider read from the host): the class's standing link (one
  at a time) or one lesson's (with its start and end, 12 hours at most). The app hosts, records and streams **no video**
  (no camera or voice in the app: the owner's decision for phase 4); a link is only removed, never edited.

### Live lessons: one shared state with a version (pattern State machine)

- A **live session** (`inst.live_sessions`, `lv_…`) of a class has a six-digit **join code** (one open session a class; a
  code names one open session of the tenant), the video link for those at home if the teacher names one, and a **version**.
- **Every change of the shared state moves the version on** in the database: a question asked, closed or revealed, a device
  joining, an answer, the end (triggers; the API may not write the version). Every device reads the same state with
  `class.get_live_board`; it sends the version it has (`since`) and hears `unchanged` while nothing moved, and the answer
  says when to ask again (`pollMs`: every second while a question is open, every three otherwise, never once it ended).
  The app's data reaches a browser by request today (its WebSockets carry only the workspaces' terminals, ADR 072), so
  devices poll with the version; no socket is held open per device, so 30 devices cost 30 small reads a second at most, served from one row's version.
- **Up to 30 devices** (learners of the class) join a session (`MAX_LIVE_DEVICES`; joins count in turn under the session's
  row lock; the 31st is refused `live_full`).
- **A question** (`inst.live_questions`): one option of 2–8, a number with a tolerance, or a short text; the right answer
  is the teacher's to give or not (never for a text). It moves **open → closed → revealed**, never back; one question is
  open at a time, and pushing the next one closes it. **Answers** come from joined devices while it is open and may change
  until it closes; they are kept in one canonical form (an option's index, a number in plain decimal) so the counts group
  them.
- **Who sees what:** the teacher (and whoever oversees the class) sees every answer with who gave it, the counts, who has
  not answered and who has not joined; a learner sees the question, how many devices joined and answered, their own answer,
  and the counts and the right answer **once revealed**; for a text question learners only learn how many answered, never
  the words (`inst.live_tally`).
- Ending a session closes its open question; nothing changes after; what was asked and answered stays.

### Attendance

- A **lesson's sheet** (`inst.attendance_lessons`, `al_…`) opens with its first marks or its check-in, by its start (one
  lesson a class and start). A **mark** (`inst.attendance_records`) is present, late (with the minutes) or absent, of a
  learner of the class; a new mark replaces the earlier one.
- **QR check-in:** the teacher opens it for some minutes (at most 120); the board shows a code made from the lesson's
  secret and the 30-second window (HMAC-SHA-256, 8 hex digits) that **changes every 30 seconds**; the code of the window
  before stays good, so a photo of the board is good for a minute at most. A learner checks in themselves only: present, or
  late after the lesson's threshold (10 minutes unless set); a check-in never overrides a teacher's present or late, and
  is refused once the check-in has closed. The secret never leaves the server.
- In the database (phase-4 review S1-16): a learner's own mark (insert or update) is written only by a learner of the class
  (the rule `learnsIn`, inst.person_learns_in), and the trigger `inst.attendance_record_check` takes a check-in only
  while the lesson's check-in is open (`check_in_until`), turning only an absence into present or late. The time of the
  mark is the API's clock, as every time the API writes.
- **A guardian's excuse** (`inst.absence_excuses`, `ax_…`; illness, appointment, family or other, at most 31 days) makes
  every absence of the learner in its span read as **excused** — worked out on reading, so an excuse given before or after
  the mark counts the same, and the mark itself never changes. The learner's teachers and the tenant's managers may give
  one for them too.
- **A summary** per learner and for the class over a span (the last 31 days by default): lessons, present, late, absent,
  excused and the share present (late counts as present; excused lessons are left out). A learner reads their own, a
  guardian their child's (without the class's other data), the class's teachers, managers and overseers all of it.

### Common

- 21 operations (`class.*`, context C4: the 14 of the plan and `class.update_group`, `list_video_links`,
  `remove_video_link`, `join_live`, `close_question`, `open_check_in`, `get_check_in_code`), with the events of the plan
  and `GroupChanged`, `GroupDissolved`, `VideoLinkRemoved`, `LiveDeviceJoined`, `LiveQuestionClosed`, `CheckInOpened`.
  Every command is audited, every refusal by a rule too (`LESSON_RULES`, words in `i18n/inst-class`,
  `inst.class.problem.<rule>`); events carry ids only.
- All of it is behind the tenant's switch **`lessons`** (setting `lessons.enabled`, ADR 016): off, every one of these is
  refused with `switched_off` and the data stays. Nobody writes in their own name while their erasure runs.
- **Erasure and export** (006, 028): a learner's live answers, devices, marks and excuses go, and they leave the class's
  groups; what a person made (groups, links, sessions, questions, sheets, marks, excuses they gave) stays for the class,
  anonymised. The export holds their groups, live answers, marks and excuses.
- Storage: migration `047_lessons.sql`, policies generated into 090 from `TABLE_POLICIES`; `LessonStore`
  (src/ports/lessons.ts) with memory and Postgres adapters and its contract; gate `tests/live_session.js` (30 devices keep
  one shared state).
- **Retention** (phase-4 review S1-08). Attendance marks (from their lesson) and absence excuses (from their last day)
  go after the retention category `attendance` (default 1825 days, 365 to 18250: schools often must keep the register
  for years); a learner's answers in a live lesson go after the category `live_answers` (default 365 days, 30 to 1825).

## Consequences

- One source of truth for a class's place: features that ask "which unit is this class in?" read the tree
  (`SchoolStore.unitOfClass`), and a head of department sees the classes below their unit without being enrolled.
- No push channel is added: devices poll with a version. A later task may add a server push (Server-Sent Events) on top of
  the same version without changing the operations.
- A join code clash between two classes starting at the same instant is refused as `unique` (one in 900 000 per open
  session); the teacher starts again.
- The migration's feature check adds `lessons` to whatever features the check allows already, so the phase's migrations
  may run in any order.

## Phase-4 review, round 2 (2026-12-27)

- The database holds a learner's own check-in to its own clock (review S1-R2-05): a QR row a learner writes is never
  timed before the server's clock (`clock_timestamp()`), so a learner who writes the row themselves cannot back-date it
  into a check-in that has closed and turn a teacher's absence into a presence. The API's window is unchanged; this is
  its floor.
