# ADR 044 · A tutor's progress reports, lesson reminders and calendar files

* **Status:** accepted (2026-12-23); phase 2 of docs/plan/INSTITUTIONS_PLAN.md, plan T1-TUT (PR 15, third part).
* **See:** ADR 033 (notifications), 042 (tutoring), 043 (the ledger)

## Context

Parents who pay for lessons want to hear how they go; learners and parents forget lessons; tutors keep their own
calendars. The plan asks for a parent's report that is always previewed before it is sent, and reminders through the
notifications of ADR 033.

## Decision

- **Preview** (`tutor.preview_progress_report`): the client's tutor names a period (at most 366 days) and a message;
  the API works out the figures (lessons held and their minutes, cancellings and the late ones, lessons still to come,
  what is owed per currency) and keeps them as a draft (`inst.tutor_reports`, `021_reports.sql`) that only the tutor
  reads.
- **Send** (`tutor.send_progress_report`): the draft is sent as it is, once, to the client's learner and the guardian
  who pays; they are told (notification `tutor.report`) and read it in the app (`tutor.get_report`), as do the tenant's
  managers. Sending is refused (`stale`) when the figures, worked out again as they stood at the preview, differ: a
  lesson of the period was cancelled or the ledger changed. A sent report is never changed (a trigger allows only
  draft → sent, nothing else).
- **Reminders:** every five minutes the worker reminds of the confirmed lessons that start within a day
  (`inst.tutor_remind`, the worker's alone), once per booking (`reminded_at`): its learner, the paying guardian and the
  tutor get the notification `tutor.reminder` in the app, and by e-mail when they choose it (the default). The e-mails
  carry no time and no names; the app shows them.
- **Calendar files** (`tutor.get_calendar`): an iCalendar (RFC 5545) file of the tutor's own lessons, or of one
  client's (its tutor, learner, a guardian, a manager), times in UTC, the booking's id as the event's UID (importing
  again updates the same events), cancelled lessons as `STATUS:CANCELLED`. Each event is named by the caller's own
  words (`title`) or the client's name, so the server writes no UI text.
- The update check of a booking (`019_tutoring.sql`) becomes its own trigger, run as the caller: inside a security
  definer function `current_user` is the function's owner, so the erasure's owner bypass let every update through.
- **Erasure:** reports go with the client. Events (`ReportPreviewed`, `ReportSent`) carry ids only.

## Consequences

- The report shows what the tutor saw: the learner's learning log enters it only through a share contract, in a later
  part; the screens come in UI-2 (PR 19).
- A calendar subscription by URL (a feed with its own token) is left for when a person asks for one; the file is
  downloaded today.
- The screens (UI-2): a report is previewed, read with its figures, and sent from the same screen; when sending is
  refused as `stale`, the screen offers to preview it again with the same period and message; the `.ics` file is
  downloaded from a client's page and from the calendar; the learner and the paying guardian read the sent report on
  their side.
- Phase 2 review, round 1 (S2-29): a new preview of the same client and period replaces the tutor's earlier drafts of
  it (the policy lets a tutor delete only their own drafts), so drafts never pile up; a sent report is never removed.
