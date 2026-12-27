# ADR 095 · The school's reports, the staff's workload, the anonymous course evaluation and the exports

* **Status:** accepted (2026-12-26); plan task S1-REP of phase 4 (docs/plan/INSTITUTIONS_PLAN.md, codes Κ1, Κ2, Κ3, Κ5);
  the owner's decisions for phase 4 (aggregate views and anonymous evaluations need groups of at least five; teachers are
  never ranked by their learners' results; nothing written by an AI reaches anyone without a person's approval) and the
  owner's choices for S1-REP (the reports as tabs — attendance, results with the distribution of grades, homework load,
  exam calendar coverage, the staff's workload as a fact sheet for managers, never a ranking —, each filtered by a unit's
  subtree and a term; an evaluation's free text reaches the teacher only after a person reviewed it; teachers see their
  own course's results, managers the aggregates; CSV and XLSX-ready exports of reports, OneRoster results if cheap, each
  export audited; xAPI to an LRS is S1-LRS's).
* **See:** ADR 010 (contexts: C19 reports, C20 integrations), 016 and 039 (the switches), 045 (G1-BOOK: the gradebook), 073
  (the words of each kind of institution), 075 (S1-HIER: the tree and its roles), 081 (S1-CLS: attendance), 083 (S1-ASG:
  the homework load), 087 (S1-ASM: exams), 089 (S1-MARK: marking), 091 (S1-GRD: groups under five never compared).

## Decision

### The tabs: a unit's subtree and a term, nothing about fewer than five

