# ADR 078 · The institution's library with approved versions, course templates and copying a course to a new term

* **Status:** accepted (2026-12-26); plan task S1-LIB of phase 4 (docs/plan/INSTITUTIONS_PLAN.md, proposal codes Δ5, Δ7);
  the owner's choices for the screens of phase 4 (2026-12-24: the school library as a list with status; copying a course
  to a new term as a checklist).
* **See:** ADR 010 (the bounded contexts: C6 content, C5 planning), 060 and 061 (lesson plans and Claude's drafts of them),
  035 and 037 (assignments and rubrics), 018 (a class's Roadmaps), 075 (units and the roles given in them: "The
  contract"), 076 (the academic calendar), 016 and 039 (the tenant's switches), 013 (an event with every change).

## Context

A school shares material across its classes: a head of department wants the lesson plans and assignments their teachers
use to be the department's, reviewed once; a teacher wants next year's class to start from this year's course without
retyping it. Phases 2 and 3 already keep everything a course is made of — lesson plans (PD2-PLAN), assignments with
rubrics, the Roadmaps a class follows — each in its own store, tied to one class. The plan asks for a library with
content versions and an approval workflow, course templates, and a copy to a new term whose acceptance is: **copying a
course carries no data about learners**.

## Decision

### The library is made of what the school already has

- A **library item** (`inst.library_items`, `li_…`) holds one kind of material: a `lesson_plan`, an `assignment` (with
  its rubric), a `roadmap`, or a `course` — a **course template**: the plans, Roadmaps and assignments of a class, each
  assignment's due time kept as "day *n* of the term, at hh:mm" in the tenant's time zone (`CourseBody`,
  src/contracts/school-library.ts).
- **A version is always made from a source the school has** — a plan, an assignment, a class's Roadmap, a class's whole
  course — never from free text, so there is no second editor and no parallel store: the item keeps a copy of the
  source's *body*, and using it makes ordinary drafts in the stores of those features again.
- **What is never taken:** a plan's class, its reteaching lesson, its AI mark and review, its author; an assignment's
  learners, variants, extensions, groups, submissions, grades and feedback. A **discarded** plan, **Claude's draft not
  yet published** (`copyRefusal`, ADR 061) and an **agent's assignment draft nobody approved** (ADR 041) are refused
  (`source_discarded`, `source_ai_draft`); a **reteaching lesson** (made for particular learners from the class picture)
  is refused (`source_reteach`). Nothing an AI wrote unreviewed reaches the library.

### Scoped to units, inherited below

- An item is **shared in a unit** of the school (ADR 075) or in the whole institution (`unitId` null). A search from a
  class (or a unit) finds what its own unit, **every unit above it** and the whole institution share — never what a unit
  below or beside shares (`reachOf`; the answer marks the inherited ones and names their unit). A class with no unit of
  its own reaches from the school's root.
- Every member of the staff (owner, admin, teacher, staff) reads the items and their published versions; a learner or a
  guardian never sees the library (`not_staff`, and the row rules).

### Versions and their approval

- A version moves **draft → submitted → approved | returned**, **approved → published**; publishing **supersedes** the
  version published before and makes the new one the item's. One version of an item is on its way at a time
  (`version_open`; a unique index). A returned version stays as it was; its maker saves a new one.
- **The maker** changes and sends a draft (`not_maker`). **Someone who may approve in the item's unit** decides on a sent
  version: the unit action **`library.approve`** (UNIT_ACTIONS; the built-in unit role `admin` holds it; a tenant's own
  role may allow it), given in that unit or a unit above it — never below or beside — or a manager of the tenant.
  **Never its own maker** (`own_submission`, four eyes) and **never an agent or a service** (`person_acts`). A return
  carries a note that says what to change. The maker or an approver publishes an approved version.
- `library.list_reviews` is a person's queue: sent versions they may decide on, and approved ones waiting to be
  published.
- The database keeps the same workflow (044's `library_version_guard`): a version is inserted as a draft numbered one past
  the item's last, in the item's unit; a sent version's content never changes; the steps and four eyes are checked again
  there, and the row rules (generated from TABLE_POLICIES) let a draft be seen by its maker and the approvers only.

### Using an item, copying a course

- **`library.use_item`** puts a published item into a class the caller teaches (a manager: any): a lesson plan becomes a
  **draft plan** of the class, an assignment a **draft assignment** for the whole class due at the time the caller names
  (with its rubric), a Roadmap is attached. A course is copied instead (`use_copy`).
- **`plan.preview_copy`** and **`plan.copy_course_to_term`** copy a course — from a class the caller teaches (the term it
  ran in: named, or the term of its first due day) or from a published course template — into a class the caller teaches
  for a **term** of that class's calendar (ADR 076: the periods of its unit and every unit above it): plans and
  assignments as **drafts** in the caller's name, rubrics with their assignments, Roadmaps attached (one already attached
  stays).
- **Only some parts (phase 4 screens):** both take `parts`, a checklist of `plans`, `roadmaps` and `assignments`
  (`COPY_PARTS`; at least one; all of them when absent): only those parts of the course are previewed and copied. What
  never copies stays locked whatever is ticked.
- **Dates move to the new term:** a due time on day *n* of the old term is due on day *n* of the new one at the same local
  time (the tenant's time zone; a wall time the clock skips is taken an hour later). Past the new term's end it is its
  last school day (`after_term`), before its start its first (`before_term`); a day that is no school day (a weekend, a
  holiday of the calendar) moves to the next school day of the term, or the last one before it at the term's end
  (`not_school_day`). The preview names each move and why.
- **Nothing about learners ever copies:** no enrolment, guardian, post, submission, grade, feedback, variant, extension,
  group, peer review, reteaching lesson, prediction or class picture (`NEVER_COPIED`; the preview and the answer name the
  list and say `learners: 0`). Copied assignments are for the whole class, whatever learners the source named. Nothing
  reaches a learner until a teacher publishes.
- A copy is recorded (`inst.course_copies`, `cc_…`: source, class, term, the ids it made, who, when) and made **once per
  source, class and term** (`already_copied`; a unique index), so a retried call makes nothing twice.

### Around it

- **The switch:** the tenant's feature `library` (settings `library.enabled`, ADR 016/039). Off, every operation here is
  refused (`switched_off`) and the data stays. Lesson plans come and go only while `plan` is on too
  (`plan_switched_off`).
- **Operations** (the operation registry; queries on MCP): library.create_item, library.save_version,
  library.submit_for_approval, library.approve, library.reject, library.publish, library.archive_item, library.use_item,
  plan.copy_course_to_term (commands); library.search, library.get_item, library.list_reviews, plan.preview_copy
  (queries). **Events** (ids and counts only): LibraryItemCreated, LibraryVersionSaved, LibraryItemSubmitted,
  LibraryItemApproved, LibraryItemRejected, LibraryItemPublished, LibraryItemArchived, LibraryItemUsed, CourseCopied.
  Every change and every refusal by a rule is audited.
- **Refusals** are `input.constraint` with `params.rule` (one of `LIBRARY_RULES`); their words, and those of the kinds,
  version states, what never copies and why a day moved, are in i18n/inst-library (en, el, ru, de, fr), naming the
  class and the unit in the tenant's own words (`{classWord}`, `{unitWord}`, ADR 073).
- **Storage:** migration 044_school_library.sql (tables, triggers, the unit action in `role_definitions`' check and the
  feature in `feature_switches`' check, added to what they accept so that other migrations keep theirs), policies in 090;
  the SchoolLibraryStore port (src/ports/school-library.ts) with memory and postgres adapters and its contract.
- **Erasure:** a person's items, versions (made, decided, published) and copies stay for the tenant with their name
  anonymised (006); they are staff work, not part of a person's export.

## Consequences

- One store per kind of material stays the truth: the library holds bodies and versions, using and copying make ordinary
  drafts that the planning and assignment features already check, publish and show.
- A copy's acceptance holds by construction (bodies carry no learner field; copies are drafts for the whole class) and is
  checked by the gate tests/course_copy.js, which also runs the workflow, the unit scoping, the date moves, the switch and
  the words; tests/rls_isolation.py checks the row rules and triggers on PostgreSQL.
- An approver's reach follows the tree: a department head approves for their department and below; moving a unit moves
  who may approve its items.
- Rollback: the tenant's switch `library` off hides it all; the tables are additive and no phase-2 or phase-3 flow changes.
