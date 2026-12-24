# ADR 042 · Private tutoring: clients, availability on the tutor's own clock, bookings that never overlap

* **Status:** accepted (2026-12-23); phase 2 of docs/plan/INSTITUTIONS_PLAN.md, plan T1-TUT (PR 15, first part).
* **See:** ADR 010 (institutions), 033 (notifications), 036 (submissions, the erasure lock)

## Context

A self-employed tutor keeps clients (a learner, often paid for by a parent), private notes, weekly hours, and lessons
that learners and parents book. Two lessons of one tutor must never overlap, even when two people book the same hour
at the same moment. Hours are wall-clock times: a tutor in Athens teaching at 17:00 teaches at 17:00 in winter and in
summer, so fixed UTC offsets are wrong twice a year.

## Decision

- **Clients** (`tutor.add_client`): a tutor (a teacher or a manager of the tenant) adds a learner of the tenant as their
  client, once, with the name they use and who pays: the learner, or a guardian of that learner in the tenant (a
  trigger checks both). The client's learner and the paying guardian read the client and its bookings; the tenant's
  managers read clients and bookings.
- **Notes** (`tutor.note`) are the tutor's alone: nobody else reads them, the tenant's managers included.
- **Availability** (`tutor.set_availability`): weekly windows as wall-clock 'HH:MM' in an IANA time zone, the lesson's
  length, the pause after a lesson, the least notice, how far ahead learners book, and the cancellation policy (free
  until N hours before; later, P percent of the lesson is charged). Replaced whole. Every member of the tenant reads it.
- **Free slots** (`tutor.find_slots`, at most 62 days): each local date's windows are laid out on that date's own clock
  with the platform's time-zone data (Intl, no library). A wall time the clock skips offers no slot (and no lesson ends
  in it); a wall time that happens twice is its first instant. A slot is free when the lesson and the pause around it
  miss every confirmed booking; members see a tutor's busy spans through `inst.tutor_busy`, never whose they are.
- **Booking** (`tutor.book`): the tutor books any time (and length); the client's learner or the paying guardian books
  an offered slot. The database refuses two confirmed bookings of one tutor that overlap: an exclusion constraint over
  `int8range(starts_at, ends_at)` (epoch ms, the same as a `tstzrange`) with `btree_gist`, so a second booking of the
  same hour is refused however close together the two come.
- **Cancelling** (`tutor.cancel`): the tutor, the learner or the guardian, once. Cancelled by the learner's side after
  the free time, the booking is late and the policy's percent is charged (charges are recorded in PR 15's next part);
  the tutor's cancelling is never late.
- **Erasure:** a person's clients, as a learner or as a tutor, go with their notes and bookings, and their
  availability; who booked or cancelled someone else's lesson stays, anonymised.
- Every change and refusal is audited; the events `ClientAdded`, `ClientNoteAdded`, `TutorAvailabilitySet`,
  `BookingConfirmed` and `BookingCancelled` carry ids only.

## Consequences

- Lesson packages, charges and the balance (through the payments port), reminders, `.ics` files and the parent's
  progress report come in PR 15's next parts; the screens in UI-2 (PR 19).
- `019_tutoring.sql` installs `btree_gist` (in the `extensions` schema where Supabase keeps extensions).
- The screens (UI-2, `src/features/tutoring/ui/`): a tutor's clients, a client's page, the week's calendar with the free
  slots and the weekly hours (no operation reads the hours back, so the editor starts from the zone and the lesson's
  length that `tutor.find_slots` returns and saving replaces them whole); moving a lesson books the new time first and
  then cancels the old one, so a refused time leaves it where it was; a learner or a guardian finds their clients
  through their `tutor.*` notifications (no operation lists them) and books one of the tutor's free slots.
- Phase 2 review, round 1 (S2-03, S2-05, S2-19, S2-28, S2-30; S3-05, S3-13): `tutor.get_availability` reads a tutor's
  weekly hours and policy back whole (any member of the tenant, as the store allows); when none are saved it answers
  `saved: false` with the tenant's settings (lesson's length, free time to cancel, time zone, ADR 049) and no window,
  so the editor never saves defaults over hours it did not show.
- `tutor.list_my_clients` lists the person's own client records as a learner or a guardian (never a manager's view of
  every client), each with its next lesson, read once for all of them; `tutor.list_bookings` lists a tutor's own
  lessons of a span of at most 62 days with each client's name, so a week of the calendar is one read.
- Once a lesson has started, only its tutor cancels it (a lesson not held, a no-show); the learner's side is refused
  with `input.constraint/started`, and the update trigger of `019_tutoring.sql` refuses the same whoever writes.
- A tutor's busy spans count their lessons in every tenant they teach in, as times only, because the exclusion
  constraint is per person across tenants; `inst.tutor_busy` answers only for a tutor who is a member of the asking
  tenant.
- Free slots are walked date by date and stop at the cap of 500, with one offset per date when the offset does not
  change around it and the bookings looked up by halving; a client's name made only of spaces is refused (`name`).
- Tutoring's reads take one rule (`mayReadTutoring`): an active member of an active tenant, and once the tenant is
  switched off only a manager; the learner's side books and cancels under the same rule.
- `019_tutoring.sql` no longer changes the session's `search_path`: `btree_gist`'s operator class is found by type.
- Phase 2 review, round 2 (R2-S2-12): a tutor's notes stay theirs alone in an export too. The export's
  `tutor_client_notes` part is the notes the person wrote as a tutor, never the notes written about them, so a
  learner's or a guardian's export holds the client record and not the notes.
- Phase 2 review, round 2 (R2-S2-03): `tutor.get_availability` always carries `defaults`, the policy and time zone a
  new week starts from (the tenant's settings, ADR 049), saved hours or not, so an editor never makes up its own; an
  editor whose read failed shows the error and saves nothing.
- Phase 2 review, round 2 (R2-S2-10): `tutor.book` checks who may book (the client's tutor, learner or the learner's
  guardian) before it writes, and refuses anyone else with an audited denial. A write the store still refuses (row-level
  security or a trigger: `auth.forbidden` with action `db`, or `input.constraint` with rule `check`) rolls its unit of
  work back, and the denial is audited in a unit of work of its own; anything else (a lost connection, a bug) is not
  read as a refusal. The memory adapter answers those refusals with the same codes as PostgreSQL.
- Phase 2 review, round 2 (R2-S2-16): `tutor.list_my_clients` reads each client's next booking only
  (`TutoringStore.nextBookings`), and `tutor.list_bookings` reads only the clients of the lessons it returns
  (`TutoringStore.clientsByIds`).
