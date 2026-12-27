# ADR 076 · A school's calendar, its branding and own domain, rooms and reservations, a class's staff

* **Status:** accepted (2026-12-25); plan task S1-HIER of phase 4 (docs/plan/INSTITUTIONS_PLAN.md); the owner's choices for
  the screens of phase 4 (2026-12-24: a table of periods with a calendar preview, colour per period, periods may overlap;
  three steps for the branding, the domain step optional; a room's week and a floor plan to pick rooms on).
* **See:** ADR 075 (the units these hang on), 049 (organisation settings: the time zone), 016 and 039 (the switch
  `school`), 073 (spaces; "branding never replaces the user's own character or theme").

## Decision

### The academic calendar

- A **calendar belongs to a unit** (`inst.calendars`: its school days of the week, 1 = Monday … 7, default Monday to
  Friday; a revision) and holds **periods** (`inst.calendar_periods`, `cp_…`): kind `term`, `holiday`, `exam_period` or
  `event`, a name, first and last day (`YYYY-MM-DD`, at most 400 days), a **colour** (`#rrggbb`) and, for a term, its state
  `planned` → `open` → `closed`. Periods **may overlap** (exams that run past a term's end, an event in a holiday).
- **A colour** the person does not pick is suggested at random among the 12 colours of `PERIOD_PALETTE` the calendar does
  not use yet (any of them once all are used); a picked one is kept.
- **A unit's calendar** is the periods of its own calendar and of every unit above it (the school's terms reach every class;
  a department adds its own events), with the school days of the nearest calendar that sets them; the answer marks the
  inherited periods.
- `org.define_calendar` replaces a unit's periods at once, at the revision it read (a period keeps its id and a term its
  state; an open term is neither removed nor changed into another kind: `term_removed_open`). `org.open_term` and
  `org.close_term` move a term; one term of a calendar is open at a time (a unique index too).
- **Days are the tenant's days:** "today" is the tenant's local day in its time zone (`org.get_settings`, ADR 049).
  `org.get_calendar` with `from` and `to` (at most 62 days) answers, for each day, whether it is a **school day** (a school
  weekday, inside a term when the calendar has terms, not a holiday), in a term, a holiday, **in an exam period**, and
  which periods hold it. Other features ask the same in their own unit of work with `calendarDay(tx, tenantId, unitId,
  day)` (src/features/org/application/school.ts).
- Kept by whoever holds `calendar.manage` in the unit (a manager, or a role given there or above; ADR 075); read by every
  member.

### Branding and the tenant's own domain

- `inst.branding` (one row per tenant): a **logo** (a file of the tenant's vault, `vault:…`, or an https URL) and an
  **accent** colour. The accent must carry white text at WCAG 2.1 AA, a contrast of at least **4.5:1** (relative luminance,
  src/features/org/domain/branding.ts); a refusal (`contrast`) gives the ratio, the minimum and a **suggestion**: the same
  hue made darker until it passes. The answer also gives the accent's contrast as text on a white page.
- **Branding never replaces a person's own character or theme** (the owner's rule): it is a logo and one accent shown
  beside them; `platform.get_branding` says so (`keepsOwnTheme: true`) and the screens of UI-4 follow it.
- **An own domain** is optional: set it, and the tenant gets a TXT record to publish, `_noema-verify.<domain>` with the value
  `noema-verify=<token>` (a random token); `platform.verify_domain` looks it up (port `DnsTxt`, src/ports/dns.ts: Node's
  resolver in the server, a fixed table in tests) and marks the domain verified. A verified domain serves one tenant only
  (a unique index; `inst.domain_taken` answers yes or no, never which tenant). The app's own names are never a tenant's.
  The words for a record not found ask the person to contact their IT or the Noema Academy team.
- Kept by a manager (`tenant.update`); read by every member.

### Rooms and reservations

- `inst.resources` (`rs_…`): kind `room`, `lab`, `hall`, `equipment` or `other`, a name, a capacity, the unit that keeps it
  (none: the whole tenant) and its **place**: campus, building, floor and a **floor plan** (a vault file or https image) with
  a spot on it (`x`, `y` from 0 to 1, both or neither, only with a plan) — so a screen can offer a dropdown by default and a
  map to pick a room on. `org.list_resources` answers the rooms and the plans they sit on.
