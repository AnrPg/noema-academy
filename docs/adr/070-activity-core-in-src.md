# ADR 070 · The activity core in src: a feature with ports, the page's names kept through the bridge, its sheets at their old place

* **Status:** accepted (2026-12-24); phase P4 of the redesign (port of the rest of the old engine).
* **See:** ADR 001 (interactive activities: the core, the protocol, the runtimes as ports and adapters), 002, 003, 004 (errors),
  006; docs/ARCHITECTURE.md §6.4; docs/INTERACTIVE.md §8.

## Context

The activity core — the host that shows a pack's activities in the lesson (theory blocks and `sim` exercises), the protocol's
anti-corruption layer (ACTP), the graders, the live slots, the watchdog, the saved states and attempts — was the classic script
`engine/src/32_activities.js`, with its sheet `32_activities.css` and two sheets of the study pages (`35_visual.css`, the picture
exercises and figures; `38_media.css`, media, animations and bookmarks). The typed runtimes (`src/runtimes`) were already
plugins. The rest of the older engine still calls the core by its page names (`ACT`, `interactiveBlock`, `interactiveAsText`,
`simWidget`, `dropUnrunnable`, `checkRequires`), and other helpers port those callers at the same time.

## Decision

- **A feature, `src/features/activities`**: `domain/` (pure: `protocol.ts` the ACL, `activity.ts` an item's words, saved state,
  box size and what an app can run, `grading.ts` the `reported` and `checks` graders and the hint factor), `application/`
  (`core.ts`: the registries, the typed runtimes and the engine library reached through two catalog ports, the sessions over a
  `SessionView` port, the clock, timers and random numbers through `SessionTime`, the learning log through `ActivityLog`, errors
  through the ErrorReporter — no DOM, no global), `ui/` (Lit in the light DOM on the study pages' base: `noema-activity`, the
  session's view with the same classes as before; `noema-sim-exercise`, the sim exercise's answer area; the block and the text
  for the AI). Unit tests for each layer.
- **Composition**: `src/composition/activities.ts` (in the lazy piece `build/study.js`) wires the core to `NoemaCore.runtimes`,
  `NoemaCore.engines`, the content checks, the learning log and the study domain's grade; the study bridge
  (`src/composition/study-ui.ts`) installs it once the piece is in, before a subject's engine starts. A core lives as long as its
  pack. The page names above stay as getters on the page (the phase bridge) until no caller is left.
- **One interface to the older engine's scope**: `EngineScope` (since ADR 071 in `src/composition/engine-scope.ts`, the one module that reads the engine's scope: the learner's settings and
  their save, a pack picture, the engine's indexes of exercises), filled from the engine's top-level names until the port of the
  engine's core backs it. Nothing else of the engine's scope is read.
- **The protocol for hosts without the app**: `NoemaCore.activityProtocol` of `build/harness.js` (the skill's
  `activity_host/noema-core.js`); the skill zip carries `activity_host/activities.css`; the suites build the same module
  (`tests/actp.js`).
- **The sheets stay one cascade**: the three sheets moved next to their components (`src/features/activities/ui/activities.css`,
  `src/features/study/ui/css/visual.css`, `media.css`) and `tools/build.py` writes each into `engine/engine.css` at the
  place of the file it replaced (`ENGINE_CSS`, the ordered list of the sheets). Adopted stylesheets (as the community screens use) come after every
  document sheet and would let these rules win ties they lost before (e.g. `.bmbtn` of `96_lessonbtns.css`): the look would change.
  When engine.css itself goes, these sheets move with the rules they meet.

## Consequences

- `engine/src/32_activities.js`, `32_activities.css`, `35_visual.css` and `38_media.css` are deleted; `build/study.js` grows by the
  core and its host (budget 488 KB).
- The look is unchanged: same DOM classes and order, the same CSS at the same place (screenshots of every activity kind of the
  activities suite's pack compared before and after).
- `engine/src/90_boot.js`, `40_views.js`, `70_account.js`, `engine/app/study.js` and `src/composition/author.ts` keep calling the page
  names; each goes when its caller is ported.
