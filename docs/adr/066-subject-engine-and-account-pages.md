# ADR 066 · The open subject's engine names from TypeScript, and the account pages as a lazy piece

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

- **One module names the engine's scope:** `src/composition/engine-scope.ts` (`engineScope()`, `engineSettings()`) declares
  the engine's top-level names and hands them out as a typed interface (`EngineScope`). No other TypeScript module uses a
  bare engine name. It goes when the engine's last files are ported. The study area of the frame (P3's
  `src/composition/study-area.ts`, which replaced `engine/app/study.js`) reads its names through `studyAreaScope()` there
  too: the subject's page (the names of `ENGINE_SCOPE`), the subject engine and the activity core.
- **The subject engine's names are installed by the study piece** (`src/composition/subject-engine.ts`,
  `installSubjectEngine`), when `NoemaCore.studyUi.ready()` loads `build/study.js` — always before engine.js runs. They are
  accessors on the page object backed by TypeScript; each name goes when grep finds no caller (after the P3 port only
  `MEDIA`, `MULTIMEDIA`, `route` and `openAccountMenu` are left, for the suites).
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
- The frame's Me › Language & appearance now writes through the open engine's copy of the settings (`engineSettings()`):
  before, it looked for `window.S`, which never existed, so the engine could write an older choice back.
