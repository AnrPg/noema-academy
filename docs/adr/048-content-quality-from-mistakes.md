# ADR 048 · Content quality from mistakes: item statistics of shared answers, flags, and voided evidence

* **Status:** accepted (2026-12-23); phase 2 of docs/plan/INSTITUTIONS_PLAN.md, plan LX-QUAL (feature Ξ27, PR 17b).
* **See:** ADR 018 (share contracts), 025 (evidence with its observation condition), 030 (the worker), 014–015 (tenancy and
  row-level security)

## Context

Design doc D §9 asks the platform to learn about its content from the learners' mistakes: a wrong option nobody picks
is useless, a wrong option the best learners pick points to an ambiguity or a wrong key, an exercise the weaker
learners get right more often measures something else, an exercise everyone gets right fast may leak its answer, and
one most learners answer only after a hint asks for something not taught yet (Q0). On the device (phase 1) only one
learner's answers exist; from phase 2 a class's learners share their answers with the class under a share contract
(E1-SHARE), so the statistics can be worked out per class and per tenant. The plan's acceptance: an option the best
choose is flagged and the evidence is worked out again.

## Decision

- **Source.** Only raw `answer.given` events of share contracts (`inst.shared_events`): `ok`, `choice` (index or id),
  `ms`, `hints`. Daily totals carry no options and are not read. Only each learner's first answer to an exercise counts
  (classical item analysis; later tries are practice).
- **Analysis** (pure, `src/features/content/domain/distractor_stats.ts`): per exercise the learners `n`, the share right
  `p`, the discrimination `D` = the stronger group's share right minus the weaker group's, where the groups are the top
  and bottom 27 % of the learners who answered it ranked by their share right on the _other_ exercises that count (the
  corrected item–rest score); the median time of right answers; the share answered after a hint; per option who chose
  it, overall and in each group. The key is the option most of whose answers were right (the server has no packs).
  Shares are basis points. Thresholds live in one place (`THRESHOLDS`):
  `unused` (a wrong option chosen by < 5 % of ≥ 20 learners, or by nobody of ≥ 10 when the number of options is known),
  `chosen_by_best` (a wrong option the stronger group chooses at least as often as the key, by two or more of them, or
  ≥ 25 % of them and 10 points more than the weaker group), `negative_discrimination` (D ≤ −0.10),
  `leak_suspect` (p ≥ 0.95 of ≥ 10 learners, right answers in a median ≤ 5 s), `help_first` (≥ 60 % after a hint).
- **The evidence worked out again.** An exercise with a `chosen_by_best` option is _voided_: its answers stop counting
  towards the learners' strengths. The clearest one is voided first, every strength computed again without it and
  every exercise analysed again; then the next, one at a time (at most 10 rounds), so a flag that only a voided exercise
  caused disappears. The result is the same as if the voided exercises had never been answered (the gate checks it).
- **Privacy.** Counts and shares only; no row names a learner; an exercise answered by fewer than five learners is not
  kept (`hidden` counts them). A class's teachers can already read the raw shared answers (ADR 018), so per-class
  statistics show them nothing new; the tenant-wide statistics are for managers only.
- **Read model, written by the worker** (`025_quality.sql`): `inst.item_stats_scopes` (one row per class or whole tenant
  and subject: learners, answers, hidden, rounds, through, computed_at) and `inst.item_stats` (per exercise). Every five
  minutes `refreshItemStats` asks `inst.item_stats_due` for the scopes with answers newer than their analysis, reads them
  with `inst.item_stats_answers`, and replaces the scope's rows with `inst.item_stats_save`; these functions are security
  definer and refused to a person (`inst.current_person()` set). The API's role only reads (row-level security: a class's
  teachers their class, the tenant's managers every class and `class_id null`, the whole tenant).
- **Events.** Each flag raised since the scope's previous analysis is told once as `DistractorFlagged` (ids only: tenant,
  class, subject, exercise, option, flag, voided), appended to the outbox in the same transaction as the save.
- **Operation** `library.get_distractor_stats` (query, scope `library:read`, server): a class's or the tenant's
  statistics for a subject (optionally one exercise, or only flagged ones), or without a subject the subjects analysed.
  A flag is a sign for a person to check; nothing here changes a pack (tags and fixes go through `library.tag_distractor`
  and the authoring flows, approved by a person).
- **Erasure.** The step `enrolment` deletes the person's shared answers (ADR 018) and marks the tenant's scopes
  (`through = -1`), so the worker works them out again without the person; the receipt counts them as
  `item_stats_recounted`.
- **Where.** The plan names `src/features/content/quality`; the feature-directory rule of the linter (domain and
  application only) puts the analysis in `src/features/content/domain` and the operation and the worker pass in
  `src/features/content/application/quality.ts`.

## Consequences

- No new retention category: the statistics hold no personal data and follow their answers (a scope is worked out
  again when answers arrive or an erasure marks it). Answers removed by the retention sweep leave the last statistics
  until the next new answer of the scope.
- Options nobody chose are seen only where the number of options is known (the analysis takes it; the server has no
  packs): a screen that shows a pack can add them.
- On the device, voided exercises are not yet fed back into a learner's own evidence (⚑ does that today); a later task
  can pull the voided list into the device's fold.
- No AI system: thresholds on counts; a person decides what to change. Screens come in UI-2 (PR 19). The screen is #/inst/grades/quality (src/features/gradebook/ui/inst-quality.ts): a teacher chooses one of their classes, a manager sees the whole tenant too, then a subject's flagged exercises with their options.
- Phase 2 review, round 1: the worker no longer scans every shared answer on each pass. A new raw answer marks its
  class's scope and its tenant's in `inst.item_stats_dirty` (a trigger on `inst.shared_events`) with a number from a
  sequence; reading a scope notes that number, and saving clears the mark only if no answer came since, so an answer
  committed late, whatever its arrival time, is analysed on the next pass.
- An exercise voided by an earlier pass stays voided: the worker hands `analyse` the exercises the kept analysis voided.
  The number of options still reaches the analysis only where a screen that shows the pack adds it: a shared answer
  does not carry it.
- A voided exercise counts for nothing in the class picture (`report.get_class_insight`) of its class; the class's own
  analysis decides, so a teacher and a manager see the same picture.
- The analysis rests on the institution's basis for the sharing it reads, not on the `research` consent purpose: its
  counts serve the class's own exercises and never leave the tenant; `research` stays the purpose for any analysis
  that leaves the tenant. RECORDS_OF_PROCESSING P11 and the DPIA's LX-QUAL record that basis.
- Phase 2 review, round 2 (S2-27): a shared answer may carry `options`, how many options the exercise offered,
  sent with `choice`; the worker passes the most any answer of an exercise names to `analyse`, so an option nobody
  chose is flagged where the devices say how many there were.
- Phase 2 review, round 2 (R2-S2-08): a voided exercise counts for nothing in the class's misconception map either;
  the voided exercises of a class are read once per request (`ItemStatsStore.voided`), not once per subject.
- Phase 2 review, round 2 (R2-S2-17): a scope worked out again from the start (an erasure's recount) hands back
  nothing voided, so an exercise whose evidence went with the erased answers is judged afresh; while the evidence is
  still there, it is voided again in the same pass.
- Phase 2 review, round 2 (R2-S2-11): new answers mark their scopes once per statement (a trigger with a transition
  table), so a device's batch takes one lock per scope, in one order, instead of two upserts per answer.
