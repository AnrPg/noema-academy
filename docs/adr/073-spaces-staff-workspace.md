# ADR 073 · Spaces: My learning, a workspace for an institution's staff, a school space for its learners, a Family space

* **Status:** accepted (2026-12-24); the owner's choice of model Γ (2026-12-24 11:27 UTC) and of its seven decisions
  (2026-12-24 14:36 UTC, /mnt/project-files/mockups/ia-institutions/CHOICES.md); a shell task that comes before UI-3 and
  UI-4 of docs/plan/INSTITUTIONS_PLAN.md.
* **See:** ADR 054 (the institutions area, its registry and frame), 049 (organisation settings), 015 (roles),
  docs/UI_MAP.md "Spaces".
* **Supersedes in part:** ADR 054's tab "Institutions" in the learner's frame, the area's own bar (the institution's name, its
  switcher and its sections) and the bottom bar of the area on phones (phase 2's frame C).

## Context

Phase 2 put the institutions into the learner's app as one more tab, Institutions (#/inst), with its own bar of sections
inside the page and, on phones, a second bar at the foot above the app's own. The owner (2026-12-24 11:21 UTC): schools,
universities, evening schools, centres and tutors see a different app structure than learners, not only another menu. A
teacher who opens the app sees Today, Knowledge, Discover, Vault and Progress first, and looks for their work in a seventh
tab; a phone shows two bars on top of each other; a tutor, a school and a university see the same tabs although they work
very differently. The owner chose model Γ: a workspace for the staff, the learning space for learners, with these choices:

| Decision | Choice |
|---|---|
| Where the space switcher sits | B: on the space's name (phones: in the top bar instead of the page's title; computers: at the start of the top bar, with the role) |
| The first page after signing in | C: ask each time (a page that lists the spaces, with "Remember my choice") |
| The mascot in the workspace | B: the same as in My learning, with work functions (productivity, organisation, insight, reminders) to come |
| A tutor who works alone | A: a light workspace of their own |
| A learner of an institution | C: a learner space of the school, beside My learning |
| A guardian | A: a small space of their own (Family) |
| Words per kind of institution | A: words follow the kind, and the institution can change them ("Edit Ontology terms") |

## Decision

- **A space** is what the frame shows: its name, its sections (the side rail on a computer, the bar at the foot on a
  phone), its Today, its search and notifications. One account has **My learning** (the app as before: Today, Knowledge or
  Languages, Discover, Vault, People, Progress) and one space per institution it belongs to. The kind of the space follows
  the person's roles there (src/ui/screens/inst/spaces.ts `spaceKindOf`): owner, admin, teacher or staff → a **workspace**
  (in a tenant of kind tutor, the **light workspace** of a tutor); else learner → the **school space**; else guardian → the
  **Family** space. A person with several roles in one institution sees the union of their sections.
- **Sections per space** (src/ui/screens/inst/spaces.ts `SECTIONS`), each a list of the registry's areas or screens; a
  section none of whose screens the person may open is not shown:
  - workspace: Today (the overview, my data here) · Classes · Work & exams · Grades · Teaching (its overview, lesson
    plans, the pedagogy catalogue, teacher training: a main section with these four sub-tabs) · Messages (notifications and their settings) ·
    Organisation (setup, settings, people, words, webhooks) · Compliance (consent, data, audit, oversight);
  - light workspace (tutor): Today · Clients · Calendar (calendar, hours) · Teaching · Messages · My practice (everything
    the owner of a practice runs, compliance included);
  - school space: Today · Classes (classes, what I share, the contract) · Work · Grades · Lessons (private lessons) ·
    Messages;
  - Family: Children (the overview) · Lessons · Grades · Messages.
  The sections a later phase adds (Timetable, Reports, Billing, Children's consents…) join these lists when their screens
  exist; until then they are not shown.
- **The addresses stay**: every screen of a space keeps its address under `#/inst/…` (ADR 054), so links in e-mails,
  notifications and the server's `link`s keep working; the space is the institution chosen last on this device (its id
  under `noema-inst:tenant:<person>`, as before) and the kind of space comes from the person's roles in it. My learning is
  every other address. Switching to a space opens its Today (`#/inst`); switching to My learning opens `#/`.
- **The switcher** sits on the space's name (choice B): a button at the start of the frame's top bar with the space's name
  and, on a computer, the person's role there; on a phone it takes the place of the page's title (the crumbs). It opens a
  menu of the spaces (My learning first, then each institution with its kind of space), "Ask at start" and "Your data in
  <institution>". With My learning only, there is no switcher and the frame is as before. The learner's tab
  "Institutions" is gone, and so are the area's own bar, its switcher and its bar at the foot: a space's sections are the
  frame's own tabs, and the sections with several screens show them as one row of sub-tabs at the top of the page.
- **The frame stays one** (src/ui/screens/shell/frame.ts, build/ui.js): the host takes a space provider
  (NoemaShell.registerSpaces), which says for an address which space it is in, its sections as frame tabs and the list for
  the switcher; the institutions door (src/composition/inst-door.ts) is that provider. It keeps the person's institutions
  and each one's sections on this device (`noema-inst:spaces:<person>`), so the frame draws a space at once; the lazy
  piece build/inst.js reads the memberships again (`iam.list_my_memberships`) when the app starts signed in and whenever
  the area opens, and hands the door the sections each institution's space has (the registry lives in the piece).
- **The first page** (choice C): when the app opens at `#/` signed in to an account that has a space besides My learning,
  it shows **Where to?** (`#/spaces`): one card per space and "Remember my choice". A remembered choice opens that space at
  every start until "Ask at start" in the switcher's menu clears it (`noema-spaces:start:<person>`: absent = ask, `learn`,
  or an institution's id). An address that names a page opens that page. The question is asked once per browser tab
  (sessionStorage `noema-spaces:asked`), so a reload never asks again.
