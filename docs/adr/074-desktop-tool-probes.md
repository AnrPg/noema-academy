# ADR 074 · Blender and Wireshark: desktop tools checked by probes

* **Status:** proposed (2026-12-25): phase 5 of the plan "teach software tools inside the app" (PR 5); accepted with the owner's
  picks among the phase 5 mockups (answers read from a capture, saving first, keeping work after close) and the open
  questions O1–O8 of the plan. Until then the defaults hold: files only, no answer field; the result says which saved file it
  read; nothing is kept after a desktop closes.
* **See:** ADR 057 (tool tasks, the Tool port, assertions), ADR 072 (the server runner, its phases 4b and 4c: workspaces and
  streamed desktops), docs/TOOL_TASKS.md §21 (`blender@1`) and §22 (`wireshark@1`), cloud/runner/README.md "Blender and
  Wireshark (phase 5)", cloud/runner/images/blender/PROBE.md, cloud/runner/images/wireshark/PROBE.md.
* **See also:** ADR 078 (phase 6: `blender@1` on the learner's own computer, environment `companion`, `local.probe.targets`, Blender 4.2 or later; `fusion@1`).

## Context

`desktop@1` (ADR 072, phase 4c) streams a program from the server runner and checks only the files under the learner's home:
their paths, kinds and sizes. A Blender lesson asks about a scene (a modifier, a material, a render), a Wireshark lesson about
a capture, a profile or a dissection; neither is visible in a file list. The owner's rules hold: the learner uses the real
program, checks are plain code with no AI at learner time, streamed desktops open only for published courses
(`NOEMA_RUNNER_DESKTOPS=published`), every port method is in every adapter with contract tests, and the screens wait for the
owner's pick among clickable mockups. The starting files of such a task are binary (a .blend scene, a .pcapng capture), and
until now a task carried text files only (`workspace.files`, at most 256 KB).

## Decision

### Two images, each a desktop image with one program

- **`noema-run-blender`** (`cloud/runner/images/blender/`): the desktop image plus Blender 5.2 LTS (supported to July 2028),
  the official linux-x64 tarball pinned by sha256, GPL-2.0-or-later with its copyright and licences kept and its source
  named in `/opt/blender/SOURCE.txt` and an OCI label. It renders in software: Mesa's llvmpipe on the desktop's own display
  (OpenGL 4.5 core under gVisor, the phase 5 spike), Blender with `--gpu-backend opengl --offline-mode`. Cycles' GPU kernels
  are stripped. Preferences of the image: autosave to `~/.noema/blender-autosave`, scripts in .blend files never run, no
  splash. Limits (`WORKSPACE_IMAGES.blender`): 3 CPUs, 4096 MB, 512 processes, a home of 2048 MB, /dev/shm 512 MB.
- **`noema-run-wireshark`** (`cloud/runner/images/wireshark/`): the desktop image plus Debian trixie's Wireshark 4.4 (Qt 6)
  and tshark, GPL. Preferences of the image: no name resolution, no update checks. The extcap "Lesson traffic"
  (`noema-replay`) replays the captures of `~/captures/live/` as if they were live, with their original gaps. Limits
  (`WORKSPACE_IMAGES.wireshark`): 2 CPUs, 2048 MB, 256 processes, a home of 512 MB.
- Both are built `FROM` the desktop image (CI builds the desktop first) and are in `DESKTOP_IMAGE_IDS`. A tool names its
  images (`ToolDescriptor.images`): `blender@1` takes `blender` only, `wireshark@1` takes `wireshark` only, and `desktop@1`
  takes the desktop images without a probe of their own.

### No live capture, and why

A Wireshark desktop captures nothing from a network. gVisor (runsc) gives no raw sockets (no CAP_NET_RAW), the sandbox drops
every capability, sets no-new-privileges and runs under Pod Security "restricted", and the desktop has no network to capture
anyway. None of this is loosened for Wireshark: `dumpcap` is installed without setuid and without a file capability, and
capturing on `lo`, `eth0` or `any` fails with "permission". The lesson's traffic comes from the task's own captures: the file
it opens, and "Lesson traffic", which replays a capture into Wireshark's capture view so that start, stop and the live
display can be taught. A capture filter on it is refused with a message that says to use a display filter.

### Probes: what a check reads

- A probe is a fixed program of the image (`/opt/noema/probe/blender`, `/opt/noema/probe/wireshark`), run by
  `Workspaces.exec` as uid 65532 inside the learner's own sandbox, beside the common file probe of every desktop (which also
  gives the sha256 of files up to 10 MB, `files.sha256`). It gets a fresh nonce and the task's probe targets as argv, and
  prints one line, `NOEMA-PROBE <nonce> <json>`.