- report.get_institution_report reads one tab — `attendance` (lessons held, the shares present, late, absent and excused),
  `results` (learners with a final grade in the term, its mean, the share passing and the distribution in bins of the
  class's scale), `homework` (pieces, estimated minutes, minutes per learner a week, work published over a limit) or
  `exams` (exams, scheduled or not, classes without one, days a class sits two or more, the first and last) — for a unit's
  subtree (absent: the whole school, a manager's) and a term of the school's calendar. Its rows follow the tree: the top,
  then each class and each unit below with its classes, in the tree's order (names, then ids).
- Who reads a tab: a manager, or a role allowing `learner.view` in the unit or above. An unknown unit or term is refused
  (`unit_unknown`, `term_unknown`); a scope of more than 400 classes too (`too_many`).
- k-anonymity (src/features/analytics/domain/k-anon.ts): every cell about learners stands on at least `MIN_GROUP` = 5. A
  row of fewer is suppressed (its cells null, named in `suppressed`); a lone suppressed row among its siblings takes a
  second one with it (complementary suppression), so that it is not worked out from its parent by difference; the bins of a
  distribution with fewer than five learners merge into their neighbours. Counts of lessons, pieces and exams are about the
  school's work, not about learners, and stay.

### The staff's workload: a fact sheet, never a ranking

- report.get_teacher_workload lists, per member of the staff who teaches a class of the scope (its maker, its teachers,
  its co-teachers), the classes they teach there, minutes taught so far and still to teach in the term (the timetable's
  meetings), exam responses waiting for their mark, office hours a week and their bookings — sorted by person, with a top
  row of totals and the number of staff. No column about their learners' results stands beside it and no view sorts it
  by a number.
- A manager, or a role allowing `unit.manage` in the unit or above, reads it; a member of the staff reads their own row
  (`personId`: themselves), nobody else's.

### Snapshots: the read model

- report.refresh works a tab (or the workload) out again and keeps it in `inst.report_snapshots`, one per kind, unit and
  term, replacing the last. The tabs and the exports read the snapshot when there is one (`fresh`: work it out again,
  keeping nothing), so an export can be made again the same. A snapshot about learners holds only numbers past the minimum
  group; who may read one follows its audience (`learners`: as a tab; `staff`: the workload's readers).

### The anonymous course evaluation

- A questionnaire (`inst.evaluation_forms`) belongs to the school (a manager writes it) or to a unit (also a role allowing
  `unit.manage` there): 1 to 30 questions, each Likert (1–5), a choice (2–10 options, one or several) or free text.
  report.save_evaluation_form writes it at its revision, or retires it.
- report.open_evaluation opens a questionnaire for a class for a window (at most 60 days), by a manager or whoever may
  manage the class's unit and see its learners; the evaluation copies the questions and records the class's teachers (its
  maker, teachers and co-teachers) as the course it evaluates. report.close_evaluation closes it early.
- Anonymity by construction. report.submit_evaluation, by a learner of the class themselves (never an agent), writes in
  one unit of work: a line in `inst.evaluation_ledger` (evaluation and person, no time: one answer each, read by the
  learner alone), the answer in `inst.evaluation_answers` under a random id (not the clock's `newId`) with no person and no
  time, and each free-text answer in `inst.evaluation_comments` under a random id, pending, with no person. Nothing joins
  the ledger to the answers. Event and audit name the evaluation only.
- Results (report.get_evaluation_results) only once the evaluation is closed (its window over, or closed early: results
  that grow while it is open could be read by difference) and only with at least five answers (else `shown: false` with
  `not_closed` or `too_few_answers`). The answers are read through security-definer functions
  (`inst.evaluation_answer_rows`, `inst.evaluation_comment_rows`) that check both and the reader, and return values with no
  id in a random order. Per question: the counts of each point or option and the Likert mean (×100); a question fewer than
  five answered shows no numbers. Readers: the course's teachers and whoever runs evaluations there; managers and unit
  roles also pool a questionnaire over a unit's subtree, counting only evaluations shown on their own (a small one never
  adds to a pool), with no free text and never course beside course.
- Free text: report.list_evaluation_comments and report.moderate_evaluation_comment, by a person (never an agent) who may
  run evaluations there and does not teach the course (`own_course`); approved once (`comment_reviewed`). Only approved
  text reaches the course's teachers with the results, and an agent's read of the results carries no text at all
  (`textsWithheld`), so no AI summarises it unseen.

### Exports

- integ.export_report exports a tab or the workload (the snapshot when there is one) as CSV (a cell starting with = + - @
  is quoted with a leading apostrophe) or as `noema.sheet.v1` rows typed per column, which a screen turns into an XLSX
  file; integ.export_oneroster_results exports a class's standing grades as OneRoster 1.2 CSV (categories, line items,
  results: sourcedIds — the roster source's when one brought the class —, scores in percent and dates; no name, e-mail or
  comment), a manager's. Who may read the report may export it.
- Each export keeps a receipt in `inst.report_exports` (kind, parameters, snapshot, rows, sha-256, who, when) and never its
  content; it is audited and emits its event. integ.get_export works it out again from the receipt (audited too) and says
  whether it came out the same; integ.list_exports lists one's own, a manager everyone's.
- The plan's integ.export_csv is integ.export_report (CSV and the spreadsheet), its event CsvExportRequested
  ReportExportRequested; integ.export_oneroster_results, integ.list_exports and the evaluation's operations are added. xAPI
  (integ.export_xapi, XapiExportRequested) is S1-LRS's.

### Extension points

- LX-INST: a new report kind adds its entry to `REPORT_SOURCES` (src/features/analytics/application/school-reports.ts: the
  permission it needs and a `compute` from the resolved scope) and to `REPORT_KINDS` (src/contracts/school-reports.ts) and
  the check of `inst.report_snapshots.kind` in a later migration; refresh, snapshots and exports then take it as they are.
  `reportScope` and `reportKit` (src/features/analytics/application/report-access.ts) give the scope after the reader's
  check, the gate and audited refusals; k-anon.ts gives suppression and bins.
- S1-LRS: `keepExport` (src/features/integrations/application/exports.ts) keeps a receipt, audits and emits for any
  export kind; `ExportDeps.regenerate` takes a kind's way to work an export out again; `xapi` is already an `EXPORT_KINDS`
  value and allowed by the check of `inst.report_exports.kind`.
- Wired at the merge of phase 4: LX-INST's `programme_learning` is a report kind (its `REPORT_SOURCES` entry reads the
  worker's last run for whoever may overview the unit, `learning.overview`, behind `school` and `programme_learning`, its
  snapshots read by the audience `learning`, which 059 adds to the checks), so it is kept, refreshed and exported as the
  other tabs; and S1-LRS's integ.export_xapi keeps its receipt through `keepExport` and is made again through
  `ExportDeps.regenerate` for the kind `xapi`.

### The contract

- Switches (per tenant, ADR 016): `school_reports` (tabs, workload, refresh; code Κ1, Κ2), `course_evaluation` (Κ3) and
  `report_exports` (Κ5; exporting a report also needs `school_reports`). Off: refused with `switched_off`, the data stays.
- Operations (C19, C20): report.get_institution_report, report.get_teacher_workload, report.refresh,
  report.save_evaluation_form, report.list_evaluation_forms, report.open_evaluation, report.close_evaluation,
  report.list_evaluations, report.get_evaluation, report.submit_evaluation, report.get_evaluation_results,
  report.list_evaluation_comments, report.moderate_evaluation_comment, integ.export_report,
  integ.export_oneroster_results, integ.list_exports, integ.get_export. Events (ids only): ReportRefreshed,
  EvaluationFormSaved, EvaluationOpened, EvaluationClosed, EvaluationSubmitted, EvaluationCommentModerated,
  ReportExportRequested, OneRosterExportRequested.
- Row-level security (TABLE_POLICIES, 090): `evaluation_answers` is read by no one directly (only through the functions
  above); the ledger by the learner alone; comments by whoever runs evaluations there; triggers keep answers and comments
  no more than the ledger's lines and only while the evaluation is open, and an evaluation's questions and course from
  changing.
- What those triggers count (phase-4 review S1-07): the learners who answered, kept on the evaluation (`answered`, one more
  with each line of the ledger) and never taken back, not the ledger's lines, which an erasure deletes while the erased
  learner's anonymous answer stays; counting the ledger, such an answer refused every later learner of the class.
- The ledger's lines, the answers and the texts are written only by a learner of the class (the rule `learnsIn`,
  inst.person_learns_in; phase-4 review S1-16), as the API asks: never by its teachers.
