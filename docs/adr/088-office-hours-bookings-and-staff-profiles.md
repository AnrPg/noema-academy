# ADR 088 · Office hours, their bookings and the staff's public profiles

* **Status:** accepted (2026-12-26); plan task S1-OFF of phase 4 (docs/plan/INSTITUTIONS_PLAN.md, codes Θ4, Ι5); the
  owner's decisions for phase 4 (a guardian sees teacher–minor conversations by default, with an opt-out per guardian;
  messages outside school hours are allowed) and the owner's choices for the screens of phase 4 (office hours: a week
  grid; the public profile: a preview with a switch per part, enriched with qualifications, languages and the classes
  taught this term).
* **See:** ADR 010 (contexts: C11 communication, C10 tutoring), 016 and 039 (the switch `office`), 044 (T1-TUT: the
  tutor's weekly windows and their time zones), 075 (S1-HIER: units, calendars, rooms), 081 (S1-CLS: video links), 082
  (TH1-COMM: the rules of the school's conversations), TH1-NOT (the notifications that tell and remind).

## Decision

### Reuse, not a parallel system

- **Windows and clocks are T1-TUT's.** A member of the staff's office hours are weekly windows on a wall clock
  (`rulesProblem`, `instantOf`, `minutesOf` of src/features/tutoring/domain), cut into slots of 5 to 240 minutes for 1 to 50
  people; no slot whose start or end falls in an hour the clock skips. Their private lessons (T1-TUT, `tutoring.busy`) mark
  an overlapping slot full.
- **The calendar is S1-HIER's.** The calendar that holds is the one of the person's unit (the school's root when none) and
  every unit above it: the nearest calendar's school days (none defined: Monday to Friday), every holiday and every term of
  them. No slot is offered on a holiday, on a day that is not a school day, outside the terms (when terms are defined) or on
  one of the person's own days off (a whole day or a span). A booking names a slot that is offered (`not_offered`), so
  **booking respects the calendar** (the plan's acceptance).
- **The place is a room of the school or a link to an outside video call** (S1-CLS's `videoAddress`: https only); the app
  has no calls of its own. A room is shown with its name and is not reserved per slot. The call's link is shown only to the
  staff member and to those who booked; never through the public profile.
- **Who may meet whom is TH1-COMM's.** A booking is an answer to the staff member's offer: the rule in force between the
  attendee and the staff member (`ruleInForce` with `answering: true`, so `learnersMayStart` does not apply) must allow it;
  a guardian booking for a ward is judged with the ward's facts (`OfficeStore.wardFacts`, answered only to a guardian of the
  ward). A booking of a learner under 18 keeps that learner (`minor_id`) and is read by each of their guardians unless that
  guardian opted out of reading the ward's conversations (`guardianSees`, the same `guardian_messaging_rules.sees`).
- **Telling and reminding are TH1-NOT's.** New kinds `office.booked`, `office.cancelled` and `office.reminder` (by default
  e-mail too); the worker reminds a day before each confirmed booking, once, the attendee, whoever booked and the staff
  member. Notifications and events carry ids, never a note or a link.
- A reminder goes only to those of them still active members of the tenant and with no erasure under way
  (`inst.office_remind`; phase-4 review S1-23).

### Office hours and bookings

- `inst.office_hours` (one row per staff member): unit, time zone (default: the school's), windows, days off, notice (0 to
  336 hours) and horizon (1 to 180 days), at a revision. Every member reads them; a member of the staff writes their own
  (`comm.publish_office_hours`). Publishing again withdraws the confirmed bookings whose slot is gone (cause `withdrawn`;
  everyone in them is told).
- The week grid (`comm.find_slots`): seven days from the school's first day of the week (org settings `weekStart`), each
  closed with its reason (`holiday`, `not_school_day`, `outside_term`, `exception`) or with its slots, each with its state
  (`open`, `full`, `past`, `notice`, `horizon`, `mine`) and how many places are left (no names).
- `inst.office_bookings` (`ob_…`): booked by a learner, a guardian (for themselves or a ward: `forId`) or staff, in their own
  name. The database refuses a person two confirmed bookings at once and a one-person slot two people (exclusion
  constraints, as a room's reservations), and a group slot more than it takes (a count under an advisory lock per staff
  member, in a trigger). Cancelled (`comm.cancel_slot`) by the staff member at any time or by the attendee, whoever booked or
  a guardian of the attendee before it starts; rescheduled (`comm.reschedule_slot`) by the booking side only, as one change:
  the new booking and the old one cancelled with cause `rescheduled`, each pointing to the other. A list
  (`comm.list_bookings`) is at most 92 days; another staff member's only for a manager.
- **The extension point for L4-ICS** (a person's calendar feed): `officeBookingsOf(tx, tenantId, personId, from, to)` in
  src/features/communication/application/office.ts, over `OfficeStore.bookings({ personId, from, to })`: the bookings a
  person is in (as the staff member, the attendee or the one who booked) that overlap a range.

### The public profile

- Each part has its own audience: `off`, `school` (staff and learners), `families` (every member, guardians too) or `public`
  (anyone with the profile's link). By default everything is off but the name and the role, which the school sees; the name
  is never off. Parts: name, role (the person's roles and a title of their own), photo (a file of the school or an https
  address), subjects, bio, office hours (read live; through the link only days, times and the kind of place), contact
  (a button to write through the app, never an address), e-mail and phone (shown only when switched on), and option B:
  qualifications, languages (BCP 47) and the classes taught this term (with the open term's name, taken when published).
- `inst.staff_profiles` keeps the settings (the person's alone); `inst.staff_profile_parts` keeps one row per part that is
  not off, with its audience, so row-level security answers who reads it. A public part gives the profile a link
  (`pp_…`, renewed on request); `inst.office_public_profile(token)` answers it as nobody, and nothing when the tenant
  switched `office` off, the platform did, or the person left. `tutor.publish_profile` returns the preview of every
  audience; `tutor.get_public_profile` reads a member's profile as the asker's audience (`as`: a preview of one's own), or
  a link anonymously.

### The contract

- Migration 052_office_hours.sql: the four tables, row-level security generated from `TABLE_POLICIES` (new rule
  `guardianSees` = `inst.person_guardian_sees`), the security-definer answers `inst.office_load`, `inst.office_hold`,
  `inst.office_ward_facts`, `inst.office_public_profile` and the worker's `inst.office_remind`; the feature `office` and the
  notification kinds added to the lists other files check.
- Port `OfficeStore` (src/ports/office.ts) with memory and Postgres adapters and its contract
  (src/ports/contract/office.contract.ts); `OfficeReminders` for the worker (every five minutes).
- Operations (none over MCP: what reaches a learner or a family is chosen by a person): comm.publish_office_hours,
  comm.get_office_hours, comm.find_slots, comm.book_slot, comm.cancel_slot, comm.reschedule_slot, comm.list_bookings,
  tutor.publish_profile, tutor.get_public_profile (anonymous with a link). Events (ids only): OfficeHoursPublished,
  SlotBooked, SlotCancelled, SlotRescheduled, ProfilePublished.
- Every command is audited; a refusal is audited with its rule (`OFFICE_RULES`; words `inst.comm.office.problem.<rule>` in
  i18n/inst-comm, with the states, closed days, levels and parts). Behind the tenant's switch `office` (off: refused with
  `switched_off`, the data stays, no reminder goes, a link shows nothing).
- Erasure and export: a person's office hours, the bookings they are in as staff member or attendee and their profile go;
  who booked or cancelled is anonymised elsewhere. Their office hours, bookings and profile settings are parts of their
  export (the published parts are a copy of the settings). Record of processing P28.
- **Retention** (phase-4 review S1-08). A booking goes, from its end, after the retention category `office_bookings`
  (default 365 days, 30 to 1825).

### Review round 1 (S2-17)

- **Office hours respect the timetable.** A slot was busy only during the staff member's private lessons (T1-TUT). Now the
  class meetings D1-SYL's timetable gives them (`ScheduleStore.meetings` by teacher, which every member of the tenant reads)
  are busy too, in `comm.find_slots` (the slot shows `full`) and in `comm.book_slot` and `comm.reschedule_slot` (refused
  `full`), so no family books an office hour while the teacher teaches.

## Consequences

- The screens of UI-4 show the week grid, the booking with the rule in force and the profile's preview per audience.
- L4-ICS adds a person's bookings to their calendar feed through the extension point, with no new query.
- A room shown for office hours is not reserved; a school that wants it reserved reserves it in S1-HIER.
