# ADR 103 · The phase-5 screens: the LMS (LTI) and programmes & registration

* **Status:** accepted (2026-12-26); UI-5 of phase 5 (docs/plan/INSTITUTIONS_PLAN.md), first part: the placement, the LMS
  (LTI) area and the programmes & registration area.
* **The owner's choices:** /mnt/project-files/mockups/phase5/CHOICES.md (2026-12-26 15:24 UTC), sections "Where it sits",
  "LMS (LTI)", "Programmes & registration", with every note. "Views" are toggles on one page; the chosen letter is the
  default view.
* **See:** ADR 054 (the institutions area, its registry and kit), 073 (spaces, sections, words per kind), 092 (LTI 1.3
  Advantage), 093 (programmes, ECTS, registration), 094 (CASE 1.1).

## Decision

### What the backend adds for the screens (the brief: "add it properly in the backend")

- **A course's kinds of work** (`Course.components`: lecture, tutorial, lab, seminar, project, fieldwork, coursework,
  exam, thesis; `enrol.define_course` `components`): the catalogue filters by them ("has a project", "no exam").
- **A programme's semesters and elective groups**: each course of a programme may name the semester it is taken in
  (1 to 24) and, an elective, its group; a programme keeps its elective groups (`groups`: key, name, the ECTS asked at
  least and at most). A group a course names must exist (`group_unknown`, words in i18n/inst-enrol); a compulsory course
  is in no group. The programme's structure screen shows them as an outline, a semester board and a table.
- **`enrol.list_sections`** (any member): the sections offered (of a term, of a course) with the class's title, its weekly
  slots, who teaches it, its places, seats taken and free, its capacity policy; the office also reads how many wait. A
  learner who is not in a class yet may not read the class (its row rules); what they need to choose a section comes
  from the security-definer function `inst.section_offerings` (`ProgrammeStore.offerings`), which answers any active
  member of the tenant and nothing else of the class.
- **`enrol.get_registration_settings`** (the office): the settings of registration kept per level, and what holds for
  the institution as a whole, for the registration window's form.
- **`enrol.list_registrations`** (the office): per learner, the sections they are registered in, their ECTS for the
  term and their limit, and the sections they wait for with their place in line (`ProgrammeStore.registrations`).
- Both lists, and enrol.list_intakes, read in a fixed number of queries whatever the tenant's size (phase-5 review
  S1-10): the intakes named (`EnrolmentStore.intakes(tenant, ids)`), the seats of many intakes
  (`intakeTakenMany`), the waiting lines of a hundred intakes at a time (`applications` with `intakeIds`) and the
  programmes of many learners (`ProgrammeStore.membersOf`). A registration's eligibility (ADR 093) reads only the
  section, its course and that course's prerequisites, and the learner's running sections, never the whole catalogue.
- **`plan.import_case_framework` `dryRun`**: the CASE package's preview, item by item against the newest framework
  imported from the same CASE document — new, changed (with the text before) and the same, and the items gone; the
  outcome (new, update, unchanged, version_taken). Nothing changes and no event is emitted (`noop`). The import screen
  shows it side by side and as three steps.
