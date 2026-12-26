# ADR 078 · `fusion@1` and programs on the learner's computer (environment `companion`)

* **Status:** proposed (2026-12-26): phase 6a of the plan "teach software tools inside the app". Accepted with the owner's
  picks among the phase 6 mockups (the task screen on the computer, the result line of a live design, the course's choice of
  place) and the open questions of the plan. Until then the defaults hold: Blender 4.2 or later on the computer (O6); no
  starting designs and no highlight for Fusion (O12: phase 6b).
* **See:** ADR 057 (tool tasks, assertions, the published checks), ADR 074 (Blender's probe and `BLENDER_PATHS`, starting
  files by sha256), ADR 077 (the Noema Companion), docs/TOOL_TASKS.md §24 (`fusion@1`) and §25 (Blender on your computer).

## Context

ADR 057 checks a tool in an emulator or the learner's account, ADR 072 and 074 in a workspace on our server. Fusion runs on
Windows and macOS only, under the learner's own Autodesk licence; a learner with Blender may prefer their own copy and
their own computer. ADR 077 gives the page a way to ask the learner's computer for a program's state.

## Decision

### A new environment: `companion`

- `ToolEnvironment` and `ToolWhere` gain `companion`; `ToolDescriptor.local` names the programs it needs and the systems they
  run on (`ToolLocal {programs, os}`). `ToolPlace` gains `computer`: a course's choice among emulator, account and the
  learner's computer (the screen that picks it waits for the mockups).
- **`fusion@1`** (`TOOL_CATALOG`): channel A, environment `companion` only, observes `fusion`, no prepare, no API host,
  `local {programs: [fusion], os: [windows, mac]}`, paths `FUSION_PATHS`.
- **`blender@1`** gains `companion` beside `workspace`, `local {programs: [blender], os: [windows, mac, linux]}`: the same
  tool, one parser (`parseBlenderProbe`) and one set of paths, so an author writes one task and the learner chooses where.

### Fusion's snapshot (channel A: our add-in inside the learner's Fusion)

- The add-in `NoemaBridge` (`companion/fusion-addin/`) dials the Companion with a secret written at install and reads the
  open design on Fusion's main thread, never during a command (`fusion.busy`), within 8 s (`fusion.timeout`). Its answer is
  one line `NOEMA-PROBE <nonce> <json>` of at most 1 MB.
- `src/contracts/probe-fusion.ts` (`parseFusionProbe`, `FUSION_SHAPE`, `FUSION_LIM`, `FUSION_PATHS`) parses it with the
  bounded shape parser of the other probes: `fusion.app`, `fusion.document` (name, `designType`, `intent`, units,
  `modified`, version, `savedAt`), `fusion.parameters`, `fusion.components` with their `bodies`, `fusion.sketches` with
  `dimensionValues`, `fusion.timeline` (in order) and `timelineMarker`, `fusion.features` (an allow-list of settings per
  type), `fusion.joints` and `fusion.mass`. Lengths are in mm, areas in mm², volumes in mm³, masses in g, angles in degrees,
  rounded to 4 decimals. A partial answer (`fusion.busy`, `fusion.timeout`, `fusion.too_big`, `fusion.no_design`) is not
  graded.
- **The result line** reads the design open in Fusion: `SavedFile.live: true` (the time is the check's) and `modified: true`
  when it has unsaved changes.

### Blender on the learner's computer

- The Companion runs the same probe file as the server's image (`cloud/runner/images/blender/probe/blender_probe.py`, copied
  at build and compared in CI) with a fixed argv, no shell, `--disable-autoexec`, 30 s and a 1 MB cap, on the files the
  published task names in `local.probe.targets`, inside the task's folder `<grant>/<subject>/<activity>`.
- The Companion needs Blender 4.2 or later (`MIN_LOCAL_BLENDER`). What reads differently before 5.0 (a material's
  `use_nodes`, EEVEE's engine name) makes the validator warn when a task on the computer checks it and its
  `local.minVersion` is below 5.0.

### The pack's `local`

- A task that lists `companion` may carry `local`: `folder` (the task folder's name, default the activity id), `blobs` (built
  by `tools/noema_lib.py` from `activities/<id>/files/` exactly as `workspace.blobs`, and published the same way), `open` (a
  starting file the program opens), `probe.targets` (Blender: required, starting files or files under `exports/` or
  `renders/`) and `minVersion` (Fusion's build month such as `"2026.11"`, Blender's release such as `"4.2"`, at least 4.2).
  `local` without `companion` is refused.
- Fusion takes no `blobs`, `open` or `probe` (it reads the open design; starting designs wait for 6b: opening one counts
  towards the 10 active documents of a Personal Use licence, O3). A `costNote`, the licence the learner needs, is required.
- A tool without `local` that lists `companion` is refused; a Blender task with `companion` alone needs no `workspace`.
- A Fusion check of a measured value (a length, an area, a volume, a mass, an angle) with `equals` warns: units are
  rounded, a `range` is safer.
- The task's sha256 counts `local` only when it is there, so the published tasks before it keep theirs.

### Where it is checked

- The device gateway (`src/composition/tool-tasks-device.ts`) offers `companion` when the Companion is paired and has the
  program (its status read at most every 10 s). For a published task while online it asks `learn.tool_nonce`, the
  Companion's probe, and `learn.check_tool_task` with the probe line (ADR 077); offline, or for the learner's own pack (O9),
  it grades on the device with the same parser.
- The server grades a companion task only from the published pack, never with the device's assertions; it reads the
  published `local` for the targets and the result line's file.

## Consequences

- A course can teach Fusion, and Blender without our server's time, with the same plain checks.
- Two grades of the same task may come from different Blender versions; a task that needs 5.x says so with `minVersion`.
- The screens (the task on the computer, Settings › Devices, the course's place) wait for the owner's mockup picks; until
  then a task on the computer is reached only where the course picks `computer`.
