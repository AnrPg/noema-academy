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
    It acts as the platform's manager, as a launch does.
  - **`integ.set_lti_roster_sync`**: the class list follows the platform by itself — the worker syncs it once a day
    (`noema.worker.lti_rosters`, `inst.lti_roster_due`), and a launch into the course syncs it when the last sync is older
    than an hour. Each sync (by hand, automatic or at a launch, or why it failed) is kept in the course's log
    (`inst.lti_contexts.roster_log`, newest first, at most 20) — no table of its own, no person in it. Events
    `LtiRosterSynced`, `LtiRosterSyncSet`.
  - **A launch says** `firstTime` (the person's first time in the course's class: the welcome) and `presentation`
    (window or iframe). A deep-linked item may ask to open in a new tab (`newTab`): the content item carries the Deep
    Linking `window` property and `custom.noema_open=window`; otherwise the platform's `document_target` decides.
- Migration `065_phase5_screens.sql` (provisional number, before 090): `inst.courses.components`,
  `inst.programmes.groups`, `inst.section_offerings`, `inst.lti_contexts.roster_sync` and `roster_log`,
  `inst.lti_roster_due` (a worker function, WORKER_FUNCTIONS).

### The screens

- **Where they sit** (the owner's "Where it sits"): the staff's new pages are inside Organisation, whose sub-tabs come in
  groups — phase 4's picker of Setup and People (src/ui/screens/inst/spaces.ts, `SectionDef.groups`, `groupOf`), to
  which phase 5 adds the learning platforms (in Setup, by their area) and a third group, Academic (the programmes and
  registration pages, by their area): a group names its screens by id and may name whole areas, a screen joins the
  first group naming its id, else its area, else the first group. Existing sub-tabs keep their order inside their
  group. A learner finds their degree, registering and the catalogue under
  Grades (Grades · To do · Course catalogue · Register for courses · My programme). A class linked to a platform has
  "Class list from the LMS" in its menu (teachers and managers).
- **Views**: a page with several of the owner's options shows them as toggles (`instViews`); the chosen letter is the
  default, the last view picked is kept on the device per page (`keptView` / `keepView`, localStorage
  `noema-inst:view:<screen>`).
- **Two areas, two lazy pieces**: `lms` (build/inst-lms.js, src/features/integrations/ui) and `prog`
  (build/inst-prog.js, src/features/enrolment/ui: its entries in prog-inst.ts, its elements in prog-elements.ts,
  beside phase 4's `enrol` in inst.ts and inst-elements.ts), each 64 KB of budget in tools/esbuild.mjs; their entries (paths,
  roles, nav) are in build/inst.js.
- **The LMS**: a card per platform with its four services (launches, class lists, deep linking, grades back), amber or
  red when one needs a look; connecting one is four steps in the platform's own words (Moodle, Canvas, Blackboard,
  Brightspace or another LTI 1.3), any step at any time, the usual addresses filled from the issuer, the missing fields
  named at Save; a class's list compares then applies, follows the platform by itself with its log, or lists the
  people with where each comes from; the gradebook marks each grade sent, waiting or refused beside the final grade,
  with Send again.
- **`#/lti`** (src/composition/inst-door.ts): the launch hands over a session in the address; the page adopts it
  (`CloudServer.adoptSession`, a refresh-token grant), takes the tokens out of the address at once
  (`history.replaceState`), remembers the tenant and opens `#/inst/lms/launch`: the welcome the first time, a card to
  open Noema in a new tab when the teacher asked for a window and Noema runs in a frame, and a teacher's pick with a
  preview before Add, which posts the signed answer to the platform's form.
- **Programmes**: outline (the default), semester board and table; a course opens over the page (`noema-dialog`) with
  its facts, its sections and what it needs upstream and opens downstream, each node opening that course. The
  catalogue: a searchable list (default), a week of sections and by year and kind, with grouping (semester, kind,
  department, the learner's standing), sorting (code, title, ECTS, semester, free places) and filters (the learner's
  standing: passed, taking now, on the waitlist, not passed, not taken; compulsory, elective, outside the programme;
  offered, free places, can take it, retired, other departments; has or hasn't a part such as a project or an exam).
  The window: one form (default) and the rules as sentences with the fields inside; exceptions per programme or
  section as sentences. Registering: a basket whose every section is checked by `enrol.check_eligibility` (the rule's
  words from i18n/inst-enrol, the course's code and the section's title as `{courseWord}` / `{classWord}`), only what
  the checks allow is sent; build your week; guided steps. The office: fill per section (default), students with
  problems (over the limit, waiting, no course, a clash), the requests queue (offer, decline, offer the free places).
  The CASE 1.1 import: side by side (default) and three steps.
- **Demo data for the gates**: src/composition/inst-fake-lms.ts (a fake Moodle: token, memberships, a line item, scores,
  launches) and src/composition/inst-fake-university.ts (the BSc in Physics); tests/inst_phase5_lms.js and
  tests/inst_phase5_prog.js (320 and 1280 px, axe, five languages) are the areas' gates.

## Consequences

- The catalogue's filters that need no new data are worked out in the app from what the learner's progress says:
  passed (completed), active (running), failed (ended without passing and not dropped), deactivated (a retired course),
  other departments (a course of another unit than the learner's programme), electives (of the learner's programme).
