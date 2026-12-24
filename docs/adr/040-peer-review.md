# ADR 040 · Peer review: never your own work, anonymous by default, never a grade

* **Status:** accepted (2026-12-23); phase 2 of docs/plan/INSTITUTIONS_PLAN.md, plan A1-ASG (PR 14, fourth part).
* **See:** ADR 033 (notifications), 036 (submissions), 037 (rubrics and feedback), 039 (group work)

## Context

Reviewing a classmate's work teaches as much as being reviewed. It must be fair (nobody reviews their own work or their
group's, every work gets the same number of reviews), safe (learners do not learn who reviewed them unless the teacher
wants it, and a reviewer reads only the work they were given), and it must not become a grade: grading stays the
teacher's decision (ADR 037).

## Decision

- **Assigning** (`assign.assign_peer_reviews`): a class's teacher or a tenant's manager, in their own name, asks for 1
  to 5 reviews of each handed-in piece of work, once per assignment. The works are put in a shuffled ring: work i is
  reviewed by the authors of works i+1 … i+n, a group's members taking turns, so every work gets n reviewers and every
  work's authors write n reviews. Learners who handed in nothing review nothing. More works than n are needed. Reviews
  are anonymous to the authors unless the teacher says otherwise. The reviewers are told (notification kind
  `assign.peer_review`, e-mail by default).
- **Never your own:** a trigger copies the work's authors (its learner, or its group's members) onto the review and
  refuses a reviewer among them.
- **Reading the work:** a reviewer reads it through `inst.peer_work` (security definer), which answers only the reviewer
  of that review, while in the class, with the work's text, results and parts of its open version, without the
  authors' ids; `assign.get_peer_feedback` gives links to the parts.
- **Reviewing** (`assign.submit_peer_review`): one level of the assignment's rubric for every criterion (when it has
  one) with a comment on each if they like, and a comment on the whole (required without a rubric). Submitted once, by
  the reviewer.
- **Reading reviews** (`assign.get_peer_feedback`): the authors read the reviews submitted on their work, without who
  wrote an anonymous one; a class's teachers and the tenant's managers read every review with who wrote it.
- **Never a grade:** a review changes no grade; the points of its levels are shown, nothing is added up.
- **Retention and erasure:** reviews go with the work they are on. An erasure of a reviewer keeps their reviews for the
  authors, anonymised; an erased author leaves the authors of a group's work.
- Every assigning and submitting is on record in the audit log; the events `PeerReviewsAssigned` and
  `PeerReviewSubmitted` carry ids only.

## Consequences

- The class's insight (PR 17) may later use how reviews agree with the teacher's grade.
- The screens come in UI-2 (PR 19).
- Since UI-2 the teacher asks for reviews on the assignment's page, and learners write theirs on
  #/inst/assign/mine/<assignment>/review/<review> and read those received, without who wrote an anonymous one.
- Phase 2 review, round 1 (S2-01, S2-11, S2-22): a part's file is kept under `<tenant>/<opaque key>/<part>`, so a signed
  link names neither its author nor its file; an anonymous reviewer reads each file as `file-1.jpg` and so on, and a
  file kept under the first layout (which named its author) is not linked to an anonymous reviewer. A photo's own
  metadata (EXIF) may still name its author: the review screen says so.
- A review keeps the version it was assigned on, and the reviewer reads that version (from the kept versions once the
  teacher asked for the work again).
- The authors read the reviews of their work only through `inst.peer_feedback`, which leaves out who wrote an anonymous
  one; the table's policy no longer lets them read its rows, so anonymity no longer rests on the API alone.
- Phase 2 review, round 2 (R2-S2-14, R2-S2-04): the warning that a photo's own metadata (EXIF) may name its author
  is on the hand-in screen, where the learner can still leave the photo out, not on the review screen; nothing strips
  the metadata yet. Reviews assigned before a review kept its version were given, once, the newest version handed in
  by the time they were assigned (`032_features_r2.sql`, recorded in `inst.schema_backfills`).
