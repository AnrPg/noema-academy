# ADR 091 · Early warnings, progress reports, normalisation of grades and the portfolio

* **Status:** accepted (2026-12-26); plan task S1-GRD of phase 4 (docs/plan/INSTITUTIONS_PLAN.md, codes Ζ5, Ζ6, Ζ7, ΣΤ9);
  the owner's decisions for phase 4 (early warnings are suggestions to the staff only, never shown to the learner or the
  family, with explainable signals and thresholds the school sets, and a person who reviews them and decides; no emotion,
  camera or voice; an AI may draft a report's text only as a draft a teacher edits and approves, and only a person sends a
  report; normalisation includes IRT next to z and T scores, percentiles and curves, never changes a raw grade, records
  every run and can undo it, and says who may run it; teachers are never ranked by their learners' results; aggregate
  views need groups of at least five) and the owner's choices for the screens of phase 4 (early warnings: a column of the
  gradebook and a weekly digest; progress reports: the class list with each report's status; normalisation: the table of
  raw and adjusted grades; the portfolio: a timeline with filters and a switch to a view by goal).
* **See:** ADR 010 (contexts: C9 grading, C16 learning agents, C19 reports), 016 and 039 (the switches), 019 and 024 (L2-AGT:
  reasons as codes with params, human oversight), 045 (G1-BOOK: the gradebook), 075 (S1-HIER: the tree and its roles), 077
  (S1-ENR: guardian links), 081 (S1-CLS: attendance), 087 (S1-ASM: exams and their marks sheets), 089 (S1-MARK: exam marks),
  TH1-NOT (notifications).

## Decision

### The school's grade rules

