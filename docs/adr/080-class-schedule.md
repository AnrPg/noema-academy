# ADR 080 · A class's schedule: a dated syllabus, a publication schedule in the tenant's time, a timetable with meetings

* **Status:** accepted (2026-12-26); plan task D1-SYL of phase 4 (docs/plan/INSTITUTIONS_PLAN.md, codes Δ1, Δ6, Γ4); the
  owner's choices for the screens of phase 4 (2026-12-24: a dated list for the syllabus, each item editable by those whose
  role allows it; a class timetable for admins, and every person's own week and the other views for everyone, with a
  toggle between them).
* **See:** ADR 010 (the planning context), 013 (an event with every change), 016 and 039 (the switch `schedule`), 049
  (organisation settings: the time zone), 073 (spaces: a class's Roadmaps, C4-SPACE), 075 and 076 (a school's units, its
  calendar, rooms and reservations: S1-HIER).

## Context

Phase 2 gave a class its Roadmaps (`class.attach_roadmap`, `inst.class_roadmaps`). A school also needs to say **when**:
on which day a step of a Roadmap is taught, at which moment material opens to the learners, and which lessons the class
has each week, with whom and in which room. The plan's acceptance is "content appears exactly at the tenant's time".
Days and times are the tenant's: a school in Athens and a tutor in London say "08:00" and mean two instants, and both
cross a change of summer time.

## Decision

### Days and instants

- **A day is a LocalDay** of the tenant (`YYYY-MM-DD`, no time zone of its own), compared as text; "today" is the tenant's
  day in its time zone (`org.get_settings`, ADR 049). Arithmetic on days never goes through a time zone, so a 23- or
  25-hour day neither skips nor repeats one.
- **An instant is worked out only where a moment is needed** — a release opens, a lesson starts — from a day and a
  wall-clock time (`HH:MM`) in the tenant's zone (src/features/planning/domain/schedule/time.ts, from `Intl` alone).
  DST-safe as Temporal's "compatible": a time the clock **skips** (03:30 on the night it jumps from 03:00 to 04:00) stands
  for the instant the clock jumps over it, shifted by the gap (04:30 summer time); a time the clock **passes twice** stands
  for the first of the two. A release keeps its day, its time and the zone with the instant it stands for.

### The syllabus

- `plan.attach_roadmap` makes a Roadmap **already attached to the class** (C4-SPACE) its syllabus: the Roadmap's steps in
  order, each once, with a title (the teacher's app names them; the server never reads a Roadmap's content). Called again
  as the Roadmap grows, the steps it still has keep their days and releases; a step it no longer has loses its release.
- `plan.schedule_steps` dates the steps — **by hand** (each named step gets a day, or none) or **spread** over the class's
  lessons from a day on (`perLesson` steps a lesson, from a step `startAt`), and with no timetable over its school days;
  holidays are skipped because lessons are (below). What does not fit stays undated and is counted (`left`).
- `plan.get_syllabus` answers the dated list, with whether each step is open now and when it opens.
- Kept as `inst.class_syllabi` (046_schedule.sql), one row per class and Roadmap at a revision; it goes with the Roadmap.

### The publication schedule

- `plan.schedule_release` holds back a Roadmap of the syllabus, or one of its steps, until a day and a time of the tenant
  (`clear` takes the hold away: open at once). **Open is decided when it is read**, `now >= opensAt`: exactly from that
  instant on, with no job that has to run on time. A whole Roadmap held back holds back each of its steps; a step opens at
  the later of its own instant and its Roadmap's.
- `class.get_space` does not list to the learners a Roadmap whose release has not opened (`heldBackRoadmaps`); its
  teachers and the tenant's managers, who prepare it, see it. A step held back is marked closed in `plan.get_syllabus`,
  and the learner's app does not open it; the server holds no Roadmap content to withhold.
- `plan.get_release_schedule` lists the class's releases in the order they open, with the next one.
- Kept as `inst.content_releases`; the step `''` stands for the whole Roadmap.

### The timetable and its meetings

