# ADR 035 · Assignments: drafts from a pack or a bank, published to a class or to learners, per-learner variants and extensions, late policies

* **Status:** accepted (2026-12-23); phase 2 of docs/plan/INSTITUTIONS_PLAN.md, plan A1-ASG (PR 13, first part:
  assignments; submissions follow in the second part).
* **See:** ADR 010 (contexts: C7), 018 (class spaces), 023 (retention and erasure), 033 (notifications)

## Context

A teacher gives a class work to do: part of a study pack the class already has, or items of a bank, due at a time. Not
every learner gets the same: some get it alone (a catch-up set), some get other items or more days, some need an
extension. What happens to late work is the teacher's call. A learner must see their own deadline and items, never
who else got the work or why someone got more time.

## Decision

- An **assignment** belongs to one class of one tenant. A teacher of the class or a manager of the tenant makes it, in
  their own name, through a **Factory** (`assignmentFrom.pack`, `assignmentFrom.bank`): from a study pack (the whole
  pack, a chapter, a section of it, chosen exercises) or from items of a bank. Its due time must lie ahead.
- **State machine**: draft → published, never back (a trigger in the database). A learner sees it only once published,
  and only if it goes to the whole class or names them; a phase (`open`, `late`, `closed`) follows from their own due
  time and the late policy, so there is no job that closes assignments.
- **Recipients**: the whole class, or named learners of it. A learner's view never lists the others.
- **Publishing** tells each learner it goes to (notification kind `assign.published`: in the app, e-mail by default).
  Publishing again changes nothing and answers with the first event's id.
- **Per learner**: a **variant** (other items, up to 60 extra days) and an **extension** (a later due time, only later
  than the current one; the newer replaces the older). A variant names only what changes, never why: no reason for an
  accommodation is stored.
- **Late policy** as a **Strategy**: `accept` (taken as is), `penalty` (the grade loses `perDay` percent for each day or
  part of one, at most `max` percent) or `closed` (refused). The teacher may change it at any time.
- Operations `assign.create_from_pack`, `assign.create_from_bank`, `assign.publish`, `assign.set_late_policy`,
  `assign.set_variant_for`, `assign.grant_extension`, `assign.preview`, `assign.list_assignees`, `assign.get_due_for`
  and `assign.list_for_class` (not in the catalogue: a class's list of assignments, for its teachers and its learners).
  Reading (`assign.list_for_class`, `assign.get_due_for`) is served to agents; making and changing is not.
- Row-level security (rule `listsSelf`: the person is in a text[] column) keeps the same rules as the domain:
  `assignments`, `assignment_variants`, `assignment_extensions` (cloud/sql/institutions/013_assignments.sql). Once made,
  only an assignment's state and late policy change (column grants).
- Erasure (`enrolment` context): the person's variants and extensions go; what they made or set stays for the class,
  anonymised; an assignment that named them names the erased id instead (the list keeps its size, so it never becomes
  "the whole class").

## Consequences

- Submissions, their parts and the offline submission with the device's time come in the second part of PR 13; grading,
  rubrics, groups and peer review in PR 14; the screens in UI-2 (PR 19).
- Since UI-2 a class's teachers and the tenant's managers find a class's assignments, make a draft and publish it under
  #/inst/assign, and learners find theirs under #/inst/assign/mine (src/features/assignments/ui/inst.ts).
- Assignment events carry ids only; they may be sent to a tenant's webhooks (ADR 034).
- Phase 2 review, round 1: an assignment's title and a class's title (and a Roadmap's title as attached to a class)
  are trimmed, and one made only of spaces is refused (`title`).
- Phase 2 review, round 2 (S2-16, R2-S2-09): `assign.get_due_for` reads only the published assignments whose due
  time for the learner (the assignment's, a variant's extra days, an extension) is no earlier than the board's window
  of 60 days, or that the learner was asked to hand in again; with `includeClosed` it reads the 500 due last. Work
  further back is on the learner's assignment pages, not in the due list. `assign.list_submissions` says per learner
  whether the teacher excused them (`excused`), so "no work" is never read as "nothing yet" for an excused learner.
