# ADR 106 · Quality-assurance packs of a programme: templates as plugins, reproducible exports

* **Status:** accepted (2026-12-26); plan task U1-QA of phase 5 (docs/plan/INSTITUTIONS_PLAN.md, code Κ4: "templates as
  plugins (e.g. HAHE)"; acceptance "the export reproduces identically", gate tests/qa_export.js); the owner's decisions
  that hold for every phase (aggregates need groups of at least five; teachers are never ranked by their learners'
  results; build on what the school already keeps; every user-visible word through i18n) and the owner's choices for the
  screens of UI-5 ("Quality assurance": templates as a plugin catalogue; run an export as steps with a gap check, also as
  a run with a preview and as a history with checksums).
* **See:** ADR 010 (contexts: C19 reports), 011 and 017 (operations of kind job, the worker), 016 and 039 (the switches),
  020 (plugins and the microkernel), 093 (U1-PROG: programmes, ECTS, registration, the read port of progress), 095
  (S1-REP: k-anonymity, the anonymous evaluation, exports and their receipts), 101 and 102 (U1-GRAD: graduation rules and
  transcripts).
* **Standards:** Standards and Guidelines for Quality Assurance in the European Higher Education Area (ESG), Part 1,
  adopted in Yerevan, May 2015 (enqa.eu); HAHE (ΕΘΑΑΕ), "Standards for Quality Accreditation of New Undergraduate
  Programmes in Operation", July 2021 (ethaae.gr), sections 1–12 with section 8's key performance indicators (intake,
  progression, success and drop-out, satisfaction) and section 9's pass rates.

## Decision

### A template is a plugin that places measures

- A quality-assurance template (`QaTemplate`, src/contracts/qa-exports.ts) names the standard it follows (name, version,
  link), its title and sections in its own words (`en` always; the first-party ones in en, el, ru, de, fr) and its
  fields: a key, the section it sits in, whether the standard requires it, and the measure it holds. A template computes
  nothing of its own: it can only place measures of `QA_MEASURES`, each of which declares its source — where the number
  comes from — its unit and whether it is about learners. A field of the measure `manual` is what the institution
  writes itself (a policy, a narrative, the external review): it is always a gap.