- `inst.reservations` (`rv_…`): a room, from and to (at most 24 h, not in the past), a title, a class (optional), who booked
  it; it is **cancelled**, never deleted or moved. **No double booking**, enforced by the database itself: an exclusion
  constraint over the room and the time range of its active reservations (`reservations_no_overlap`, btree_gist);
  back-to-back bookings are fine. The store answers a clash as `false` and the operation as `double_booking`, naming the
  reservation in the way.
- Rooms are kept by whoever holds `resource.manage` in their unit; booked by whoever holds `resource.reserve` there (owner,
  admin, teacher and staff tenant-wide; a unit role there or above); a booking is cancelled by whoever made it or holds
  `resource.manage`. `org.find_free_resource` lists the rooms free for a time, `org.list_reservations` a room's bookings
  (a week view).

### A class's staff

- `inst.class_staff`: a **co-teacher** (counts as a teacher of the class in `inst.person_in_class`, so they teach it fully)
  or an **assistant** (counts as a member: sees the class and helps). Added by the class's teachers, a manager, or whoever
  holds `class.staff` in the class's unit (reaching the class through the tree even when they are not in it). The person
  must be an active member who teaches or works in the tenant. `class.list_staff` lists who made the class, its teachers,
  co-teachers and assistants.

### The contract

- Tables in 042_school.sql: `inst.calendars`, `inst.calendar_periods`, `inst.branding`, `inst.resources`,
  `inst.reservations`, `inst.class_staff`; ids `cp_`, `rs_`, `rv_`; row-level security generated from `TABLE_POLICIES`.
- `SchoolStore` methods: `calendar`, `calendars`, `saveCalendar`, `setTermStatus`, `period`; `branding`, `saveBranding`,
  `domainTaken`; `addResource`, `resource`, `resources`, `reserve`, `reservation`, `reservations`, `freeResources`,
  `cancelReservation`; `addClassStaff`, `classStaff`.
- Operations: org.get_calendar, org.define_calendar, org.open_term, org.close_term, platform.get_branding,
  platform.set_branding, platform.verify_domain, org.add_resource, org.list_resources, org.find_free_resource,
  org.list_reservations, org.reserve_resource, org.cancel_reservation, class.add_coteacher, class.add_assistant,
  class.list_staff. Events (ids only): CalendarDefined, TermOpened, TermClosed, BrandingChanged, DomainVerified,
  ResourceAdded, ResourceReserved, ReservationCancelled (new in the catalogue: a booking cancelled), CoteacherAdded,
  AssistantAdded.
- Erasure and export: a person's class staff places are deleted; the names they left on calendars, branding, rooms and
  bookings are anonymised; their bookings and class staff places are parts of their export.

## Consequences

- Timetables (S1-CLS, D1-SYL), exams and homework load ask the calendar the same way, in the tenant's time zone.
- A double booking cannot happen even through a race or a direct write.
- The branding is the institution's mark, never a costume over a person's own app.

## Addendum (phase 4 review, S3-03 and S3-19): the logo as an uploaded picture; help with the record

- `platform.upload_logo` (owner or admin) signs a resumable upload of a PNG, JPEG or WebP picture of at most 512 KB
  straight to the file store, as `assign.upload_part` does for a submission's parts, into the private bucket `branding`
  (migration `069_branding_logos.sql`). The logo is then the ref `vault:branding/<tenant>/<id>.<ext>`; `platform.set_branding`
  accepts it only when the picture arrived and the path is the tenant's own, and `platform.get_branding` gives `logoUrl`, a
  link signed for a day (an https logo is its own link). The event `LogoUploadStarted` carries the ref only. The screen has
  "Upload a picture" beside the address field.
- The domain step says, under the record, that the school's IT or the Noema Academy team can add it, with a button that
  copies the record and one that opens the app's "Report a problem" form to the Noema Academy team.

## Phase-4 review, round 2 (2026-12-27): an uploaded logo's file is removed once nothing shows it (S1-R2-10)

- Every `platform.upload_logo` puts its file on the file garbage (`inst.file_garbage`, bucket `branding`), due a day after
  its upload's link ends; the worker removes it then, unless the tenant's branding shows it, in which case it is struck
  off the list (`inst.take_file_garbage`). A logo the branding stops showing (replaced, cleared, or its tenant removed,
  through the row's cascade) goes on the list at once (`inst.branding_logo_gone`). The worker removes each bucket's files
  from that bucket (it removed every file from the submissions' bucket before).
- A tenant has at most `SCHOOL_LIMITS.logoUploadsPerDay` (20) uploads waiting at a time; one more is refused with the
  rule `too_many_uploads`.
