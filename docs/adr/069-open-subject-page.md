# ADR 069 · The open subject's page in TypeScript, reached through the study bridge

* **Status:** accepted (2026-12-24); P4 of the redesign's finish (the rest of the old engine).
* **See:** ADR 002 (hexagonal architecture), 003 (the app over http(s) only), 004 (Result and error reporting);
  docs/ARCHITECTURE.md §6.8

## Context

`engine/src/05_i18n.js`, `10_core.js`, `15_inbox.js`, `75_help.js`, `80_math.js`, `85_locate.js` and `90_boot.js` were the
open subject's shared runtime: the words, the indexes of the course, the state `S` over the learning log and the save of
the settings, the results inbox, the setup help, KaTeX, the ⚑ locator and the boot. They ran in the one script scope of
the generated `engine/engine.js`, and the other engine files (`32_activities.js`, `40_views.js`, `70_account.js`) and
`engine/app/study.js` read about forty of their names as bare identifiers. Those files are being ported at the same time
by other helpers, so the names must keep working, with the same behaviour, until their last caller is gone.

## Decision

- The code is `src/features/subject` (domain, application with its ports, a few DOM helpers in `ui/`), two browser
  adapters (`tones.ts`, `math-typeset.ts`) and the composition `src/composition/subject-page.ts`, bundled into the lazy
  piece `build/study.js`, which the page already loads before it opens a subject.
- The loader (`src/composition/library-area.ts`) opens the page with `NoemaCore.studyUi.openSubject()`, which builds its
  hooks (closures over the subject engine, ADR 071: `route`, `FULL_COURSE`, `STUDY`, `openAccountMenu`, read when called),
  and then starts the subject with one call, `NoemaCore.studyUi.start()`. (Until P4 review 1, tools/build.py generated
  `engine/engine.js` from the list `ENGINE_SCOPE`: one `const { … } = NoemaCore.studyUi.openSubject()` line that declared the
  names as bare page constants for the browser suites, and the start. engine.js, the list and the build's reads of
  `engine/src` are deleted; the suites read `NoemaCore.studyUi.subject()`.)
- The account's settings are read and written in one place, the page's `accountSettings()` and `putAccountSettings(patch)`
  (what the page holds is saved first, then the patch is written, the page's copy follows): the setup guides, the tutor's
  host and the account pages all call these (P4 review 1 R14).
- TypeScript code never reads those names as globals: a composition module asks `NoemaCore.studyUi.subject()` (the
  `SubjectScope`, null while no subject is open) and hands its feature a port.
- Nothing of the page is on the page by name: no bare constants, no window properties.
- Helpers nobody called any more (the lite markdown, the code highlighter, `stripCh`, `fileSize`, `setAccent` …; their
  typed twins are in `src/features/study/ui`) were deleted, not ported.

## Consequences

- The names keep their meaning and the page keeps its look; the browser suites read `S`, `SUBJ`, `flushSave`,
  `checkInbox` … from `NoemaCore.studyUi.subject()` (a destructuring at the start of each function they run in the page).
- `build/study.js` grows by about 22 KB (its budget 472 → 480 KB); engine.js was 36 KB lighter, and is gone since P4 review
  1 (one script fetch less when a subject opens, and no "once per page" rule for its constants).
- `window.flushSave` (a function declaration before) is gone; engine/cloud.js saves the open page through
  `NoemaCore.studyUi.subject()?.flushSave()`. The empty `catch` of the settings' read is a reported warning now.
