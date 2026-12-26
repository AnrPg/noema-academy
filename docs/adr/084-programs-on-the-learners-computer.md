# ADR 084 · `fusion@1` and programs on the learner's computer (environment `companion`)

* **Status:** accepted (2026-12-26), with the owner's picks among the phase 6 mockups (M1 A, M2 C, M3 A, M4 B, M5 A, M6 B,
  M7 B; "The screens" below) and the open questions of the plan: Blender 4.2 or later on the computer (O6); no starting
  designs and no highlight for Fusion (O12: phase 6b). First written as proposed (2026-12-26): phase 6a of the plan "teach
  software tools inside the app"; see "Review 1 of phase 6" below for what changed since.
* **See:** ADR 057 (tool tasks, assertions, the published checks), ADR 074 (Blender's probe and `BLENDER_PATHS`, starting
  files by sha256), ADR 083 (the Noema Companion), docs/TOOL_TASKS.md §24 (`fusion@1`) and §25 (Blender on your computer).

## Context

ADR 057 checks a tool in an emulator or the learner's account, ADR 072 and 074 in a workspace on our server. Fusion runs on
Windows and macOS only, under the learner's own Autodesk licence; a learner with Blender may prefer their own copy and
their own computer. ADR 083 gives the page a way to ask the learner's computer for a program's state.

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
- **The bridge** (the protocol is `companion/BRIDGE.md`, which wins over both sides): an HMAC-SHA256 challenge both ways and
  no other handshake, so the secret never crosses the socket and the add-in refuses a `bridge.json` whose `auth` is not
  `"hmac"`. A snapshot's `until` is always a budget in ms, never a deadline (the Companion and Fusion share no clock): the
  Companion sends what the page asked clamped to 1–8 s (`companionProbeMs`), waits 1.5 s more (`COMPANION_LIM.bridgeSlackMs`),
  and the page waits that plus 1 s. A cross test runs the add-in itself (NoemaBridge.py in a fake `adsk`) against the
  Companion's listener (`bridge_cross_the_add_in_itself`, CI job e2e-linux).
- **One fixture of the finished bracket:** `companion/fusion-addin/fakes/bracket-snapshot.json`, what the add-in's own code
  answers for the fake design of the example task (`fakes/bracket.py`, written by `fakes/make_fixture.py`), is the source;
  `tests/fixtures/fusion/first-bracket.json`, on which the web app's tests grade the task, is a byte-for-byte copy, checked
  by `make_fixture.py --check`, the add-in's tests and `src/contracts/companion.test.ts`.

### Blender on the learner's computer

- The Companion runs the same probe file as the server's image (`cloud/runner/images/blender/probe/blender_probe.py`, copied
  at build and compared in CI) with a fixed argv, no shell, `--disable-autoexec`, 30 s and a 1 MB cap, on the files the
  published task names in `local.probe.targets`, inside the task's folder `<grant>/<subject>/<activity>`.
  On Windows the probe treats `\` as a separator, a drive as absolute and case as insignificant when it keeps a target
  inside the folder, and lists renders with `/`; on POSIX (the server) it reads exactly as before
  (`tests/blender_probe_paths.py`).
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
  Companion's probe, and `learn.check_tool_task` with the probe line (ADR 083); offline, or for the learner's own pack (O9),
  it grades on the device with the same parser.
- The server grades a companion task only from the published pack, never with the device's assertions; it reads the
  published `local` for the targets and the result line's file.

### The screens (the owner's picks of the phase 6 mockups, 2026-12-26)

The owner approved the recommended option of each mockup (`/mockups/phase6`); the name in the app's words is **Noema
Helper** (O1), in the UI strings only: code, contracts and error codes keep `companion`.

- **M1 A, setting up in the task:** a card with three steps, download for the system found (`detectOs`), open it and
  **Connect** (the learner's click is when the browser may ask to allow the site), then the 6-digit code and **Pair**
  (`src/runtimes/tool-task/helper.ts`, `setupCard`). The same card is Settings › Devices' **Add this computer**.
- **M2 C, the task:** the usual task screen (rail, folded step, Check as the last stop) with, where the picture would be,
  a strip "Fusion on this computer · connected" and a panel; **Pop out** (Document Picture-in-Picture, where the browser
  has it) puts the step and Check in a small window on top of the program: in ⋮, and in the strip under 700 px
  (`src/runtimes/tool-task/local.ts`).
- **M3 A, Settings › Devices:** a new Settings item after Accounts (`#/me/devices`) for this computer only (nothing syncs):
  its system, the Helper's version, the programs found and the add-in's state, the site, **Unpair…**; and where each course
  does its Blender tasks (`src/runtimes/tool-task/devices.ts`). A browser keeps a note that it was paired
  (`noema.helper.paired`, no secret) so a Helper that stopped reads as "start it" and not as "set it up".
- **M4 B, one blocker card:** one thing to do (start the Helper, allow the site in the browser, update it, install the
  program, install or update the add-in, open Fusion, choose the folder), **Try again**, and a way out: a published Blender
  task moves to our server, a Fusion task can be skipped (it does not count; nothing is stored).
- **M5 A, the place per course:** at a course's first Blender task the learner chooses **On this computer** (off until the
  Helper is paired) or **On our server**, as the AWS place; changed from ⋮ or in Settings › Devices. `ToolPlace` gains
  `server` for this choice (the workspace on our server); a stored `computer` or `server` picks the environment.
