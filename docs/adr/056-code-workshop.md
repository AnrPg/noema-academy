# ADR 056 · The code workshop (#/playground): projects on the device, a Python step-through and a SQL view

* **Status:** accepted (2026-12-24); PR 2 of the plan "teach software tools inside the app". Amended 2026-12-24 after the phase-2
  review (docs: reviews/code-activities/phase2-review-1.md, W2–W6, W13–W15, W20–W23, W27, W29), and again after the second review
  (phase2-review-2.md: X1, X2, X5, X6, X8, X10–X13, W3, W19).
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
  SQL) with its entry and input, kept in the account store (`Noema.kv`), so the device's sync and backups carry it. Each Run that
  changed something saves a snapshot; a project keeps its last 20. Limits: 16 files and 200,000 characters a project.
  - **No synced list.** The list of projects is the project keys that exist (`a:workshop.p.<id>`), never an id array in one key:
    the sync merges a record field by field and the newer device's array would drop the other device's projects. Which project
    is open is the device's own (`meta:workshop.current`, not synced, not in backups). The older index `a:workshop` hands its open
    project to the device once and is removed.
  - **History apart from the files.** A project's key holds its files; its snapshots (and the activity's files as last handed
    over) are `a:workshop.s.<id>`, written only when a Run keeps a snapshot. Typing rewrites a few KB, not the 20 snapshots; an older
    project's snapshots move there the next time it is saved, and the project is written without them only once they are there
    (review X11).
  - **Bounded histories.** A history key holds at most 1,000,000 characters (the oldest snapshots go first), and all the
    account's history keys together at most 4,000,000; past that budget a Run keeps fewer snapshots and says so. A Run therefore
    rewrites at most 1 MB, not up to 4 M characters (review W3). A history is written only while its project's key exists.
    Rejected: one key per snapshot (more keys for the sync and the backups to carry, for the same bytes).
  - **One store a page load; refused writes kept.** The piece keeps one store for the page load, like the runners. A project the
    store refused to write (paused account, full device) stays in its memory, per account, as it was given; `get` hands that copy
    back, so opening any project never drops typing for the stored copy, and `retry` writes it once the store takes it. Closing the
    tab while one waits asks first (`beforeunload`). Review X1.
  - **Changes from elsewhere.** The page listens to the sync's pulls (`noema:remote`) and the other tabs (the store's mirror,
    `NoemaCore.storage.onChange`; localStorage's `storage` event). The open project changed elsewhere is loaded when this page holds
    no change of its own; when both changed, this page's version stays and is saved, and the other is kept as a History snapshot
    (`other`), with "Load the other version" and "Keep both". A project whose key is gone is closed with "Keep a copy" and never
    written back (every save checks the key first). Rejected: asking before any save (a modal for every sync) and merging files
    (two versions of one file cannot be merged safely without the learner). Review X2.
- **The language list never converts by itself.** Picking another language for an open project asks: a new project in that
  language, convert this one, or cancel. Examples list every language, grouped.
- **Run starts the entry.** Run runs the project's entry (▸, moved only by ⋮ › Run this file first). The open file runs once through
  an explicit "Run <file>" under the editor; nothing moves the entry as a side effect.
- **The workshop never makes a project by itself.** With none, the page shows New and the examples; a project the learner did not
  make never counts for the tab.
- **One set of runners a page load.** The sandbox, one Python service (one loader frame) and the Python runner are made once and
  closed 5 minutes after the learner leaves the page. The Python runner boots with the union of the packages asked so far (up to
  12) and is made again only for a package it lacks, so going back and forth between a free project and a numpy one starts Python
  once (review X13). A free project may then import a package an earlier project loaded; loading a package into the running
  interpreter would need a new message of the py runner's protocol (`src/runtimes/py-module/runner.ts`), left for later. The
  runners' code is build/runtimes.js's (`RUNTIMES_SHARED`), so build/workshop.js is 64 KB.
- **From a lesson and back.** The code@1 runtime shows "Open in workshop" when the host offers `RuntimeHost.openWorkshop`; the
  activity's project is made from its files the first time and reused after, and "Back to exercise" returns to the lesson's
  address.
- **Who sees the tab.** Settings › What I learn › Code workshop: Automatic (default), Show or Hide. Automatic shows it to a learner
  who met a coding activity, studies a subject of a coding or data group, or already has projects. The subjects noted are one
  record (`a:workshop.met`, merged field by field by the sync) and count while they are not hidden or removed. The page is always reachable by
  its address and from every coding activity.
- **Nothing changes under a Run.** While a Run or a trace runs, the language question closes and Bring back and "Take the
  exercise's code again" are off; a result whose project changed language meanwhile is dropped (review X5). An edit after a trace
  marks it out of date: the step's line is no longer marked and "Debug again" is offered (review X6).
