# ADR 056 · The code workshop (#/playground): projects on the device, a Python step-through and a SQL view

* **Status:** accepted (2026-12-24); PR 2 of the plan "teach software tools inside the app".
* **See:** ADR 052 (code@1: the sandbox and the runners this page reuses), docs/INTERACTIVE_CODE.md ("The code workshop"),
  docs/UI_MAP.md ("Code workshop"), the owner's picks in the clickable mockups (2026-12-24).

## Context

Coding activities (ADR 052) grade a learner's code inside a lesson. The owner also wants a free place to write, run and
understand code: run it, step through it, see memory and a query's plan. The owner chose from clickable mockups: reached from a
coding activity ("Open in workshop", with a way back) and from a tab for the learners it fits; editor and output side by side;
a language dropdown with a file list; a memory picture for the debugger; Result · Plan · Schema tabs for SQL. Asked what the
workshop keeps, the owner chose projects with snapshots.

## Decision

- **One page, #/playground, its own lazy piece** (build/workshop.js). It reuses code@1's editor door, sandbox runner and Python
  runner, so it lives in `src/composition` (it wires runtimes, the shell and storage); the project rules are pure domain code
  (`src/features/workshop/domain`).
- **Projects with snapshots, on the device.** A project is a named set of files in one language (Python, JavaScript, TypeScript,
  SQL) with its entry and input, kept in the account store (`Noema.kv`: `a:workshop` index, `a:workshop.p.<id>` per project), so
  the device's sync and backups carry it. Each Run that changed something saves a snapshot; a project keeps its last 20. Limits:
  16 files and 200,000 characters a project.
- **From a lesson and back.** The code@1 runtime shows "Open in workshop" when the host offers `RuntimeHost.openWorkshop`; the
  activity's project is made from its files the first time and reused after, and "Back to exercise" returns to the lesson's
  address.
- **Who sees the tab.** Settings › What I learn › Code workshop: Automatic (default), Show or Hide. Automatic shows it to a learner
  who met a coding activity, studies a subject of a coding or data group, or already has projects. The page is always reachable by
  its address and from every coding activity.
- **Python step-through.** The Python harness runs the program under `sys.settrace` in the learner's files only and returns a
  compact trace (shared heap snapshots, paged under the runner's reply limit; at most 1,000 steps, 60 % of `timeMs`, capped frames,
  objects and text; a class's own `__repr__` is never called). The view draws a timeline above the editor, frames and objects with
  arrows, and the stack as a trail, with a text alternative for screen readers.
- **SQL view.** `SandboxRunner.sqlInfo(setup, query)` runs in the same sealed frame on a fresh database and returns SQLite's
  `EXPLAIN QUERY PLAN` of the last statement and the schema (columns, keys, indexes, row counts). The view shows Result · Plan ·
  Schema, the plan as a tree with plain-language hints.

## Consequences

- No server sees workshop code; everything runs in the browser sandbox of ADR 052.
- Projects grow the account store; the caps keep each one small.
- Subjects never opened cannot make the tab appear, because the registry does not list a pack's runtimes (a later registry field
  could).
- Workshop Python projects load no extra packages yet (`packages: []`); the server runner (PR 4) and a package picker come later.
- Bundles: build/workshop.js (lazy), ui.js budget 480 KB, runtimes-node.cjs budget 600 KB.