- **The LMS (LTI) area** (ADR 092 stays the ground truth of the protocol):
  - **`integ.list_lti_platforms`** (owner, admin): each platform with its deployments and the tool's addresses, whether
    the manager its launches act for still manages the tenant (`registrarActive`), and its health from what Noema keeps
    (`LtiStore.health`): people who launched in the last 7 days and the last launch, linked courses and their services,
    the courses whose class list follows the platform with the last sync and its error, deep-linking requests answered
    in the last day, gradebook columns, the grades sent, waiting (the oldest) and failed. No call to the platform: a
    card per LMS reads it at once.
  - **`integ.lti_class_status`** (a teacher of the class, a manager): whether the class is linked, to which platform and
    course, its services, whether its class list follows the platform and the log of its syncs, its gradebook columns
    and the latest grade of each learner for each column (sent, waiting with its next try, failed with the platform's
    answer). The gradebook marks each cell from it; "Retry" is `integ.lti_post_score` for that learner.
  - **`integ.lti_apply_members`** (a teacher of the class, a manager; `dryRun` gives the plan): the course's members on
    the platform (NRPS) against the class — Active members linked to a person join with their role; people linked to the
    platform whom it lists as Inactive or Deleted, or no more (a complete list only), leave with the enrolment's history
    (reason `roster_sync`, sealed with the records' key; without it: `no_key`); people added here are never touched;
    members who have not launched yet wait for their first launch (nobody to enrol; names stay on the platform, ADR 092).
    It acts as the platform's manager, as a launch does. The preview carries `planDigest` (SHA-256 of its joins and
    leaves, sorted); apply with `expectedPlan` applies only that plan: when the platform's list moved in between,
    nothing changes, nothing is logged, and the refusal `plan_changed` carries the new digest and counts, so the screen
    shows the new preview (phase-5 review S1-20; the screen "Compare, then apply" sends it — `expectedPlan` stays optional
    for the worker's and the launch's syncs, which apply what they read).
  - **`integ.set_lti_roster_sync`**: the class list follows the platform by itself — the worker syncs it once a day
    (`noema.worker.lti_rosters`, `inst.lti_roster_due`), and a launch into the course syncs it when the last sync is older
    than an hour. Each sync (by hand, automatic or at a launch, or why it failed) is kept in the course's log
    (`inst.lti_contexts.roster_log`, newest first, at most 20) — no table of its own, no person in it. Events
    `LtiRosterSynced`, `LtiRosterSyncSet`.
  - **A launch says** `firstTime` (the person's first time in the course's class: the welcome) and `presentation`
    (window or iframe). A deep-linked item may ask to open in a new tab (`newTab`): the content item carries the Deep
    Linking `window` property and `custom.noema_open=window`; otherwise the platform's `document_target` decides.
    It also says what the platform shared at sign-in (`shared`: its name and e-mail claims, when sent), which the
    welcome lists with the role (review 1 S2-12).
- Migration `065_phase5_screens.sql` (provisional number, before 090): `inst.courses.components`,
  `inst.programmes.groups`, `inst.section_offerings`, `inst.lti_contexts.roster_sync` and `roster_log`,
  `inst.lti_roster_due` (a worker function, WORKER_FUNCTIONS).

### The screens

