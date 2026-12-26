# ADR 100 · The phase-5 screens: the LMS (LTI) and programmes & registration

* **Status:** accepted (2026-12-26); UI-5 of phase 5 (docs/plan/INSTITUTIONS_PLAN.md), first part: the placement, the LMS
  (LTI) area and the programmes & registration area. **Provisional number** (100): renumbered at merge.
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
- Migration `089_phase5_screens.sql` (provisional number, before 090): `inst.courses.components`,
  `inst.programmes.groups`, `inst.section_offerings`.

## Consequences

- The catalogue's filters that need no new data are worked out in the app from what the learner's progress says:
  passed (completed), active (running), failed (ended without passing and not dropped), deactivated (a retired course),
  other departments (a course of another unit than the learner's programme), electives (of the learner's programme).