- A pure, bounded parser of `src/contracts` reads that line (`parseBlenderProbe`, `parseWiresharkProbe`): lists sorted and
  capped, strings cut, numbers rounded to 4 decimals, keys the shape does not name dropped. The existing `evaluate` grades
  the snapshot with the task's assertions: no new operation and no new kind of check.
- Blender's probe opens each target .blend without its scripts (`--factory-startup --disable-autoexec`, `load_ui=False`),
  never saves, and lists the renders under `~/renders/`; only the saved file is read, never the live session. Wireshark's
  reads the profiles (columns, filter buttons, saved filters, colouring rules, an allow-list of preferences), the captures
  (format, frames, times, comments and a digest over the sorted sha256 of the frames) and the task's dissections (tshark
  `-T fields`, `-n`, no Lua, no extcap, a fresh empty HOME). The display filter applied in the live window cannot be read
  (Wireshark's Lua `get_filter`, issue #17188): a task checks what the learner produced with it, such as an export.
- Time and size: Blender's probe 30 s and 1 MB, Wireshark's 20 s and 512 KB. A check of a workspace tool gets its own
  deadline (the longest probe of its images plus 10 s: 40 s for Blender), and `learn.check_tool_task` publishes 45 s. An
  output cut at its cap, or without its line, is refused (`workspace.probe`), never graded.
- **The port change.** `WorkspaceRunner.probe(id, owner, opts?: {targets?})` takes the targets (`ProbeTargets`: at most 8
  safe home-relative paths with the extensions the image's probe reads, and a Wireshark task's dissections). Every adapter
  has it (runner HTTP: a signed body on `POST /v1/workspaces/<id>/probe`, at most 4 KB; memory; the manager), with its
  contract test. `learn.check_tool_task` passes the PUBLISHED task's `workspace.probe`, never the device's.

### Starting files: blobs by sha256, and `Workspaces.upload`

- A task's binary starting files are `workspace.blobs {"<path>": {sha256, bytes}}`, which `tools/noema_lib.py` writes from
  `activities/<id>/files/<path>`; the pack does not embed them. At most 8 blobs, 32 MB each, 64 MB per task, with the
  extensions of the image.
- Publishing puts each blob at `noema-public/<owner>/<subject>/tool-files/<sha256>`, content-addressed. The connector's
  `noema_finish_upload` asks for each one beside the pack in the account's folder (`packs/<subject>/activities/<id>/files/<path>`,
  checked by size and sha256), where publishing reads it.
- `code.open_workspace` of a published desktop task reads each blob from `<NOEMA_PACKS_URL>/<publisher>/<subject>/tool-files/<sha256>`
  (an address it builds itself, read up to `bytes`, checked by sha256, kept in an LRU of 512 MB), then sends each with a signed
  `PUT /v1/workspaces/<id>/files?path=&sha256=` (raw bytes, at most 32 MB).
- **The new port method** `Workspaces.upload(id, path, bytes, {sha256, timeoutMs})` execs `/usr/local/bin/noema-put <path>
  <sha256> <bytes>` with the file on stdin (Docker: a hijacked exec; Kubernetes: the exec's channel 0, closed with v5's channel
  255; memory: stored). `noema-put` writes a temp file beside the target, checks its size and hash, and moves it into place;
  it refuses an existing file unless `--replace`. Its contract: the bytes arrive whole, a wrong sha256 is `input.invalid` and
  leaves nothing, a closed workspace is `workspace.closed`, 32 MB go through with flow control.
- After the last upload the runner touches `~/.noema/uploaded`; the desktop starts its program only then, with the task's
  `workspace.open` as its argument, and the open answers after the uploads. `code.open_workspace` publishes 250 s.