- **Where they sit** (the owner's "Where it sits"): the staff's new pages are inside Organisation, whose sub-tabs come in
  groups — phase 4's picker of Setup and People (src/ui/screens/inst/spaces.ts, `SectionDef.groups`, `groupOf`), to
  which phase 5 adds the learning platforms (in Setup, by their area) and two groups for the academic pages (review 1
  S2-16: one Academic group held 12 sub-tabs): Programmes & registration (the area `prog`) and Graduation & credentials
  (`grad`, `cred`, `qa`). A group names its screens by id and may name whole areas, a screen joins the first group
  naming its id, else its area, else the first group. Existing sub-tabs keep their order inside their group. A section
  may lend a screen to people without some roles (`SectionDef.lent`, `sectionOf` with the person's roles): a teacher
  who is not owner, admin or staff finds the course catalogue under Teaching, so no Organisation holds it alone. A
  learner finds their degree, registering and the catalogue under Grades, in three groups of sub-tabs (review 1 S2-16:
  eight sub-tabs wrapped to four rows on a phone): Grades (Grades · To do), Registration (Course catalogue · Register
  for courses) and My degree (My programme, the degree audit, what if, the transcript). A class linked to a platform
  has "Class list from the LMS" in its menu (teachers and managers).
- **Views**: a page with several of the owner's options shows them as toggles (`instViews`); the chosen letter is the
  default, the last view picked is kept on the device per page (`keptView` / `keepView`, localStorage
  `noema-inst:view:<screen>`). The screens of `prog`, `lms`, `grad`, `cred` and `qa` extend one base for it,
  `InstViewsScreen` in src/ui/screens/inst/kit.ts (review 1 S2-19), its switch named by `inst.views`.
- **Two areas, two lazy pieces**: `lms` (build/inst-lms.js, src/features/integrations/ui) and `prog`
  (build/inst-prog.js, src/features/enrolment/ui: its entries in prog-inst.ts, its elements in prog-elements.ts,
  beside phase 4's `enrol` in inst.ts and inst-elements.ts), each 64 KB of budget in tools/esbuild.mjs; their entries (paths,
  roles, nav) are in build/inst.js.
- **The LMS**: a card per platform with its four services (launches, class lists, deep linking, grades back), amber or
  red when one needs a look; connecting one is four steps in the platform's own words (Moodle, Canvas, Blackboard,
  Brightspace or another LTI 1.3), any step at any time, the usual addresses filled from the issuer, the missing fields
  named at Save; a class's list compares then applies, follows the platform by itself with its log, or lists the
  people with where each comes from, with Sync now — in both, added here (they stay), left the platform (they leave at
  the next sync: the dry run names them), on the platform not yet in Noema (review 1 S2-13); the gradebook marks each
  grade in the cells of the work's column for the platform — sent, waiting, or refused with the platform's answer and
  Send again for that learner (review 1 S2-05).
- **`#/lti`** (src/composition/inst-door.ts): the launch hands over a session in the address; the page adopts it
  (`CloudServer.adoptSession`, a refresh-token grant), takes the tokens out of the address at once
  (`history.replaceState`), remembers the tenant and opens `#/inst/lms/launch`: the welcome the first time, a card to
  open Noema in a new tab when the teacher asked for a window and Noema runs in a frame, and a teacher's pick with a
  preview before Add, which posts the signed answer to the platform's form. When Noema stands in its own tab (that
  new tab, or a window the platform opened), the address it goes to carries the platform's return address (`?from=`,
  https only; a new tab shares no storage with the platform's frame), and the tab keeps it for its session: one line
  above each screen, "From Moodle · grades go back there · Back to Moodle" (the owner's C, review 1 S2-12).
- **Programmes**: outline (the default), semester board and table; a course opens over the page (`noema-dialog`) with
  its facts, its sections and what it needs upstream and opens downstream, each node opening that course. The
  catalogue: a searchable list (default), a week of sections and by year and kind, with grouping (semester, kind,
  department, the learner's standing), sorting (code, title, ECTS, semester, free places) and filters (the learner's
  standing: passed, taking now, on the waitlist, not passed, not taken; compulsory, elective, outside the programme;
  offered, free places, can take it, retired, other departments; has or hasn't a part such as a project or an exam).
  A retired course shows with its filter, or when it is part of the learner's record; with the unit tree unread, no
  grouping by department (review 1 S2-18, S2-20). The catalogue, registering and the office's registrations are of
  one term (review 1 S2-02): the term in the address (`?term=`), else the one the open window registers for, else the
  current one, else the next; the heading names it and a picker changes it; a section of another term is never
  offered. The window: one form (default) and the rules as whole sentences with the fields inside (review 1 S2-06),
  naming the term it registers for; the days are checked in order before anything is sent, each part saved is one
  command with its own key and a part that failed is named (review 1 S2-15); exceptions per programme or section as
  sentences, added and cleared there. Registering: a basket whose every section is checked by
  `enrol.check_eligibility` (the rule's words from i18n/inst-enrol, the course's code and the section's title as
  `{courseWord}` / `{classWord}`), only what the checks allow is sent, and the rest checked again after each one
  registered; the credits over the programme's limit are flagged; Drop asks first (review 1 S2-10, S2-11); build your
  week; guided steps. The office: fill per section (default), students with
  problems (over the limit, waiting, no course, a clash), the requests queue (offer, decline with the office's reason,
  written there and sent to the learner; offer the free places).
  The CASE 1.1 import: side by side (default) and three steps.
- **Demo data for the gates**: src/composition/inst-fake-lms.ts (a fake Moodle: token, memberships, a line item, scores,
  launches) and src/composition/inst-fake-university.ts (the BSc in Physics); tests/inst_phase5_lms.js and
  tests/inst_phase5_prog.js (320 and 1280 px, axe, five languages) are the areas' gates.

### The second part (2026-12-27): graduation and transcripts, certificates and credentials, quality assurance

UI-5's second part follows the first's patterns (views as toggles with the chosen letter as default, kept per page;
Organisation's academic groups for the office; a learner's pages under Grades), with the owner's choices in the sections
"Graduation & transcripts", "Certificates & credentials" and "Quality assurance" of the same CHOICES.md, every note.

- **Three areas, three lazy pieces**: `grad` (build/inst-grad.js), `cred` (build/inst-cred.js), both in
  src/features/credentials/ui, and `qa` (build/inst-qa.js, src/features/analytics/ui); their entries in grad-inst.ts,
  cred-inst.ts and qa-inst.ts, their elements in grad-elements.ts, cred-elements.ts and qa-elements.ts. Organisation ›
  Graduation & credentials names the areas `grad`, `cred` and `qa` (Programmes & registration names `prog`). `grad` and `qa` are 64 KB of budget each; `cred` is 80 KB
  (it carries the QR encoder the PDF prints with, the certificate's likeness and the public check), measured at 70.3 KB.
  What the three share is src/ui/screens/inst/p5-kit.ts (`P5Screen`, on `InstViewsScreen`: the area's words by
  prefix, words per tenant kind, a refusal's own words, numbers and dates; one sheet under `.ia-p5`), beside the inst
  kit so that no feature's screens import another feature's (review 1 S2-19).
- **Graduation and transcripts** (a university): the rules as nested blocks (default) and as a table with their
  versions; the degree audit as progress per requirement (default) and as a map; what if as change and compare
  (default) and as scenarios; the office's transcripts as preview and sign (default) and as a batch whose rows open the
  preview; the learner's transcript as the document. A requirement without its own label is named by its kind
  (`inst.grad.req.<kind>`).
- **Certificates and credentials** (a school, a centre, a university; a micro-credential is a "badge" at a school or a
  centre): a micro-credential's definition as a form from outcomes (default), with the badge beside, and from a module
  or Roadmap (its outcomes filled in to trim); awarding as automatic with review (default, a switch for automatic), who
  meets it and one student's evidence; issuing a certificate as preview then issue (default), template and batch, and
  PDF and digital together (the wallet's offer at once); the credentials issued, read by learner or by
  micro-credential; one credential's page, where it is revoked with a reason (the holder is always told).
- **Outside an institution, drawn by the root** (src/composition/inst-root.ts `page`, src/composition/inst-door.ts):
  the public check `#/check/<code>` (signed out: the answer first, and check any credential by its code or file; a page
  for anyone, review 1 S2-01: the frame shows the app's name alone — no tabs, buttons, report or tutor — and the
  first-time questions wait until the person leaves it, `registerPage(…, { open })`, `asksFirstRun`) and
  the learner's credentials for life `#/credentials`, reached from My learning (Progress shows a link when the
  institutions switch is on and the person is signed in). Inside an institution a learner's credential is
  `grades/credentials/<id>`, the address a notification links to. The check page exists only with the institutions
  switch on.
- **Quality assurance** (a university; owner and admin): the export as steps with a gap check (default: choose the
  template, the programme, the terms and the as-of day; check the gaps, each with what is missing, where it comes from
  and the screen that fixes it; export, then the checksum and the files), run with a preview (every figure by section)
  and the history with checksums (made again, it says whether the bytes came out the same; run again with the same
  choice). The templates are a plugin catalogue: each tile opens its sections and fields, where each figure comes
  from and whether the app gives it today, and exports with it. Templates are built in and versioned with the app
  (ADR 106): nothing is installed or switched on from the catalogue.
- **Demo data for the gates**: src/composition/inst-fake-credentials.ts (the BSc's graduation rule, a Calculus
  certificate and one revoked, the modules' outcomes with gradebook evidence, two micro-credentials, the year's two
  terms) and `FakeInstitutions.runJobs()` in src/composition/inst-fake.ts (the worker runs the export jobs queued);
  tests/inst_phase5_grad.js, tests/inst_phase5_cred.js and tests/inst_phase5_qa.js (320 and 1280 px, axe, five
  languages) are the areas' gates. tests/a11y.js lists no institution screens; these are covered by their gates' axe.

### Review 2 of the screens (2026-12-27)

The second review of the screens (reviews/phase5/review-2-S2-screens.md, and the screen-side findings of the backend's,
review-2-S1-backend.md) changed what follows; each finding has a step in its area's gate.

- **The learning platforms**: registering a platform, editing it and taking over a registration are the owner's
  (`lms.connect`, S1-R2-04); an admin reads that the owner does it, instead of walking into a refusal. Applying the class
  list is pinned to the plan shown (`expectedPlan`, its digest): when the platform's list changed in between, the screen
  says so and shows the new plan, and Sync now names what it does (who joins, who leaves) and is off when there is
  nothing to apply. The People view reads the platform once (one dry run, which now also says who stays, `kept`). The
  line "you came from …" is no longer read from the address: the launch keeps where the person came from in the tab
  (src/features/integrations/ui/lti-origin.ts), a new tab gets it by a one-use hand-off, and the platform's name and
  whether grades go back come from the launch (`issuer`, `gradesBack` of `integ.lti_launch`). A platform's card names the
  classes whose grades failed or wait, at most five, each a link to its gradebook (`gradeClasses` of the platform's
  health).
- **Credentials**: a holder downloads their own certificate's PDF by the holder's path (`mine`), so a learner who left
  still gets it; a guardian keeps the institution's path. Picking a learner is a search as you type, a page of 20 at a
  time, instead of a list of the first learners; the candidates of a micro-credential are read page after page, and
  Check now sweeps every page while it says how far it is. The defaults: five pages of candidates shown before Check
  more, and a batch of certificates takes at most 100 ready learners at once.
- **Transcripts**: the office revokes a transcript from its list, with a reason, and issuing a new one for the same
  learner and programme replaces the valid one (ticked by default); the list shows valid, revoked and replaced ones. The
  public check of a replaced transcript links to the one that replaced it. My transcript picks among the learner's
  programmes and lists what was revoked. Until the owner answers whether the registrar (staff) issues transcripts, the
  office's staff see the Transcripts page and preview and issue (a separate commit, easy to take back).
- **Transcripts are not "for life" yet** (S2-R2-11): `#/credentials` lists credentials only, so a person who left keeps
  their certificates and badges but not their transcript, which lives in the institution's Grades. Whether transcripts
  belong there is the owner's question; listing them would take a holder's read of their own transcripts (row-level
  security already allows `person_id = current_person()`).
- **Programmes and registration**: a learner's catalogue and Register open on the term the open window registers for, as
  the office's do: `enrol.get_programme_progress` carries the window in force (`registrationWindow`), and the term
  picker marks that term "registration open". The office's registrations are read a page of 100 learners at a time, with
  each learner's problems worked out on the server (`enrol.list_registrations`: over the limit, waiting, a clash, and a
  programme's learner with no course this term), and only the term's registration requests (`termId`, `kind` of
  `enrol.list_applications`). Offer asks the office why, as Decline does, so no sentence of the app is kept as a reason.
  The reason of a decision is the school's note: the office reads it and the learner does not, which the field's tip
  now says. Percentages are written as each language writes them (50% in English and Greek, 50 % in German, French and
  Russian).
- **Quality assurance** is its own group in Organisation, apart from Graduation & credentials.
- **Pieces and budgets**: a screen may come with a lazy piece of its own (`InstScreenDef.piece`, one of `INST_PIECES`).
  The registration window and the CASE import, set up once a term, are build/inst-prog-setup.js (30.8 KB, budget 48),
  and build/inst-prog.js went from 62.5 KB to 47.1 KB of its 64. After this review build/inst-lms.js is 33 KB,
  build/inst-grad.js 58 KB and build/inst-cred.js 75.1 KB of their budgets (64, 64 and 80), and build/inst.js 105.8 KB of
  its 106.

## Consequences

- The catalogue's filters that need no new data are worked out in the app from what the learner's progress says:
  passed (completed), active (running), failed (ended without passing and not dropped), deactivated (a retired course),
  other departments (a course of another unit than the learner's programme), electives (of the learner's programme).
- The second part's words are three i18n components: inst-grad, inst-credentials and inst-quality (the backend's own
  stay in inst-cred and inst-qa), each in en, el, ru, de and fr and checked for the informal register.
