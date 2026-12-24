# ADR 071 · The open subject's engine in TypeScript, held by the study bridge, and the account pages as a lazy piece

* **Status:** accepted (2026-12-24); phase P4 of the redesign's finish (the port of the rest of the old engine).
* **See:** ADR 002 (hexagonal), 003 (served over http), 004 (Result and NoemaError); docs/TECH_DEBT.md TD-12, TD-13.

## Context

`engine/src/*.js` are concatenated into `engine/engine.js`, one classic script whose top-level names (`COURSE`, `S`,
`save`, `toast`, `tip`…) are bindings of the page's global script scope, not window properties. `engine/src/40_views.js`
(the subject's indexes, the tutor's host, the boot, #/engines) and `engine/src/70_account.js` (the account pages: profile,
AI, backup and restore, the cloud, help) are ported while the engine's other files are ported by other helpers at the same
time: those files, `engine/app/study.js` and the browser suites still call `STUDY`, `TUTOR_UI`, `MEDIA`, `FULL_COURSE`,
`followCourse`, `saveBlob`, `route`, `openAccountMenu`, `accountSettings`, `putAccountSettings`… by name.

## Decision

- **The study bridge holds the open subject, typed** (`src/composition/study-ui.ts`, `NoemaCore.studyUi`): when
  `ready()` loads `build/study.js` it makes the subject engine (`src/composition/subject-engine.ts` `createSubjectEngine`)
  and the activities (`src/composition/activities.ts` `installActivities`); `openSubject()` opens the page (ADR 069) and
  builds the study area's `StudyAreaScope` from the three objects it holds. It hands them out as `subject()`, `engine()`,
  `act()` (the activity core with `mount`) and `area()`; nothing of them is on the page by name (no `ACT`, `MEDIA`, `route`,
  `openAccountMenu`, `interactiveBlock`… on window, no `__noemaSubjectEngine`; P4 review 1 R2, R6).
- **One module reads the bridge for the TypeScript code:** `src/composition/engine-scope.ts` (`engineScope()`,
  `engineSettings()`, `openSubject()`, `activityCore()`, `studyAreaScope()`), typed by the bridge's own interface
  (`StudyUiBridge`). The study area of the frame (`src/composition/study-area.ts`) reads `studyAreaScope()`, the account pages
  and the subject engine `engineScope()`. The browser suites read `NoemaCore.studyUi.subject()`, `.engine()` and `.act()`.
- **The account pages are a feature** (`src/features/account`): the use cases (`application/account-data.ts`) over the
  ports of `src/ports/account-data.ts` (backups, the folder backup, the cloud, the profiles; the browser adapter
  `src/adapters/browser/account-data.ts` over `window.Noema` and `NoemaCloud`), pure naming rules (`domain/`), and Lit
  elements in light DOM with the old classes and layout (`ui/`, `display: contents` so their sections stay items of
  `.ns-accbody`). Their environment (`ui/env.ts` `AccountEnv`: the engine's settings and toolkit, the tutor's Gemini helpers,
  the page's globals) is filled by `src/composition/account-root.ts`. The code is the lazy piece `build/account.js` (on
  build/ui.js's Lit), run by `NoemaCore.accountUi.view(tab, body, page)` the first time a Me page needs it.
- **Order that never loses data** is the use cases' (tested): a snapshot of now before a cloud snapshot is restored, a
  backup downloaded before a local profile is deleted, a push before signing out; the backup service keeps a restore point
  before it replaces anything.
- The AI page keeps only what the frame showed (Gemini, Claude, the language of the AI conversations): the old view's
  look, studying and subject sections were never reachable from the frame (Me › Language & appearance has them).

## Consequences

- The Me pages still need the subject engine on the page (as before: the frame loads one in the background); once the
  engine's settings and guides are TypeScript, `AccountEnv` is filled without it and that wait goes.
- The account pages write the account's settings through the open page's `putAccountSettings` (`EngineScope`), the one
  copy of that read and write (ADR 069).
- The frame's Me › Language & appearance now writes through the open engine's copy of the settings (`engineSettings()`):
  before, it looked for `window.S`, which never existed, so the engine could write an older choice back.