- **Python step-through.** The Python harness runs the program under `sys.settrace` in the learner's files only and returns a
  compact trace (shared heap snapshots, paged under the runner's reply limit; at most 1,000 steps, 60 % of `timeMs`, capped frames,
  variables (60 a frame), objects and text). The view draws a timeline above the editor, frames and objects with arrows, and the
  stack as a trail, with a text alternative for screen readers.
  - **Static inspection.** The picture is read through the built-in types' own slots (`type.__dict__`, the C containers' methods,
    `BaseException.args`): no `__repr__`, `__str__`, `__getattribute__`, property or metaclass of the learner's runs for it. (The
    first version claimed only "a class's own `__repr__` is never called" while `hasattr`, `vars` and an exception's `__str__` could
    still run learner code; review W29.)
  - **Bounded memory.** The trace keeps the objects it saw alive (so an id is not reused) up to 64 MB of objects only it still holds,
    then lets the oldest go; when it ends it drops all it held and runs `gc.collect()`, so the next Run has the memory it had before
    (review W1).
- **SQL view.** `SandboxRunner.sqlInfo(setup, query, { signal })` runs in the same sealed frame on a fresh database and returns
  SQLite's `EXPLAIN QUERY PLAN` of the last statement and the schema (columns, keys, indexes, row counts). The view shows Result ·
  Plan · Schema, the plan as a tree with plain-language hints; a table's or column's name is a button that inserts it at the
  editor's cursor.
  - The Result is drawn as soon as the run answers; Plan and Schema fill in through `SqlView.update` when `sqlInfo` answers, and the
    chosen tab stays across Runs (one view per SQL project).
  - `sqlInfo` repeats the setup in its own Worker, so it is cancellable: `SandboxRunner.stop()` ends it with the run, and so does the
    caller's `AbortSignal` (a new Run, a project switch); it answers `{ fail: 'stopped' }`. The page keeps that answer only after
    the learner's own Stop; after a switch it keeps nothing and asks again when the learner comes back (review X8). It is not asked after a run that timed
    out, failed or met an error in the setup; the view then says why Plan and Schema are empty.
  - The pure plan helpers (`planTree`, `planHint`, `ident`) are `src/runtimes/code/sqlplan.ts`: the runner imports them, never the
    DOM view (review W20).
- **One copy of the runners on the page.** build/workshop.js is built with `shared: 'runtimes'` (tools/esbuild.mjs
  `runtimesShared`): an import of a module listed in `RUNTIMES_SHARED` (src/composition/runtimes.ts — the sandbox, the Python
  harness, the py runner) reads it from build/runtimes.js, which the page loads first (`NoemaCore.runtimes.load('code@1')` before the
  piece, src/composition/shell/workshop-page.ts). The piece shrinks from about 380 KB to about 65 KB (measured 2026-12-24), and a learner who comes from an
  activity parses sucrase and the runners once (review W21). Until `RUNTIMES_SHARED` exists the plugin shares nothing and the piece
  keeps its own copy. Trade-off: build/runtimes.js evaluates those three modules when it loads (a few ms), even for a page that only
  needs another runtime.

## Consequences

- No server sees workshop code; everything runs in the browser sandbox of ADR 052.
- Projects grow the account store; the caps keep each one small.
- Subjects never opened cannot make the tab appear, because the registry does not list a pack's runtimes (a later registry field
  could).
- A project made from an activity carries the activity's `setup` and `packages`; free Python projects load no extra packages yet
  (a package picker and the server runner, PR 4, come later).
- Bundles: build/workshop.js (lazy), ui.js budget 480 KB, runtimes-node.cjs budget 600 KB.
- The page's controls are at least 44 px on a touch screen (`pointer: coarse`); with no project the language list moves beside
  New with its label and Run is hidden; on a desktop the editor takes about half the window (review X12). The tutor's character
  shows only its small face on #/playground, by the page's own CSS rule, as the language frame's reading pages do (review W19).
- "Open in workshop" belongs to its navigation: a failed load or leaving before the page drew drops it (review X10); a failed load
  says so with "Try again".
- The bar fits two rows at 320 px (Back and the projects button; the language, Run, Debug and Stop), Back, Debug and Stop as icons
  with their words as accessible name and tooltip (review W27).
- The frame's tabs: a learner with every place on has nine tabs (Today, Knowledge, Languages, Discover, Vault, People, Workshop,
  Institutions, Progress), about 35 px each on a 320 px phone, under the 44 px touch target. Folding the extra ones into a "More"
  tab on phones is an IA decision left to the owner (review W23); the Workshop tab stays before Progress until then.

### Second review (X3, X4, X7, X9)

- The tracer holds objects that can be weakly referenced only weakly, so `__del__` and weakref callbacks run in Debug when they
  run in Run. Only the builtin containers, which cannot be weakly referenced and have no finalizer, are held strongly for their
  identity. Every read of the tracer is guarded: an exception inside the tracer's own code shows the value as `<Type object>` or
  leaves the step out, and never reaches the learner's program. The trace knows a fourth stop, "cut": Python switched the trace
  function off before the program's end (at the recursion limit, or because the program set its own trace function). Names and
  big ints are cut before they are rendered (no `str()` of an int past 3,000 bits).
- build/runtimes.js and build/workshop.js carry the stamp of the shared modules (tools/esbuild.mjs `runtimesTable`,
  build/manifest.json `runtimesStamp`). The workshop refuses at once with NoemaError `compute.unavailable` when runtimes.js has
  not run, is of another build, or lacks a shared export. The build fails when the workshop bundles a module that runtimes.js
  holds but does not share; the editor door and the SQL plan are shared, so build/editor.js loads once.