- Templates are plugins of the microkernel (ADR 020): kind `export`, providing `qa-template:<id>`, permission
  `read:report`, first-party, loaded when first needed (src/plugins/qa/catalog.ts over src/plugins/registry.ts). Each is
  checked when loaded (`checkQaTemplate`: its id is its plugin's, its version the plugin's, sections unique, fields
  unique and placed in a known section, measures known, words in `en`); one that is refused at registration (bad
  manifest, a taken id), does not load, or fails its check is not offered, and the catalogue says why
  (`QaTemplateCatalog.failures`, src/ports/qa-templates.ts). The first-party templates: `esg-2015@1` (the generic one: the
  ten standards of ESG Part 1) and `hahe-programme@1` (HAHE's twelve sections). A deployment adds its own by passing
  plugins to `qaTemplateCatalog`. Third-party code still is not run (ADR 020); a template is data.

### The measures and their sources

| Source | Measures | About learners | Switch |
| --- | --- | --- | --- |
| `programme.structure` (U1-PROG) | ECTS required, most ECTS a term, compulsory and elective courses and their ECTS | no | — |
| `programme.cohort` (U1-PROG `cohort`) | admitted as of the day, admitted in the period, left in the period | yes | — |
| `programme.registrations` (U1-PROG `progress`) | sections offered, registrations, completed of those ended, ECTS earned per learner registered | yes (sections: no) | — |
| `report.results` (S1-REP's results) | final grades, share passing, mean, distribution (small bins merged) | yes | `school_reports` |
| `report.attendance` (S1-REP's attendance) | lessons held, attendance (present or late of the marks not excused) | yes (lessons: no) | `school_reports`, `lessons` |
| `staff.teaching` | teaching staff of the sections (counted together), learners registered per teacher | ratio: yes | `school_reports` |
| `evaluation.results` (S1-REP's evaluation) | evaluations held, shown, their answers, mean agreement (Likert ×100) | answers: yes | `course_evaluation` |
| `graduation.graduates` (U1-GRAD transcripts) | graduates (a transcript of the programme issued in the period with the audit met), median months to it from admission | yes | `graduation` |
| `graduation.rules` (U1-GRAD) | a version published, how many | no | `graduation` |

- Admissions, registrations and graduates are of the programme's learners; results, attendance, staff and evaluations
  are of its sections — the classes offered for its courses in the pack's terms — and everyone in them. Evaluations count
  only once shown by S1-REP's rules (closed, at least five answers); their free text never enters a pack.
- A count may be 0 (nobody left); a rate or a mean with nothing under it, or a source with nothing in the period (no
  section, no evaluation), is no value.

### A pack: as of a day, the same bytes every time

- A pack is asked for with a template, a programme, the terms it covers (1–12 of the calendar) and an as-of day. The
  data stop at the start of the day after the as-of day — or after the last term, whichever comes first — in the
  institution's time zone: what was admitted, registered, ended, graded, recorded, answered, issued or published later
  does not count. The as-of day may not be in the future (`as_of_future`: its data would still change) nor before the
  first term (`as_of_before`).
- Every field is a value, suppressed or a gap. About fewer than five learners (MIN_GROUP, ADR 095): `suppressed`, reason
  `min_group`, the value null and the number of learners not said. No value: a `gap`, reason `no_data`, `switched_off`
  (its source's feature is off in the tenant: never a guess) or `manual`. The gap check is the manifest's list of gaps
  in the template's order, with their source and whether the standard requires them.
- Each field is a number about the whole programme, not a row of a tree, so S1-REP's complementary suppression has no
  siblings to apply to; a distribution's small bins are merged as S1-REP merges them. A distribution counts learners,
  not grades: each learner once, at the mean of their finals over the pack's sections, so a bin's minimum group of five
  is five people (phase-5 review S1-22; S1-REP's distribution is per section, one grade per learner already).
- A field's `value` is a number (a flag is 1 or 0, so every value has one JSON type); a distribution's bins are in
  `bins` instead, and `value` is null there. In `fields.csv` the one `value` column writes the bins as
  `from-to:count;…`.
- No person is named in a pack: not a learner, not a teacher. The staff are a count; nothing is per teacher, so nothing
  can rank them.
- The files (src/features/analytics/domain/qa/pack.ts): `manifest.json`, `data.json` (the sections with their fields),
  `fields.csv` and `gaps.csv` (RFC 4180, CRLF; a text starting with = + - @ is quoted with an apostrophe). Deterministic:
  fields in the template's order, files in that order, JSON with sorted keys and two-space indents, no instant of the
  clock (the scope's instants come from the as-of day). The manifest names the template and standard, the scope, the
  minimum group, the counts, the gaps and every other file with its size in bytes and its sha-256. The manifest's
  sha-256 is the pack's checksum.
- Who: the institution's managers (owner, admin). They are the readers who see every source whole — a gradebook's
  grades are its managers', its class's teachers' and the learner's (ADR 045), so a unit's admin would see a different
  pack — and the acceptance is that the same request gives the same bytes whoever of them makes it.

### The operations

- `report.list_qa_templates` (query): the valid templates with every field's measure, source, unit, learners flag and
  requirement, the sources available in the tenant (a switched-off feature makes its source unavailable) and the
  minimum group — the plugin catalogue of the screens. Any member of the tenant.
- `report.preview_qa_pack` (query): the pack's fields, manifest (with the gap check) and checksum, kept nowhere — the
  steps' gap check and the run with a preview.
- `report.export_qa_pack` (job; the catalogue's `QaPackExportRequested`): checked and audited at once, then a job is
  queued with its event in one unit of work (the outbox, ADR 013). The worker (`qaPackJob`, wired in
  noema-worker-node.ts) makes the pack as the person who asked, checked again, keeps S1-REP's receipt (`keepExport`:
  `inst.report_exports`, kind `qa_pack`, the parameters — template, programme, terms, as-of day —, the number of fields
  as its rows and the checksum, never the content), audits it and emits `ExportReady`; the job's result (jobs.get) is
  the receipt, the checksum, the manifest, the fields and the files.
- `report.list_qa_exports` (query): the history — each receipt's template, programme, terms, as-of day, fields, checksum,
  who and when, newest first, of one programme when given. `integ.get_export` makes a pack again from its receipt
  (`regenerate.qa_pack`) and says whether it came out the same (`same`: the checksum equals the receipt's).
- S1-REP's exports gain two small things for this: `ExportContent.digest` (an export kind's own checksum, kept and
  compared instead of the hash of its text) and a file's `mediaType` (a pack mixes JSON and CSV); the store lists
  receipts of one kind (`SchoolReportsStore.exports(…, kind)`). U1-PROG's store gains `cohort` (a programme's admissions,
  as the asker may see them), implemented in memory and Postgres and covered by the contract tests.

### The contract

- Switch `qa_exports` (per tenant, ADR 016; it needs `programmes` on): off, every operation is refused with
  `switched_off` and the receipts stay. 067_qa_exports.sql adds it to the switches' check and `qa_pack` to the export
  kinds' check; no new table (the receipts are S1-REP's, under its row-level security: who asked and the managers).
- Every refusal has its rule (`QA_RULES`: erasing, template_unknown, programme_unknown, term_unknown, as_of_future,
  as_of_before, cohort_too_large — at most 5 000 learners a pack) with words `inst.qa.problem.<rule>` in i18n/inst-qa, with
  the words of every measure, source, state, reason and unit in en, el, ru, de, fr.
- Personal data: a pack holds aggregates only, under the minimum group, and names no one; its receipt is S1-REP's (record
  of processing P34, erased and exported with the person as S1-REP's receipts are). No new processing of personal data.

## Consequences

- UI-5's screens: the template catalogue from report.list_qa_templates; the steps (template, programme and terms, as-of
  day, the gap check from report.preview_qa_pack, then the export and its job); the run with a preview; the history with
  checksums from report.list_qa_exports, with "made again: the same" from integ.get_export.
- A small programme shows many suppressed fields; that is the rule, not a fault.
- A unit's admin does not make packs: the grades are not theirs to read whole. A quality unit that should make them is
  given the manager's role, or a later decision gives a reader for packs its own access to the sources.
- A new measure is a new entry of `QA_MEASURES` with its source, a computation in
  src/features/analytics/domain/qa/measures.ts and its words; templates then place it.