- **The way in**: a person in no institution has no switcher; while the site has the area on, the Me menu offers "Join an
  institution", which opens `#/inst` and its field for an invitation's code (and an invitation's link opens it too).
  Once they joined, the space is theirs and the item leaves the menu.
- **Phones**: a space with more than five sections shows four tabs and "More", which lists the rest (an owner's
  workspace has eight); the rail of a computer shows them all. While a section listed under More is open, the More tab
  shows that section's icon and name, marked as the current one, and still opens the list (its accessible name says
  both: "Teaching, more sections"), so a phone's bar always says where the person is (changed 2026-12-24 with the
  Teaching section's fit, phase-3 review: a teacher of a school has six sections, and Teaching was only "More").
- **Sub-tabs**: a screen's nav entry may name its words as a sub-tab (`nav.tab`) when they differ from its name: the
  Teaching page is the Teaching section's **Overview** (ADR 054 §Teaching), as the area's home is Today's.
  On a phone a section may give its sub-tabs an icon and a short name (`SectionDef.tabs`, a word of the full name, which
  stays the link's accessible name): they then stand in one row of equal columns, the icon over the name, never a row
  that scrolls sideways (phase-3 review S3R3-13; the Teaching section: Overview, Plans, Catalogue, Training). A short
  name never breaks a word at 320 px in en, el, ru, de, fr (Training's is «Практика» in ru, «Pratique» in fr); one that
  is not a word of the full name is said after it, so what is seen is in the link's name (WCAG 2.5.3). A section
  without them keeps its wrapping row.
- **The foot bar on a phone**: the open section's name may take its neighbours' empty space, up to two tabs' width (then
  …); at the bar's ends it keeps to the screen's edge instead of running past it (phase-3 review R4-13: «Преподавание»
  at 320 px). `inst_shell` checks every section's name, open, in five languages at 320 px.
- **Today's parts from the features** (phase 6, UI-6): Today is the area's overview and stays its own; a feature that
  has something for Today marks one of its screens `today` (`InstScreenDef.today`). The area draws that screen's element
  on Today, under the overview's tiles, for whoever may open the screen (its roles and kinds), with Today's context and
  `data-place="today"`; its area's lazy piece is loaded for it, and while it loads or if it fails the part simply waits.
  A part draws nothing when it has nothing to say, so Today stays calm. The first is teacher training's lessons taught
  today, to reflect on (`training.reflect`, ADR 099: "Reflect on a lesson — from Today, in a sheet"). Nothing of Today
  moves for it.
- **Words per kind** (choice A): a space's section names and the frame's words come from terms (`inst.term.<term>` with
  a variant per kind, `inst.term.<term>.<kind>`: a school's "Classes", a centre's "Groups", a university's "Courses", a
  tutor's "Clients"). The institution can change them: **Edit Ontology terms** (`#/inst/admin/terms`, owner and admin,
  from the settings page) saves its own word per term and interface language in the organisation's settings
  (`org.update_settings` `terms`: `{ term, locale, word }`, at most one per term and language; migration 040_org_terms.sql).
  An institution's word wins over its kind's in every space of that institution. The frame and the space's pages use the
  terms; the screens built before this ADR keep their own words until they are next changed (phase 4's screens use terms
  from the start).
  Each term's row has an ⓘ (owner's ask 2026-12-27): what the term is, then two worked examples a private tutor knows — maths
  support for a school pupil, and a language for an adult as a hobby (`inst.admin.terms.about.<term>`, `.maths`, `.hobby`;
  the many share the one's words). A unit is a part of the institution's structure (ADR 075), so its general word is
  "Μονάδα" in Greek and "Подразделение" in Russian, never a word for a chapter of a subject; `{programmeWord}` is the
  programme's word.
- **The mascot** (choice B) is the same everywhere, with its name, the button to ask it and its moments. Its work
  functions in a workspace (drafts, reminders, what may be missed) are the plan's agent work (L2-AGT), not this change.
  On a phone it never covers what the person types: on a space's pages it shows its face alone, smaller (its name stays
  its accessible name), the page ends clear of it, and it steps aside while a field has the focus, in every space
  (phase-3 review S3R3-15). Where its corner would stand over a field, a button or a link of a space's page (as the
  page scrolls or is drawn again), it tucks to the screen's edge: a 20-px strip of its face over the page's margin,
  still its button, whole again with the focus (`frame.ts` `#tuck`; review round 4 on S3R3-15).
- **The top bar on a narrow phone** (320–420 px): its buttons are a little smaller and closer, so the space's name is
  whole at 320 px and cut with an ellipsis only when it is long; a button whose picture the art does not have (the
  bookmarks button today) is not drawn, rather than left as an empty gap (phase-3 review S3R3-03).

## Consequences

- A teacher, a secretary or a head opens their work first and never sees two bars; a learner's own study stays in My
  learning, and their school's classes and work in the school's space.
- Nothing is lost: every old address opens the same screen; the screens of phases 2 and 3 are the same elements, only the
  frame around them changes; phase 4's screens join the sections above.
- The registry of screens (ADR 054) is unchanged; a screen joins a section through its area (or its id), declared once in
  `SECTIONS`.
- Translations: the space, switcher and terms words are in `inst` (`inst.space.*`, `inst.term.*`) and `shell` (the
  switcher's frame words) in en, el, ru, de and fr.
- Tests: `tests/inst_shell.js` checks the spaces, the switcher at 320 px and on a computer, Where to? and its memory,
  sections per kind and role, and the terms; `src/composition/inst-spaces.test.ts` the kinds and sections.
