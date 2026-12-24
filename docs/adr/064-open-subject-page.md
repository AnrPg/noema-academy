# ADR 064 · The open subject's page in TypeScript, reached by the older engine through one declared scope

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
- `subject-page.ts` lists the names the older code reads (`ENGINE_SCOPE`). tools/build.py writes, at the head of
  engine.js, one call `NoemaCore.studyUi.openSubject(hooks)` and one `const { …ENGINE_SCOPE } = …` declaration from that
  list, and at its end the boot (`ENGINE_BOOT`). The hooks are closures over what the rest of engine/src still provides
  (`route`, `FULL_COURSE`, `STUDY`, `accountSettings`, `putAccountSettings`, `openAccountMenu`), read when called.
  Since ADR 066 the call takes no hooks (`openSubject()` builds them from the subject engine of `src/features/subject`) and
  the boot is one call, `NoemaCore.studyUi.start()`.
- TypeScript code never reads those names as globals: a composition module asks `NoemaCore.studyUi.subject()` (the
  `SubjectScope`, null while no subject is open) and hands its feature a port.
- A name leaves `ENGINE_SCOPE` when grep finds no caller in engine/ and tests/; when engine/src is empty, the scope line,
  `ENGINE_BOOT` and `openSubject` go with it.
- Helpers nobody called any more (the lite markdown, the code highlighter, `stripCh`, `fileSize`, `setAccent` …; their
  typed twins are in `src/features/study/ui`) were deleted, not ported.

## Consequences

- The names keep their meaning and the page keeps its look; the browser suites read `S`, `SUBJ`, `flushSave`,
  `checkInbox` … in the page as before.
- `build/study.js` grows by about 22 KB (its budget 472 → 480 KB); engine.js is 36 KB lighter.
- `window.flushSave` (a function declaration before) is gone; engine/cloud.js saves the open page through
  `NoemaCore.studyUi.subject()?.flushSave()`. The empty `catch` of the settings' read is a reported warning now.