- **M7 B, the result line:** "Checked the design open in Fusion, <name>, at 14:02", and the chip "has unsaved changes"
  when `SavedFile.modified`.
- **The Helper's refusals** (`companion.*`) are learner-facing error codes (`USER_ERROR_CODES`, docs/i18n.md §6.2); their
  `.message` stays the Helper's own English, as the server's words of the other user-facing codes.
- **M6 B, the Helper's own shell** (recorded in review 2 of phase 6, D3 and D8): a tray (menu bar) app with **no main
  window at start**: its menu holds Sites and devices, Folders, Start at login and Quit, and its windows open only for a
  request (a pairing, an add-in, a folder) or from the menu. A start by hand (not the login item, which passes
  `--autostart`) opens a small window "the Noema Helper is running", which says where its icon is and opens Sites and
  devices; where the desktop has no tray area (stock GNOME without an AppIndicator extension), that window and Sites and
  devices are the way in, and starting the Helper again opens Sites and devices. The pairing dialog neither takes the focus
  nor stays on top (the code is typed into the browser, D9); the consents (add-in, folder) stay on top and focused.

## Consequences

- A course can teach Fusion, and Blender without our server's time, with the same plain checks.
- Two grades of the same task may come from different Blender versions; a task that needs 5.x says so with `minVersion`.
- The screens (the task on the computer, Settings › Devices, the course's place) wait for the owner's mockup picks; until
  then a task on the computer is reached only where the course picks `computer`.
- The screens are built ("The screens" above): a task on the computer is reached where the course picks `computer`,
  for Fusion always, and for Blender after the course's question.

## Review 1 of phase 6 (2026-12-26): what holds now

This section supersedes the sentences above where they differ.

- **The screens are built** with the owner's picks ("The screens" above); the consequence "The screens … wait for the owner's
  mockup picks" no longer holds.
- **Blender's starting files on the computer.** When a published Blender task is ready on the computer (the Helper paired,
  Blender found, a folder chosen), the page asks the Helper to put each `local.blobs` file into the task folder
  `<grant>/<subject>/<activity>` (`LocalTools.startFiles` in `src/composition/tool-tasks-device.ts`, `/v1/files` with the
  published pack's publisher and subject, the folder made inside the grant), never replacing a file that is there (the
  learner's work stays), and shows **Open in Blender** for `local.open` (`/v1/open`). A Helper built without downloads
  (`unsupported`) is told in its own words (get the newest Helper, or put the files there by hand), not as "outdated"; a
  file whose sha256 differs is not kept; a course that is not published shows which files to put in which folder. The
  sample task `blender-first-mug` says to save its render next to `starter-mug.blend` (the home folder on our server, the
  task folder on the computer).
- **The place a task offers is the published task's.** A published task is graded only in an environment its pack lists
  (ADR 083, "Review 1 of phase 6"): a Blender task that lists only `workspace` is never graded from the computer.
- **Blockers added to M4 B:** a Helper that does not serve this site (`refused`: download it from this page), and a program
  the system cannot run (Fusion on Linux: said first, with the way out, before any download).
- **The folder's purpose** the page sends is `blender-tasks`, a key the Helper's window translates.
- **Deferred, and said so:** Fusion's starting designs and `highlight` (O12, phase 6b); queueing an offline line of a
  published task for the server; a signature of the snapshot (O7); the updater and signed installers (O2, before a public
  launch); a switch for an institution to refuse `learner-device` grades per class.

## Review 2 of phase 6 (2026-12-26): what holds now

This section supersedes the sentences above where they differ.

- **The Helper's shell, M6 B**, is recorded in "The screens" above (no window at start; a small window on a start by hand).
  A login item made before this change does not pass `--autostart`, so it shows the small window once per login until
  Start at login is turned off and on again; the Helper's new commands `open_sites` and `quit_app` open Sites and devices
  (with Quit there when the desktop has no tray area) and quit (D8).
- **Starting files follow the folder.** The files are placed for one grant and task folder; when the learner removes the
  folder in the Helper and chooses another, the page places them again in the new one before it says they are there
  (review 2, D7). A starting file the Helper does not write (`COMPANION_FILE_EXTS`) is not asked for: the others are
  placed, and the page tells the learner to put that one there themselves, with no Try again (D2); the pack validator
  refuses such a file in `local.blobs` (ADR 083, "Review 2 of phase 6").
- **Open in Blender on a missing file** says which file to put in which folder (`companion.missing`, D6), never "cannot
  check".
- **The Helper's answer is the one to the question asked.** The event watch after an add-in or folder request starts after
  the last event the Helper has for this page when the request is made (its events are read to the end first, oldest
  first, a page at a time), and an answer older than the request is never taken for it (D5).
- **A published grade on an older device copy** reads every part of the tool on the first check that finds out the copy
  differs: the probe runs again at once with a new nonce, so the published checks on parts the copy never names are
  graded in that check (review 1 C19, completed in review 2).
- **A Helper with a new key** is `rekeyed`, never "not running": the task and Settings › Devices say "the Noema Helper on
  this computer has a new key: pair again" and go to the pairing step (D1; ADR 083, "Review 2 of phase 6").

