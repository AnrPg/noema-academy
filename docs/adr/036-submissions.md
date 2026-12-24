# ADR 036 · Submissions: parts sent straight to the file store, handed in once, offline with the device's time

* **Status:** accepted (2026-12-23); phase 2 of docs/plan/INSTITUTIONS_PLAN.md, plan A1-ASG (PR 13, second part).
* **See:** ADR 010 (contexts: C7), 023 (retention and erasure), 029 (noema-api), 035 (assignments)

## Context

A learner answers an assignment: text, the results of exercises scored on their device, and files (a photo of a
worksheet, a recording, a document) of up to 250 MB each. Many learners work on a train or at home without a steady
connection, so a hand-in may reach the server hours after the learner pressed the button. The API must not carry
large files, and whether the work was on time must be fair to the learner without letting a wrong clock decide.

## Decision

- **One submission** per learner and assignment, for a published assignment addressed to them in a class they are in.
  It is started (`assign.start_submission`; sending a part or handing in starts it too), gets **parts** and is **handed
  in once** (`assign.submit`). A hand-in carries the device's own key (`clientKey`): sent again with the same key it
  answers as the first time; with another key it is refused. A resubmission, if a teacher allows one, is PR 14's.
- **Parts never pass through the API.** `assign.upload_part` records the part (kind `file`, `photo` or `audio`, a type
  its kind takes, a declared size of at most 250 MB, at most 20 parts) and returns a signed, resumable (TUS) upload
  straight to the file store (Supabase Storage, private bucket `submissions`, chunks of 6 MB, the token in the
  `x-signature` header, valid for two hours). The hand-in checks each part it names: the file must be there, no larger
  than declared, of the same type. Links to read a part are signed for 10 minutes. The place of a file names the
  tenant, the assignment, the learner and the part, never the learner's file name as typed.
- **Which clock counts** (the owner's choice, 2026-12-23): the device's time (`deviceAt`, the time the learner pressed
  "hand in") counts when it is believable: not after the arrival, at most 72 hours before it, and not before the
  assignment was published. Otherwise the arrival counts. Both times are kept, with the clock that counted and an
  `offline` mark (arrived more than 2 minutes after the device's time), so the teacher sees all of it.
- **The late policy** (ADR 035) decides with the time that counts: late with a penalty, or refused once closed.
- Who sees it: the learner their own; a class's teachers and the tenant's managers those of the class
  (`assign.get_submission`, `assign.list_submissions`); a teacher's look at a learner's work is audited. Row-level
  security and triggers keep the same rules (cloud/sql/institutions/014_submissions.sql): a submission only for an
  assignment the learner can see, a part only on their open submission, handed in stays as handed in.
- **Retention and erasure:** a new category `submissions` (default 730 days, 180 to 3650, counted from the hand-in).
  The erasure (`enrolment` context) deletes the learner's submissions and parts. A part's row gone, its file waits in
  `inst.file_garbage` until the worker removes it from the store (every minute, a batch at a time).
- Settings: `NOEMA_STORAGE_URL` (Storage as the server reaches it), `NOEMA_STORAGE_PUBLIC_URL` (as devices reach it)
  and `NOEMA_STORAGE_SERVICE_KEY` (never sent to a device), for the API and the worker. Without them, parts cannot be
  sent; text and results still can.

## Consequences

- The device keeps an outbox of hand-ins and sends each with its key when back online; the screens come in UI-2
  (PR 19).
- Since UI-2 the learner's device keeps that outbox per account (localStorage `noema-inst:outbox:<person>`): a hand-in is
  kept before it is sent, sent with its `clientKey` as the Idempotency-Key when the device is back online, and shown to
  the learner until the server takes it; a part goes by TUS straight to the file store, resumed from where it stopped
  (src/features/assignments/ui/inst-device.ts).
- Grading, rubrics, comments and peer review come in PR 14 over these submissions; the penalty is applied there.
- Since ADR 038 a teacher may ask for handed-in work again: the hand-in is kept as an earlier version and the
  submission opens as its next one.
- Since ADR 039 a group hands in one submission, which every member reads.
- A device whose clock is wrong by more than the window is judged by the arrival; a learner who stays offline for more
  than 72 hours needs an extension from the teacher.
- Phase 2 review, round 1 (S2-02, S2-22): a photo, a recording or a video (by its kind or its type) is sent only with
  the learner's consent to `media`, which a guardian gives for a minor; otherwise `input.constraint/no_consent`, audited.
- The database holds a hand-in to believable times (not after the arrival; the arrival's own when the server's; at
  most 72 hours before it when the device's) and, past the latest due time any of the work's authors has, to being late
  with at least the policy's share (`inst.submission_handin_check`), a bound on the API's own work.
- The device's time is not believed before the newest part it hands in was sent, since parts are sent online at a known
  time.
- A teacher's list of hand-ins reads the variants, extensions and parts once for the whole list, and the learner's due
  list reads only the published assignments addressed to them, with their own variants and extensions, at once.
- Phase 2 review, round 2 (R2-S2-01): what needs the consent to `media` is one rule, `isMediaPart` in
  `src/contracts/submissions.ts`: a part of kind photo or audio, or of any image, audio or video type whatever its
  kind, so a picture sent as a `file` needs the consent too.