- `inst.grade_rules` keeps the school's rules and, optionally, a unit's own (the nearest unit up the tree from a class's
  unit with its own rules wins, else the school's, else the defaults of `DEFAULT_THRESHOLDS`). A manager sets the school's;
  a unit's are set also by whoever has a role allowing `unit.manage` there. They hold the warnings' thresholds (the days
  looked back on, attendance below a rate, at least so many absences, late arrivals, missing or late pieces of work, a drop
  of the grades between the earlier and the recent half of the window; a null switches a signal off; how many signals make
  a warning) and who may normalise (`managers`; `assessors`, the default: also a role allowing `learner.assess` in the
  class's unit or above; `teachers`: also the class's teachers). grade.set_rules (with the revision read) and
  grade.get_rules (the staff).

### Early warnings: suggestions to the staff

- A warning is worked out when it is asked for, never stored (src/features/gradebook/domain/warnings.ts): per learner of a
  class, the attendance records and excuses of S1-CLS, the work of the pending-work board (G1-BOOK's `WorkFact`) and the
  standing grade entries, against the thresholds in force. Each signal is a code with its words' key
  (`inst.grades.signal.<kind>`), what was measured, the threshold and the lessons, assignments or entries it rests on —
  the explanation L2-AGT gives its own proposals. Nothing infers a feeling; no camera, voice or text of the learner is read.
- agents.list_warnings: for a class (its teachers, whoever oversees it, a manager) the table of the gradebook's warning
  column, each learner's warning new or reviewed; without a class, the weekly digest — counts per class the caller teaches
  (a manager: every class), no names. agents.acknowledge_warning: a person names the signals they saw (refused when the
  warning changed since: `warning_changed`) and decides — act (with what they will do: talk with the learner, contact the
  family, refer to support, adjust the teaching, other), seen, not a concern — with a note. The review is kept in
  `inst.warning_reviews`; nothing is sent or changed by it. A warning reads as reviewed while the newest review, younger
  than the window, saw every kind of signal there is now.
- Never the learner's, the family's or an agent's: row-level security lets only the class's staff read the reviews; the
  operations are refused to agents and services (`person_acts`) and are not served over MCP. The reviews are not part of
  the learner's export (the staff's working notes; the school answers an access request as controller).

### Progress reports for families

- `inst.progress_reports`: one per learner, class and period, with its facts taken from the gradebook (the period's weighted
  final and categories, outcomes reached), the attendance and the work due in the period, a comment, a mark when an AI
  drafted the comment, its status (draft, in review, approved, sent), the guardians it went to and who made, approved and
  sent it. grade.create_progress_report (a class's teachers or a manager; drafts kept on a second call),
  grade.list_reports (the class list with status and counts), grade.get_report (whole, or previewed as the family will see
  it), grade.update_report (the comment, or the facts taken again; an approved report returns to draft),
  grade.review_report (submit, approve — with a comment —, return), grade.publish_report.
- **AI drafts only.** grade.draft_report_text is the one operation of this ADR served to agents (MCP; human oversight
  `review`, oversight ref `report:<id>`): it writes the comment of a draft and marks the report as drafted by AI. The mark
  never comes off (the database refuses), a person edits and approves, and approving and sending are refused to agents.
- **A person sends.** grade.publish_report sends approved reports (named, or every approved one of a class and period):
  each goes to its learner and to the guardians who receive reports — the members related `guardian_of` the learner, but
  those whose guardian link (S1-ENR) says they receive none (`inst.report_recipients`, security definer, answered only to
  who writes the learner's reports). Each is told (notification kind `grades.report`, e-mail by default). A sent report
  never changes (trigger); the learner and those guardians read it then, without who drafted or approved it.

### Normalisation

- Methods as Strategies (src/features/gradebook/domain/normalise.ts): z and T scores (mean + z × spread, 5 000 and 1 000
  basis points unless set), the mid-rank percentile, curves (add points capped at full marks, scale the best to a top,
  the root curve; never lowering a grade), and IRT (src/features/gradebook/domain/irt.ts):
  - Rasch's partial credit model by joint maximum likelihood: categories never observed are collapsed, items and persons
    with extreme scores are set aside step by step, Newton steps are clamped, thresholds centred to a mean of zero, and the
    abilities of persons with extreme scores estimated with the usual 0.3 adjustment; infit and outfit per item.
  - 2PL for right-or-wrong items by marginal maximum likelihood with EM (Bock–Aitkin, 41 fixed quadrature points from −4 to
    4, a log-normal prior on the discrimination), abilities as expected a posteriori.
  - Deterministic (no random start), with a convergence check: a run that does not converge is refused
    (`irt_no_convergence`); the adjusted grade is the expected fraction of the calibrated items at the learner's ability.
  Tested on generated data with known parameters (recovery, sufficiency, the score equations, determinism).
- A run adjusts the standing entries of one assessment — one category of up to 20 classes, of one assignment or dated in a
  span — one entry per learner (`one_entry_each`), at least five learners (`group_too_small`). grade.preview_normalisation
  shows every grade raw and adjusted and the group's statistics, keeping nothing; grade.apply_normalisation keeps the run
  (`inst.normalisation_runs`: scope, method, settings, statistics, IRT's items) and each adjusted value apart from its entry
  (`inst.normalised_marks`, which copies the entry's raw score: the database checks it). Grade entries never change. At most
  one run in force adjusts an entry (`already_normalised`). grade.revert_normalisation undoes a run with a reason; the run
  stays in the history. grade.get_normalisation reads a run or a class's runs. grade.get_gradebook shows each adjusted entry
  beside its raw one and the final grade worked out from the adjusted values beside the raw final, while the switch is on.
- **Who:** the school's rules for every class of the run (above). Runs are read by the staff; adjusted marks as their
  entries are. Nothing ranks a teacher: no output compares the results of one teacher's classes with another's.
- **IRT's item responses** come through the port `ItemResponseSource` (src/ports/item-responses.ts). Today:
  `examSheetResponses` — each criterion of an exam's rubric (S1-ASM) an item, its levels the categories in the order of their
  points, the marks of the exam's sheet. S1-MARK's written answers per item are added by its integrator: it passes
  `itemResponses: combinedResponses(examSheetResponses, <S1-MARK's source>)` to `handleGradesOperations` in
  src/composition/api.ts, each written item's points as its maximum.

### The portfolio

- `inst.portfolio_pieces` and `inst.portfolio_comments` (src/features/analytics/domain/portfolio.ts, application/portfolio.ts). The learner curates
  (report.add_portfolio_piece, report.update_portfolio_piece, which also removes a piece with its comments): work of an
  assignment they were set, an exam they sat, a project or evidence of their own; a title, their note, an https link
  without credentials, the goals (outcomes) it shows, a date, a star, and who reads it — the learner only (the default), the
  school too (whoever may see the learner: a teacher of a class they are in now, a role allowing `learner.view` where they
  are enrolled or above, a manager), or the family too (their guardians). report.get_portfolio: the timeline newest first,
  filtered by kind, class, goal, span or star, or grouped by goal with the gradebook's progress on each goal where the
  reader may read it. report.comment_portfolio_piece: the staff who may see the learner comment on pieces shown to the
  school; comments never change and are read by the learner and the staff, not the guardians (between the school and the
  learner). report.export_portfolio: the learner's portfolio as data (a guardian: what the family sees). Marks are not
  copied into the portfolio: a piece points at its work or exam, whose rules say who reads the mark (an exam's after
  S1-MARK's release).

### The contract

- Migration 055_grades_reports.sql: the seven tables with row-level security generated from `TABLE_POLICIES`, the
  triggers (a sent report never changes and keeps an AI's mark; a mark copies its entry's raw score and is only reverted
  with its run; a comment is on a piece shown to the school; no write in the name of a person being erased) and
  `inst.report_recipients`; the features `early_warning`, `progress_reports`, `normalisation`, `portfolio` and the
  notification kind `grades.report` added to the lists other files check.
- Ports `GradesStore` (src/ports/grades.ts) and `PortfolioStore` (src/ports/portfolio.ts) with memory and Postgres
  adapters and their contracts (src/ports/contract/grades.contract.ts); `ItemResponseSource`.
- Operations: grade.set_rules, grade.get_rules, agents.list_warnings, agents.acknowledge_warning,
  grade.create_progress_report, grade.list_reports, grade.get_report, grade.update_report, grade.draft_report_text,
  grade.review_report, grade.publish_report, grade.preview_normalisation, grade.apply_normalisation,
  grade.get_normalisation, grade.revert_normalisation, report.get_portfolio, report.add_portfolio_piece,
  report.update_portfolio_piece, report.comment_portfolio_piece, report.export_portfolio. People get the scope
  `report:write` (the operations decide whose portfolio). Events (ids only): GradeRulesSet, EarlyWarningReviewed (the
  plan's WorkloadWarningAcknowledged, renamed), ProgressReportCreated, ProgressReportUpdated, ReportTextDrafted,
  ProgressReportReviewed, ProgressReportPublished, NormalisationApplied, NormalisationReverted, PortfolioPieceAdded,
  PortfolioPieceChanged, PortfolioCommented, PortfolioExportRequested.
- Every command is audited (codes, never a note or a comment); a refusal is audited with its rule (`GRADES_RULES`; words
  `inst.grades.problem.<rule>` in i18n/inst-grades, with the signals, decisions, actions, statuses, methods and kinds).
  Each part behind its tenant's switch (off: refused with `switched_off`, the data stays; the gradebook shows raw grades).
- Under the EU AI Act the warnings, an AI's draft of a report and IRT normalisation are high-risk uses (Annex III point
  3(b): evaluating learning outcomes), docs/compliance/high_risk.json Ζ5, Ζ6, Ζ7, with their technical file, instructions
  for use, the risk map, the DPIA and the record of processing P32.
- Erasure and export: a learner's reviews, reports, adjusted marks, pieces and comments on them go; their name as the
  person who set, reviewed, wrote, approved, sent, applied or reverted something is anonymised elsewhere. Their reports,
  adjusted marks, pieces and comments are parts of their export.

### Review round 1 (S2-02, S2-13, S2-14, S2-15, S2-19)

- **IRT adjusts only its exam's grades (S2-02).** The port `ItemResponseSource` also gives `entries`: the gradebook entries an
  exam's results wrote (S1-MARK's release, one per script, and an upheld appeal's replacement, kept on the script). An IRT
  run is refused (`irt_exam_scope`, naming the entries) when any grade in its scope is not one of them, so a run never
  adjusts another assessment with the abilities of this exam.
- **Wright's correction of JML (S2-13).** Joint maximum likelihood stretches the scale by about L/(L−1) for L items. At
  convergence each threshold is multiplied by (L−1)/L and every learner is measured again against the corrected items
  (Wright and Douglas 1977, as Winsteps' STBIAS); a test recovers the slope of known difficulties within 0.04 on ten items.
  A run over fewer than ten calibrated items also warns `small_sample`.
- **A revert says why (S2-14).** `reason` is required (at least one character that is not a space); an empty one is
  refused (`reason_missing`). The undo record is part of the high-risk audit trail.
- **Clipping is counted (S2-15).** A z or T grade outside 0 … full marks is held at the bound; the summary counts them
  (`clipped`) and warns `clipped`.
- **One population per statistic (S2-19).** The summary gives `adjustedN` beside `n`: `n`, `mean` and `sd` are over every
  grade in scope, `adjustedN`, `adjustedMean` and `adjustedSd` over the grades the method adjusted (IRT leaves the learners it
  did not measure raw).

## Consequences

- The screens of UI-4 show the warning column and the digest, the class list of reports with the family's preview, the
  table of raw and adjusted grades with the runs' history, and the portfolio's timeline and goals.
- S1-MARK's integrator wires its item responses into IRT (above) and may then show exam pieces' marks in the portfolio
  after release.
- Wired in the integration of phase 4: src/composition/api.ts gives `handleGradesOperations` the item responses
  `combinedResponses(examSheetResponses, markedResponses)` (S1-MARK's released item scores, src/adapters/exam-results/
  marking.ts), and the gate `tests/grades_reports.js` runs IRT on them; an exam piece of the portfolio shows the
  released result (total and max) read through S1-MARK's script, so row-level security decides who sees it and no mark is
  copied into the portfolio.
- A school that wants fewer suggestions raises its thresholds or switches signals off; one that wants none switches
  `early_warning` off.