### The validator

The tool-task checker (`src/features/content/domain/activities/tool-task.ts`) refuses a task whose image is not one of its
tool's, a `workspace.open` that is not a starting file with an extension the image's program opens, probe targets that are
neither a starting file nor under an output folder (`exports/`, `renders/`) or lack the probe's extensions, dissections over
their limits or for another tool, a check path whose first key the tool does not observe, and a step's `command`. It warns
of blobs (they reach the learner only from the published course) and of a Blender check that asks for a render over
640 × 360 or 32 samples (render settings are read from the checks only: the validator does not open the .blend).

### Accepted risks

- **Forged output.** The probe runs in the learner's own sandbox, which the learner controls; a learner who replaces the
  probe's output can forge a pass, as ADR 072 already accepts for the terminal's probe. The nonce, the output cap and the
  refusal of cut output narrow it; it is not closed.
- **The nonce on argv.** The runner passes the nonce as the probe's first argument, so another process of the same sandbox
  can read it from the process list. Wireshark's probe can read it from stdin (`-`); passing it there for both probes is a
  later narrowing, not a fix of the forgery above.
- **Probe time against the check's deadline.** A large .blend or many dissections can pass the probe's time; the check then
  says it took too long and the learner checks again.
- **llvmpipe is slow.** Big renders and many samples take long on 3 CPUs: the validator warns, and the example task asks for a
  render of 640 × 360.
- **Blob storage grows** with every published version of a starting file; content addressing keeps one copy per sha256.
- **Saved work is gone when a desktop closes** (15 minutes idle, 2 hours at most) until the owner decides on keeping it
  (phase 5b).

### After review 1 of phase 5

- **Probe options.** A probe takes `{targets, parts, hashFirst}` (`src/contracts/workspaces.ts`): a check that reads only
  `files.*` asks for `parts: ['files']` and runs no program probe; `hashFirst` names the files the checks hash, hashed first
  and the rest in path order, so the files a check needs are never the ones cut by the byte budget. The probe's request body
  is at most 16 KB.
- **Blender's probe is bounded**: no target is allowed (`main` is null), a .blend over 128 MB is `too-big` without being
  opened, and Blender runs under `ulimit -v 2097152` and `nice -n 10`.
- **Uploads.** The runner checks an upload's signature, made over an empty body, before it reads the body; an upload of the
  same file again is a no-op; a workspace whose uploads were cut is reported with `uploadsPending`, and reusing it uploads
  them again. The starting files are read from blob storage only after the workspace opened, and reading plus uploading
  stays within 90 s.
- **Publishing.** Publishing refuses a course whose starting files cannot be read (`files.tool_missing`), and a republish
  keeps the starting files the new pack still names.
- **Wireshark.** Dissections and the digest tool run tshark in two passes (`-n -2`); the probe reads captures within a time
  and byte budget and keeps a cache of the captures it already read; the replay interface has a floor between loops and a
  rate cap; a task without `probe.targets` is warned by the validator.