- Every refusal has its rule (`REPORTS_RULES`; words `inst.reports.problem.<rule>` in i18n/inst-reports, with the tabs,
  columns, levels, question kinds, Likert points, states and export kinds, in the school's words `{classWord}` and
  `{unitWord}`).
- Erasure and export: a person's lines in the ledger go; their name as who refreshed, wrote, opened, closed, reviewed or
  exported something is anonymised, and they leave the teachers of an evaluation; the answers and approved texts hold no
  name and stay. Their ledger lines and export receipts are part of their export. Record of processing P34.
- **Retention** (phase-4 review S1-08). An evaluation's free-text comments hold no person and stay with their evaluation
  as the school's record of it. A report export's row holds ids and counts only (who exported which report) and is kept
  for accountability (GDPR art. 5(2)), as the audit log is.

### Review round 1 (S2-04, S2-05)

- **Complementary suppression at every level (S2-04).** A complement hidden beside a small cell could be rebuilt from its
  own children when they were shown, and the small cell with it. The rows are a tree whose parents pool their children,
  so each parent gives an equation (parent = Σ children): `suppression` (src/features/analytics/domain/k-anon.ts) hides one
  more shown member of any equation that holds exactly one hidden member — a child before its parent, a row with no
  children before a unit, the smallest, then by key — until every equation holds none or at least two. Each unknown then
  sits in at most two equations and the equations joined by unknowns form a forest in which every part holds an unknown
  of a single equation, so no combination of the equations isolates a hidden row. The unit test checks it by Gaussian
  elimination on the review's three-level case and on 300 seeded random trees. A row's learner count stays shown: it is
  the size of the group, not a result, and every equation's hidden members keep their numbers out of reach.
- **Teachers are never ranked (S2-05).** A school class is normally one teacher's, so a table of class means and pass rates
  compares teachers. In the kinds about what learners achieve (`results`, `attendance`), a row whose classes are all
  taught by one person — a class, or a unit of one teacher's classes — shows no learners' numbers, as LX-INST's programme
  reports do (`one_teacher`); the complements above apply to these rows too. The homework load and the exam calendar say
  what the school asks of learners, not what they achieve, and keep their class rows. Each hidden row says why
  (`hidden`: `few_learners`, `one_teacher`, `differencing`).

### Review round 2 (S2-R2-02, S2-R2-04, S2-R2-10)

- **One suppression for every scope (S2-R2-02).** The rows a learner report hides are worked out once, over the widest
  part of the school the caller may read whose classes stay within the limit (`over`: the school for a manager, else the
  highest unit the caller heads), and every narrower scope the caller asks for reuses that set: a row hidden in the
  larger report is hidden in the smaller one too, so a small cell cannot be recovered by asking at two scopes and
  subtracting. The table says which tree it was worked over (`over`), and a saved snapshot is served only to a caller
  whose tree is the same. A caller who reads two disjoint trees cannot join them, since neither reaches the other.
- **A group is counted in learners (S2-R2-04).** The minimum of 5 counts distinct learners, never grades: a results row
  counts each graded learner once, and the bins of a distribution are merged until each holds 5 learners.
- **Staff per class are read in one query (S2-R2-10).** `SchoolStore.classStaffIn` reads the teachers of many classes at
  once; the members of the classes are read in parallel.

## Consequences

- The screens of UI-4 show the tabs, the workload sheet, the questionnaires, the learner's form, the results, the review
  queue and the exports.
- A school with few learners per class sees many suppressed cells; it reads them a level up, where the groups are larger.
- Results of an evaluation never show while it is open; a school that wants them sooner closes it early.