- `class.set_timetable` gives a class its **weekly slots** — a weekday, a start and an end on the same day, a teacher of the
  class (its maker, a teacher enrolled in it or a co-teacher, ADR 076), a room or none — from a first to a last day (at
  most 400 days). A slot falls only on a school weekday of the class's calendar (`not_school_day`), and two slots of a
  class never overlap.
- **Meetings** are the lessons it gives (`inst.meetings`, `mt_…`): one per slot on every **school day** of the class's
  calendar — S1-HIER's calendar of the class's unit and those above it (else the class space's unit, else the school's
  root; with none, Monday to Friday) — so holidays and days outside a term are skipped (the answer counts them,
  `skippedDays`). The same wall-clock time across a change of summer time.
- **A meeting with a room holds a reservation of it** (S1-HIER's `inst.reservations`), so a room is never double-booked
  (`room_clash`, naming the reservation in the way). **A teacher and a class are never in two lessons at once**
  (`teacher_clash`, naming the first clash and the other class): checked first, and held by exclusion constraints in the
  database (`meetings_teacher_no_overlap`, `meetings_class_no_overlap`).
- **A new timetable replaces the lessons still to come**: those that started stay, the later ones are cancelled and give
  their rooms back (a trigger cancels the reservation with its meeting), the new ones come with their rooms. A meeting is
  only ever cancelled, never moved or deleted. At most 3000 meetings a timetable.
- **Views**: `class.get_timetable` answers, for a span of at most 62 days, **the caller's own week** (the lessons of every
  class they learn or teach in), **a class's** (its members and the managers), **a teacher's** (the teacher and the
  tenant's staff) or **a room's** (any member: when a room is taken is no secret, as with reservations); one at a time.
  `class.export_ics` gives the same as an iCalendar file (RFC 5545).
- **For the ICS feed of L4-ICS**: `meetingsOfPerson(tx, tenantId, personId, from, to)`
  (src/features/planning/application/schedule.ts) answers a person's lessons in a span as that person may read them.

### Who, the switch, erasure

- A class's members and the tenant's managers read its syllabus, releases and timetable; its teachers and the managers
  change them, in their own name (TABLE_POLICIES → 090_policies.sql). Every member of the tenant reads meetings. A refusal
  is audited, and every change is audited and emits its event: `PlanRoadmapAttached`, `StepsScheduled`,
  `ContentReleaseScheduled`, `TimetableChanged` (ids only, no titles or names).
- All of it sits behind the tenant's switch **`schedule`** (`schedule.enabled`): off, every operation answers
  `switched_off` and the data stays; **content held back stays held back** while it is off.
- Nobody writes in their own name while their data in the tenant is being erased (`erasing`). The erasure anonymises what
  the person dated, released or timetabled and the lessons they teach (006_retention.sql); those rows stay for the class.
- Refusals carry `params.rule`, one of `SCHEDULE_RULES` (src/contracts/schedule.ts), each with its words in
  i18n/inst-plan (`inst.plan.schedule.problem.<rule>`, five languages; a class is the tenant's own word `{classWord}`,
  ADR 073).

### Review round 1 (S2-20)

- **A held-back step is withheld by the learner's app alone, for now.** The server holds no step content, so there is
  nothing for it to withhold: `plan.get_syllabus` marks the step closed and the app does not open it, and a client that
  ignores `open: false` reaches only what it already has. When step content moves to the server, the operation that
  serves it refuses a step whose release has not opened for a learner (as `heldBackRoadmaps` does for a whole Roadmap),
  and tests/release_schedule.js gains that case in the same change.

## Consequences

- No job runs at the opening time; a learner's app that asks a millisecond early sees the content closed, at the instant
  open. Clocks of the server decide, not the device's.
- Changing the tenant's time zone later does not move a release already scheduled (it keeps the zone it was set in) or
  the meetings already given; a new timetable or a new release uses the new zone.
- Screens (UI-4) read these operations; the gate is tests/release_schedule.js (time zones, LocalDay, DST, holidays,
  clashes, the switch).