- **The saved line** (the owner's Q2 A): the check's answer carries `saved` (the main target's path, `savedAt` and
  `problem`), shown as "Checked <file> as saved at <time>", shaded when old, and "We found no saved <file>" when it is missing.
- **First paint.** The desktop waits for the window manager before it starts the program, and `noema-expose` sends one
  Expose when the program's window appears, so the first frame is never black.
- **CI.** Blender and Wireshark build `FROM` the desktop image by its digest, in a job after the desktop's.

### After review 2 of phase 5

- **First paint, corrected** (Q9; this supersedes the "First paint" line above): `noema-expose` does more and less than
  "one Expose": it maps a Blender window still unmapped 3 s after it appeared, asks for Expose events four times (0.5, 1,
  2 and 4 s after the window shows), and gives up after 300 s. It makes the first frame lit within seconds, not "never
  black": the end-to-end test allows 20 s. It is given its Blender's pid and exits when that Blender exits, also before any
  window (Q3: one helper per restart, each waiting its 300 s, filled a desktop whose Blender crashed at start).
- **The probe's memory, a decision** (Q4, Q9): the probe's Blender gets 2 GB of address space and opens no file over
  128 MB on disk. Measured under gVisor it needs about 1.2 GB for itself (1.2 GB passes, 1 GB does not), so about 0.8 GB is
  left for scene data, and the 2 GB leave the learner's live Blender its share of the desktop's 4 GB. A file that still
  stops the probe's Blender (a small compressed .blend that expands past the 2 GB) does not lose the others: the probe
  opens each file alone, then once more without the ones that stopped it, which become entries with `too-big` (out of
  memory) or `unreadable`. The check then says that file is too large instead of "tell the course's author".
- **Which file the saved line names** (Q1): the first probe target that is not a starting file (`workspace.blobs` or
  `workspace.files`), else the first target; `learn.check_tool_task` takes it from the published task (the session's
  `savedTarget`, never the device's). A Wireshark task names the learner's export, so "We found no saved
  exports/logins.pcapng" shows before the export, and the starting capture's open time is never shown as the learner's save.
- **What the saved line says** (P13, Q7, Q8): `saved` also lists the other targets that could not be read (`others`, at
  most 7), each with a line of its own; a capture past the probe's time or byte budget is `not-read` ("check again"), no
  longer "too large". An old save is told by a warning icon and a sentence, not by the shading alone. A save of another day
  is said with its date and its time apart (`savedAtOn`), so no translation puts a time-of-day preposition before a date.
- **Timeouts told apart** (P13): a probe that runs out of its time in the sandbox is `dependency.timeout` with reason
  `probe` ("Reading your saved work took too long"); any other timeout of a check says the server took too long.
- **hashFirst** (Q2): the tool merges the checked files and the targets, the checked files first, and cuts the list to
  `WORKSPACE_LIM.hashFirst` (16), so a task with many checked files never has its whole check refused.
- **The upload signature across a deploy** (Q5): for one release the API sends an upload once more, signed over its bytes,
  when the runner refuses the empty-body signature (`runner.signature`, why `bad signature`); the API is deployed before
  the runner (cloud/runner/README.md "Deploy order for the upload signature"). We chose this over a runner that accepts
  both: the runner keeps verifying every upload before it reads a byte (review P6), and the fallback costs one extra send
  only while an old runner is still up.
- **A starting file that cannot be read** (Q6): the API remembers, for 5 minutes, a published file found missing or of
  another hash, and refuses the next open of its task before any desktop opens or any desktop open is spent.
- **Lesson traffic's total** (P14): one capture stops after 100,000 packets or 64 MB of packets, beside the rate cap, so a
  loop left running cannot fill the desktop's memory.

### Measurements

- Blender 5.2.6: the image 2.44 GB on disk, 650 MB compressed; Blender starts in 2–4 s; its probe takes 1.6–3.2 s; Blender
  idle holds 1.6 GB RSS.
- Wireshark 4.4.19: the image 1.27 GB; its probe takes 0.25 s without dissections and up to 1.2 s with two.

## Consequences

- Two more images in CI and on the nodes; the quota is recomputed for 3-CPU desktops.
- Any ingress or proxy in front of the API gives `/v1/ops` at least 250 s for `code.open_workspace` and 45 s for
  `learn.check_tool_task`.
- New learner strings: the program's name while it opens, starting files that cannot be read, a probe that took too long and
  a saved file that cannot be read.
- The screens of the open questions wait for the owner's picks among the mockups.
- After review 2, six more learner strings in all 15 languages: a save of another day, an old save in words, a file too
  large, a file that cannot be read and a capture not read in this check (each naming its file), and a server that took too
  long; `fileBroken` is gone (the named strings replace it).

## Alternatives considered

- **Live capture in the desktop** (CAP_NET_RAW, a setuid dumpcap): refused; it loosens the sandbox for every learner, and
  there is no network to capture.
- **Reading the live session** (a Blender add-on, Wireshark's Lua): refused; it runs our code inside the learner's program and
  reads state the learner has not saved. Saved files are what the learner hands in.
- **Starting files inside the pack** (base64 in pack.json): refused; packs would grow by megabytes for every learner who
  never opens the task.
- **A GPU node for Blender:** postponed; llvmpipe is enough for small lessons, and GPU nodes cost more than the lessons need.
