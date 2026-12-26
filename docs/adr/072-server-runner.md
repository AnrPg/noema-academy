# ADR 072 · The server runner: languages the browser cannot run, one sealed container per run

* **Status:** accepted (2026-12-24): phases 4a, 4b and 4c are built on it and merged (#236, #239, #241), with the decisions
  after the first and the second review of phase 4 below; proposed 2026-12-24 as phase 4a of the plan "teach software tools inside the app"
  (PR 4).
* **See:** ADR 052 (code@1), 056 (the code workshop), 057 (tool tasks: the API calls a provider for the learner), 004 and 012
  (NoemaError and the failure classes); docs/INTERACTIVE_CODE.md "The server runner"; cloud/runner/ (the images and the
  Kubernetes manifests).
* **See also:** ADR 074 (phase 5: the Blender and Wireshark images, their probes, `Workspaces.upload` and the starting files by sha256).
* **See also:** ADR 083 and 084 (phase 6: the same Blender probe run by the Noema Companion on the learner's computer, a probe line graded with a nonce).

## Context

code@1 and the workshop run Python, JavaScript, TypeScript and SQL in the learner's browser. The owner's plan adds the
languages a browser cannot run — Go, Rust, Java, C/C++, C#, Kotlin, Ruby, PHP, R, Bash, and Python with PyTorch, TensorFlow,
JAX or PySpark — on our server: each run in its own small container under gVisor, without internet, with CPU, memory and
time limits, deleted after. The hosting is the owner's Kubernetes cluster (namespace tenant-m4, Cilium, Flux); it must also
run on a laptop and in CI. No LLM is involved at learner time. Later phases open long-lived workspaces (a terminal, then
streamed GUI programs) on the same service.

## Decision

- **A separate service, `noema runner`** (`src/composition/runner-node.ts`, `noema runner` in `docker/entrypoint.sh`, the
  same image as the API). Only it holds the rights to start containers: on Kubernetes a ServiceAccount whose Role may create,
  read and delete pods and configmaps (and pods/log, pods/exec, pods/attach for phase 4b) in its own namespace; with Docker
  the Engine's socket. The API never talks to Kubernetes or Docker.
- **The API calls the runner over the cluster's network, signed.** `POST /v1/run` with the job as JSON and the header
  `Noema-Runner-Signature: t=<unix seconds>,v1=<hex>`, an HMAC-SHA256 with `NOEMA_RUNNER_SECRET` (at least 32 characters,
  the same value on both sides) over `METHOD \n path \n t \n sha256(body)`. The runner compares in constant time, accepts a
  time within 60 s of its clock and each signature once (a replay cache that forgets a signature after its window). A
  refusal is `runner.signature` (401). So nothing else in the namespace can make the runner start pods, even if the
  NetworkPolicy that lets only the API reach it is missing.
- **Two ports.** `CodeRunner` (`src/ports/code-runner.ts`) is what the API needs: `run(job) → RunResult`. A program's own
  failure (a compile error, a non-zero exit, a timeout, running out of memory) is a result, never an error.
  `Sandboxes` (`src/ports/sandboxes.ts`) is the runner's own: `start`, `wait(id, until)`, `logs(id, {maxBytes})`, `remove`,
  `list`; adapters for Docker, Kubernetes and memory pass one contract (`src/ports/contract/sandboxes.contract.ts`).
- **The use case** (`src/features/code-runner/application/`): `checkJob` (the same check on the API and on the runner,
  which trusts no caller) — a server language, at most 64 files of safe relative paths, an entry of the language, files,
  stdin and args together at most 900 KB; `sandboxSpec`; `createCodeRunner`: a slot (`NOEMA_RUNNER_MAX_RUNS`, default 8,
  and a queue of twice that; past both `runner.busy`, retryable), start, wait until compile + run + 5 s, logs, and the
  sandbox is **always removed** (also after a failed start). The sweeper removes every sandbox of the runner's label 60 s past
  its deadline, at start and every minute, so a runner that died mid-run leaves nothing for long.
- **One table of languages** (`src/contracts/code-runner.ts`, `RUN_LANGUAGES`): each language with `where: 'browser'` or
  `'server'`; a server language names its image, entry, file extensions and limits over the defaults. The browser ones are
  exactly code@1's validator list (a unit test). The image reference is `<NOEMA_RUNNER_IMAGE_PREFIX><image>:<tag>` (default
  `ghcr.io/anrpg/noema-run-<image>:1`); `NOEMA_RUNNER_IMAGES` names other images per language (local and test images).
- **Limits** (defaults; per language in the table; a job may ask for less, never more): run 10 s and compile 30 s of wall
  clock, 1 CPU, 256 MB (Java, Kotlin, C#, Rust, R 512 MB; python-ml 2 GB, 2 CPUs, 30 s), 64 processes, 64 KB kept of each
  stream, 900 KB of files, 64 MB of /work and of /tmp.
- **The image contract.** The job's files are at `/in` (read-only to the program: owned by root, 0644), with the control
  files `.stdin`, `.args` (a JSON array of strings) and `.entry` (the main file). The image's entry copies the files to
  `/work`, compiles (into /tmp, which allows exec) and runs within `NOEMA_COMPILE_TIMEOUT_S` and `NOEMA_RUN_TIMEOUT_S`
  (whole seconds, set by the runner), passes the program's stdout and stderr through, and writes last on stderr a newline
  and one line `NOEMA-RESULT {"phase":"compile"|"run","exitCode":N,"compileMs":N,"runMs":N}`. The runner strips it (and that
  newline) and builds the RunResult: `timedOut` when its deadline killed the sandbox or the step used its whole time, `oom`
  from Docker's `State.OOMKilled` or the Kubernetes reason `OOMKilled`; no result line means the program was killed
  (`exitCode` null, `signal` SIGKILL). The images (cloud/runner/images/) are built by .github/workflows/image.yml.
- **Docker** (`src/adapters/sandboxes/docker.ts`, the local and CI backend): the Engine API on its unix socket with
  node:http, no CLI. Create with `Runtime` from `NOEMA_RUNNER_DOCKER_RUNTIME` (runsc: gVisor), `NetworkMode none`, `Memory`
  = `MemorySwap`, `NanoCpus`, `PidsLimit`, `ReadonlyRootfs`, tmpfs `/work` and `/tmp` (exec), `CapDrop ALL`,
  `no-new-privileges`, `User 65532:65532`, no log driver; the files as a tar archive (a small ustar writer) into an anonymous
  volume at `/in` — a read-only root file system refuses an archive anywhere else; attach before start (the output comes
  live, each stream's head kept and stderr's last 4 KB apart, so the result line survives a cut); wait raced with the
  deadline, then kill; `DELETE ?force=1&v=1` takes the volume with it. Not auto-remove: Docker would drop the container, and
  `State.OOMKilled` with it, before wait could read it.
- **Kubernetes** (`src/adapters/sandboxes/kubernetes.ts`): the API over node:https with the in-cluster token and CA, or a
  kubeconfig (k3d: a client certificate). A ConfigMap with the files (keys f0, f1 … mapped to their paths) mounted read-only
  at `/in`, then the Pod: `runtimeClassName` from `NOEMA_RUNNER_RUNTIME_CLASS` (default gvisor; empty for k3d),
  `restartPolicy Never`, `automountServiceAccountToken false`, `enableServiceLinks false`, `runAsNonRoot` 65532, seccomp
  RuntimeDefault, `readOnlyRootFilesystem`, `allowPrivilegeEscalation false`, capabilities drop ALL, requests = limits,
  `activeDeadlineSeconds`, emptyDirs `/work` and `/tmp` with size limits, labels `app.kubernetes.io/part-of=noema-runner` and
  `noema.run/id`, the image pull secret of `NOEMA_RUNNER_IMAGE_PULL_SECRET`. The ConfigMap is then owned by its Pod
  (ownerReferences, a merge patch), so the garbage collector takes it with the Pod. Wait polls the pod; logs read the pod's
  log with `limitBytes` and `tailLines`. A pod's log is one stream (stdout and stderr merged, said so: `merged`) unless the
  cluster splits it (`NOEMA_RUNNER_K8S_SPLIT_STREAMS=1`: the `stream` parameter of Kubernetes 1.32+). Kubernetes has no
  per-pod process limit in the pod spec: the node's `podPidsLimit` bounds it.
- **The API's operation `code.run_server`** (C13, learner, on the server; scope `code:write`): the job as `files` [{path,
  text}], `entry`, `stdin`, `args`, `limits`; person-scoped: 30 runs in 10 minutes (the RateLimiter port) and two at a time;
  checked with `checkJob` before the runner is called; the runner through `src/adapters/runner-http/` (`NOEMA_RUNNER_URL`,
  `NOEMA_RUNNER_SECRET`). No runner configured, or none answering: `runner.unavailable`, a user code ("Programs in {language}
  run on our code server, which cannot be reached right now"). One event, `CodeRanOnServer` (the language, the activity,
  how it ended, its time and size: never the code or its output).
- **New error codes:** `runner.unavailable` (user: docs/i18n.md §6.2; 503, transient); internal `runner.busy` (503,
  transient), `runner.signature` (401), `sandbox.failed` (502: the backend refused or failed a step).
- **Not in 4a:** the browser's code@1 runtime and the workshop do not route server languages yet (the owner picks the screens
  first); exec/attach streams for workspaces come with phase 4b (a terminal over a WebSocket with a one-time ticket), GUI
  workspaces with 4c. The gitops repository is not changed in this phase.

## The screens (added 2026-12-24)

The owner picked them from the mockups (question 1 A, question 2 B); they follow the "Not in 4a" bullet above.

- **Where a language runs is shown where it is chosen.** The workshop's language list is grouped "In your browser" and
  "On our server"; a server language keeps a cloud mark and an ⓘ with its limits, read from `RUN_LANGUAGES`. A code@1
  activity in a server language says so above its editor.
- **One status line in the console's header** for a run on our server: Running, then Done with the exit code and the
  times (queued, compiled, ran), or why it stopped (compile error with its line and "Go to line N", the time or memory
  limit, output cut at 64 KB, too many runs, offline, not signed in, runner not reachable). The operation answers once, so
  the phases are shown after the answer, not live.
- **Routing in the browser:** code@1 and the workshop call `code.run_server` through the device's operations client
  (`src/adapters/device/code-server.ts`) for the languages that have an image (`SERVER_LANGUAGES_READY`); code@1's grader runs
  output and exit-code tests there, one run per distinct input (at most five). The validator asks such an item to be
  online-only (`requiresNetwork: true`).
- Details: docs/INTERACTIVE_CODE.md "The server runner: the screens", docs/UI_MAP.md "Code workshop".

**Streamed programs (owner's picks 4 B and 5 A, added 2026-12-24).** A `desktop@1` task shows the program's picture under
the folded step, with a floating pill over it (the state, the delay in ms and signal bars, Full screen, ⋮). Auto tries
Selkies first and falls back to KasmVNC with a toast, "Switched to a compatible stream"; on a phone the stream is view
only. Settings › Advanced, the last item of Settings, holds the choice Auto · Selkies · KasmVNC and Test my connection.
Details: docs/TOOL_TASKS.md §20, docs/UI_MAP.md.

## Phase 4b: terminal workspaces (added 2026-12-24)

The owner picked the screen from the mockups (question 3 C, "Terminal first, the step folded"). A workspace is a small Linux
machine of one learner on the runner (bash, git and the usual tools), kept while they work and reached by a terminal in the
browser; a tool task (`terminal@1`, docs/TOOL_TASKS.md §19) is checked by reading its state.

- **A port of its own, `Workspaces`** (`src/ports/workspaces.ts`), not exec on `Sandboxes`: a run's sandbox lives seconds and
  is removed after one wait, a workspace lives up to two hours with a shell that comes back after a reconnect. `create`,
  `terminal(id, {cols, rows})` (a stream: `write`, `resize`, `onData`, `onEnd`, `close`), `exec(id, argv, {timeoutMs,
  maxBytes})`, `remove`, `list`. Adapters: Docker (the exec API, hijacked), Kubernetes (pods/exec over a WebSocket,
  `v5.channel.k8s.io`, else `v4`) and memory; one contract (`src/ports/contract/workspaces.contract.ts`).
- **The sandbox** has the run's seals: gVisor, no network, a read-only root, `CapDrop ALL`, `no-new-privileges`, user
  65532, the image's limits (`WORKSPACE_IMAGES` in `src/contracts/workspaces.ts`: `workspace` 1 CPU, 512 MB, 128 processes,
  a home of 256 MB; `bash` 1 CPU, 256 MB, 128, 128 MB). Its main process copies the task's files (at most 64, 256 KB) from
  `/in` into the home and waits; the terminal is `bash --rcfile /in/.noema/bashrc -i`, whose rc file keeps the history. The
  image `cloud/runner/images/workspace/` holds bash, git, coreutils, findutils, grep, sed, gawk, diffutils, less, nano and
  tree, and no curl or wget.
- **The manager** (`src/features/code-runner/application/workspaces.ts`, on the runner): one workspace per learner, the
  same task's back when it is still open, another task replaces it; closed after 15 minutes without typing (said 2 minutes
  before; Stay keeps it) and after 2 hours whatever happens; at most `NOEMA_RUNNER_MAX_WORKSPACES` at once (default 20, then
  `runner.busy`); one shell kept across reconnects with its last output, a second browser replaces the first (close code
  4001), a closed workspace closes its terminal with 4000 and why. The sweeper removes what a dead runner left past its
  deadline. The owner of a workspace is `ownerKey(person)`, an HMAC of the person's id: the runner never sees the id.
- **The runner's routes**, signed as `POST /v1/run` (the signed address carries a random `n=` so that the same call twice
  in a second is not a replay): `POST /v1/workspaces`, `GET` and `DELETE /v1/workspaces/<id>`, `POST
  /v1/workspaces/<id>/probe`, and the terminal's WebSocket `GET /v1/workspaces/<id>/terminal`
  (`src/composition/runner-workspaces.ts`). WebSocket (RFC 6455) is our own small module (`src/adapters/websocket/`), no
  package.
- **Two operations** (C13, scope `code:write`, `src/contracts/operations/catalog/workspace.ts`): `code.open_workspace`
  (the activity, the image, the files, the folder to start in, or the id of the workspace to reconnect to) answers the
  workspace, whether it was reused, and a **one-time ticket** with the terminal's path; `code.close_workspace`. A browser
  cannot put the learner's token on a WebSocket, so the ticket (`v1.<payload>.<hmac>`, good 30 s, once, bound to the person
  and the workspace) is in the address. 10 new workspaces in 10 minutes and 30 tickets a minute per person. Events
  `WorkspaceOpened` and `WorkspaceClosed` (ids only).
- **The API's proxy** (`src/composition/api-terminal.ts`): `GET /v1/workspaces/terminal?ticket=…&cols=…&rows=…` checks the
  Origin against `NOEMA_API_ORIGINS`, takes the ticket, allows two terminals per person, opens the runner's terminal first
  (a closed workspace is 410 before any 101) and then joins the two sockets byte for byte.
- **The check:** a tool `terminalTool` (`src/adapters/terminal/tool.ts`) whose observation is the runner's probe: a fixed
  read-only bash script with a nonce, run by exec inside the workspace (10 s, 512 KB), that lists the files, the history
  (command, exit code, folder) and each git repository (branch, commits, tree, staged, modified, untracked, clean). The
  learner's own workspace only: `learn.check_tool_task` passes `owner`, and the runner refuses another's.
- **New error codes:** `workspace.closed` (user: docs/i18n.md §6; 410, permanent: "This workspace has closed and its files
  are gone. Start a new one."); internal `workspace.ticket` (401).
- **The browser:** `src/runtimes/tool-task/terminal.ts` (the screen, docs/UI_MAP.md "Tool tasks"), xterm.js 6 with its fit
  addon (MIT) in the lazy piece `build/terminal.js` (`src/composition/terminal-piece.ts`), the gateway
  `src/adapters/device/terminal-gateway.ts` over the ops client and a WebSocket to the API.
- **Limits of this step:** the sessions are in the runner's memory, so one runner replica (a restart closes them); a ticket is
  one-time per API replica; on Kubernetes the home is an emptyDir owned through `fsGroup`, so git may call a repository in
  the home itself "dubious"; the learner owns the machine, so they can write a history or a state the probe reads as theirs
  (the check is practice, not an exam); the image workflow does not build the workspace image yet; a real k3d run is not
  tested yet (the Kubernetes adapter passes the contract on the fake API server).

## Phase 4c: streamed programs (added 2026-12-24)

The owner chose Selkies first (WebRTC) with an automatic fallback to KasmVNC, and Settings › Advanced: Auto · Selkies ·
KasmVNC (questions 4 B and 5 A, with a "Test my connection" button). A `desktop@1` task runs a GUI program in a workspace of
kind `desktop` and streams its picture to the browser.

- **The image** `cloud/runner/images/desktop/` (Debian trixie-slim, pinned by digest): KasmVNC 1.4.3 (GPL-2.0, the trixie
  `.deb` of Kasm's build artefacts, pinned by sha256) is the X display `:1` itself (`Xkasmvnc`, software rendering), with
  its WebSocket on `127.0.0.1:6901` (`/websockify`, no login, an Origin header required); openbox (every window maximised);
  the demo program xterm (`NOEMA_DESKTOP_APP`); Selkies 2.3.1 (MPL-2.0, the PyPI wheel, pinned by sha256) on
  `127.0.0.1:8080` in `--mode webrtc`, capturing `:1`, its signalling WebSocket at `/api/webrtc/signaling` and its media on
  one UDP port, 59000 (its UDP mux). The main process `noema-desktop` copies the task's files like the terminal workspace,
  starts both and writes `/tmp/noema-desktop/ready` when both answer; a streamer that dies is started again (5 times). User
  65532 (with a passwd entry: dbus asks), a read-only root, a writable home and `/tmp`, no apt or dpkg left.
- **Selkies is no longer GStreamer.** Selkies 2.x is one Rust executable (with pixelflux for capture and encoding, the web
  client embedded); its default transport is a WebSocket of JPEG/H.264 frames, WebRTC is `--mode webrtc`. Its defaults
  hand a browser Google's STUN and a public TURN server (`/api/turn`); the image gives it an RTC file of no ICE servers
  (`{"iceServers":[]}`), so the desktop is no TURN client and holds no credentials. Its signalling, as its own web client
  speaks it: `HELLO client <JSON {client_type: "controller", display_id: "primary", …}>` → `HELLO`, `SESSION server` →
  `SESSION_OK <server peer>`, then `<server peer> {"sdp": {"type": "offer", …}}` and `{"ice": …}` lines; the browser answers
  `<server peer> {"sdp": …}`. The older protocol (`HELLO <n> <base64>`) is refused ("Invalid JSON metadata").
- **Under gVisor** (runsc, the run's seals): KasmVNC runs (RFB 3.8, security None, ServerInit 1280×800, framebuffer
  updates), Selkies runs (X11 capture, the software H.264 encoder, an SDP offer whose candidates are the desktop's address
  on UDP 59000). Two things were needed: a desktop keeps its loopback (Docker's `NetworkDisabled` takes it under gVisor, so
  a desktop has `NetworkMode none` or the stream network, never `NetworkDisabled`), and `/tmp/.X11-unix` is made at start
  (the tmpfs hides the image's). `Xkasmvnc` needs `-publicIP 127.0.0.1` (it asks a STUN server otherwise and dies without
  network). KasmVNC also opens UDP 6901 on every address (no option turns it off); on the stream network the NetworkPolicy
  lets only UDP 59000 in.
- **Streams through the runner, no ingress to a pod:** `Workspaces.tunnel(id, port)` is a byte stream to a port of the
  sandbox's loopback, an exec of `socat STDIO TCP:127.0.0.1:<port>` (Docker: a non-TTY exec with stdin; Kubernetes: channel 0
  in, 1 out, `v5` close on 255); every adapter and the contract have it. The runner's route `GET
  /v1/workspaces/<id>/stream/<selkies|kasmvnc>` (signed) makes the WebSocket handshake inside the tunnel (with KasmVNC's
  Origin and the browser's sub-protocols, `binary` for KasmVNC) and answers the browser's handshake with the protocol the
  program chose; then the bytes are joined. The API's proxy `GET /v1/workspaces/stream/<kind>?ticket=…`
  (`src/composition/api-stream.ts`) is the terminal's: Origin, the ticket, two streams per person, the runner first (a closed
  workspace is 410 before any 101).
- **Tickets have a purpose**: `terminal` (as before, not written in the ticket), `selkies` or `kasmvnc`; a ticket of one
  purpose does not open another (`workspace.ticket`, why `purpose`), checked before it is used up.
- **Media over TURN only.** The browser's peer connection is `iceTransportPolicy: relay` with the API's TURN server; the
  desktop answers from UDP 59000 and the TURN server relays to it. coturn 4.19.2 (BSD-3-Clause, pinned by digest),
  `cloud/runner/k8s/turn/` (in a namespace of its own since the second review, S9; the runner's side is
  `components/turn/`): `use-auth-secret` with a static secret (the TURN REST scheme: user
  `<expiry>:<label>`, password base64 HMAC-SHA1 of the user), the relay ports 49152–49407, every peer denied but the pod
  network (`allowed-peer-ip`), no multicast, quotas; a NetworkPolicy lets desktops labelled `noema.run/net=stream` take UDP
  59000 from the TURN server only and reach nothing but its relay ports. The API mints the credentials
  (`src/adapters/turn/rest.ts`, `NOEMA_TURN_SECRET` of at least 32 characters, `NOEMA_TURN_URLS`), good 10 minutes, labelled
  by a short owner key, never the person's id.
- **Operations** (scope `code:write`): `code.open_workspace` with `kind: desktop` answers the workspace and its `streams`
  (`selkies` first when the API has TURN and the runner a stream network, then `kasmvnc`; no ticket); `code.stream_ticket`
  (`workspaceId`, `purpose`) the one-time ticket and the stream's path; `code.stream_ice` the ICE servers (an empty list
  without TURN); `code.stream_test`, "Test my connection", a desktop of its own (activity `stream-connection-test`, 10
  minutes at most, apart from the learner's one workspace) with a ticket. Events `StreamTicketIssued` and
  `TurnCredentialsIssued` (ids only). No new error codes: `input.invalid`, `workspace.ticket`, `workspace.closed`,
  `runner.busy`.
- **The desktop's limits** (`WORKSPACE_IMAGES.desktop`): 2 CPUs, 2 GB, 256 processes, a home of 512 MB, `/dev/shm` 256 MB.
  While a stream is open the workspace counts as used (input over WebRTC does not pass the runner), up to its 2 hours.
- **Tests:** `src/composition/desktop-streams.test.ts` (open, streams, tickets of each purpose, the proxy's frames and
  refusals, TURN credentials against RFC 2202's HMAC-SHA1 vector, Test my connection, the idle rule, the handshake inside a
  tunnel); `tests/runner_desktop.js` on Docker with gVisor: the image, coturn on an internal network, the desktop through the
  API, the whole RFB handshake and a framebuffer update, Selkies' signalling up to its SDP offer, the TURN credentials
  against coturn (relayed to a desktop's range, refused with a wrong password and for 8.8.8.8), no DNS and no TCP out.
- **Limits of this step:** the WebRTC media end to end (a browser's DTLS/SRTP through the TURN server to UDP 59000) is not
  tested by a program yet, only its parts (the offer's candidates, the relay); one runner replica as in 4b; the image is
  917 MB on disk (226 MB compressed), mostly KasmVNC's and Selkies' libraries; there is no `blender` image yet.

## The runner's resources and lifecycle (added 2026-12-24, after the first review of phase 4)

The runner is one process holding every learner's terminals and streams; the first review (R1, R2, R5, R6, R11, R12, R18,
R19, R26–R29) found it could be filled, left behind or held. Decided:

- **Flow control on every hop (R1).** `ByteStream` (the port's tunnel and terminal) gets `write → boolean`, `onDrain`,
  `pause` and `resume`; the Docker adapter maps them onto the hijacked exec socket, the Kubernetes adapter onto the exec
  WebSocket's socket, memory queues. `WsConn` answers `sendText`/`sendBinary` with the socket's write, and has
  `bufferedAmount`, `onDrain`, `pause`, `resume`. A stream joined on the runner pauses the side that writes while the other
  side's buffer is full; a terminal's shell is paused while its browser is behind (the TTY's own flow control, as over ssh)
  and resumed on drain, on a new browser, or when the browser goes (then its output goes to the 64 KB scrollback only). No
  output is dropped. The API's proxy already pipes with backpressure.
- **One runner per backend, and nothing left behind (R2).** The workspaces' sweeper runs at start and every 15 s and
  removes every workspace of the label that is not one of this runner's sessions, whatever its deadline (a session is known
  from before its sandbox is made). So two runners must never share a backend and instance: the Deployment has
  `strategy: Recreate`; each workspace is labelled `noema.run/runner=<NOEMA_RUNNER_INSTANCE>` (default `main`) and a runner
  lists only its own instance's (and unlabelled ones, made before the label), so test runs that share a Docker daemon each
  take an instance of their own (`tests/runner_*.js`: `test-<pid>`).
  SIGTERM awaits the removal of every workspace (at most 20 s, `terminationGracePeriodSeconds` 45) before the server closes.
  The runs' sweeper keeps its rule (60 s past the deadline).
- **Every call to the runner has a time (R5, R29).** `upgradeVia` destroys an upgrade that gets no answer within its time
  (30 s by default, 15 s for a terminal, 45 s for a stream; also the request's own idle `timeout`) and answers 504; the API's
  proxies free the person's count when the browser goes while they wait. Opening a workspace waits 150 s on the API, above
  the runner's worst case (a pod polled 90 s, then its ready check 30 s); the other calls 30 s.
- **Opens of one owner are serial (R6):** a second open waits for the first, then reuses or replaces it; a session closed
  while it started has its sandbox removed once create returns.
- **The test desktop is light (R11):** 1 CPU, 1 GB, closes 20 s after its last stream went away and after 3 minutes at the
  latest; the runner counts tests apart from `max` (at most a quarter of it); `code.stream_test` has its own bucket of new
  workspaces (the learner's 10 in 10 minutes stay for tasks).
- **Frames (R12):** masking a 32-bit word at a time, a frame's chunks joined once, the Kubernetes channel byte written into
  the frame (one copy of the bytes). Measured here: masking 100 frames of 686 KB 220 → 37 ms; reading them in 16 KB chunks
  306 → 52 ms. The runner's pod gets 2 CPUs and 1 GiB (requests 250m, 256 Mi): measure under load and adjust. A direct
  pod-network path for KasmVNC (the API server off the media path) is left for later.
- **A refusal costs nothing (R18):** the proxies check the ticket (`Tickets.check`), then the person's count, then take it;
  `code.run_server` checks two-at-a-time before the rate; a terminal ticket counts against the ticket rate when it is issued.
- **Tickets taken (R19)** are forgotten in order up to the first live one; past 100 000 live ones a ticket is refused
  (`rate.limited`, retryable), never one forgotten.
- **`NOEMA_RUNNER_URL` is an origin (R26):** a path, query or credentials are refused when the adapters are made.
- **Unsigned bodies are not read (R27):** the signature header's form and time are checked before the body; a body said or
  found to be over its route's limit is refused and the connection closed; a request has 30 s to arrive (`requestTimeout`,
  which does not bound the answer).
- **The run queue has a wait limit (R28):** 30 s, then `runner.busy`; the job never runs later for nobody.
- **Tests:** `src/composition/runner-hardening.test.ts` (one or more per finding), `workspace-manager.test.ts`,
  `desktop-streams.test.ts`; the Workspaces contract adds pause and resume.

## Who may open what, TURN, the namespace and the supply chain (added 2026-12-24, after the first review of phase 4)

The first review of phase 4 (R3, R7–R10, R13, R15–R17) found the API trusting the device's activity and image, TURN
credentials that a person could mint without a desktop and that expired under a live stream, a relay that reaches every
pod, a Role that reaches the API's pods, and a CI that never built the desktop.

- **Who may open what (R7).** `code.open_workspace` takes the published pack of the task (`publisher`, `subject`, as
  `learn.check_tool_task` does). The API then reads the task from that pack (`ToolTaskSource`, `NOEMA_PACKS_URL`): it must be
  a `terminal@1` or `desktop@1` task whose `workspace.image` is of the right kind, and the image, files and folder of the
  **published** task are opened, never the device's. A task that is not there is `input.constraint` (rule
  `workspace.published`, `reason` no-task, no-source or unreadable). A local pack's task (the learner's own course) cannot be
  checked by the server, and a device holds no key the server could trust beyond the person's own token, so a "signed
  activity reference from the device" would only restate the person's claim. Such a task opens a terminal workspace (1 CPU,
  bounded by one workspace per person and the opening rate; an **accepted risk**, stated in "After the second review"), and a desktop only where the deployment allows it:
  `NOEMA_RUNNER_DESKTOPS` = `published` (the default: a desktop only for a published task), `all` (a local task's too) or
  `off` (none, Test my connection included; rule `workspace.desktops`). Desktops, the test's included, have a rate of their
  own: 6 an hour per person (`workspace_desktop:<person>`). The device names the open course's published pack
  (`src/adapters/device/terminal-gateway.ts` `packOf`, from `tools-piece.ts` `published()`). Not done here: a per-tenant cap
  (the runner knows no tenant; its `NOEMA_RUNNER_MAX_WORKSPACES` is the global one), and a smaller image for the test
  desktop.
- **TURN credentials per desktop (R8, R4).** `code.stream_ice` takes `workspaceId` and mints only for the person's own open
  desktop that offers selkies (else `workspace.closed` or `input.invalid`). The credentials are good until that desktop's
  `closesAt` and 10 minutes more (`DESKTOP_LIM.iceMarginMs`, never more than `iceMaxMs`, 2 h 10 min, from now): coturn
  checks the username's time on every Refresh and CreatePermission, so credentials of 10 minutes stopped a stream after
  about 10 minutes (proved with coturn: credentials past their time are refused). The username is then the same on every
  call for that desktop, so coturn's `user-quota` counts per person and desktop, not per call. `TurnCredentials.mint(user,
  until)` takes the fixed time. The device asks with the desktop of its last selkies ticket or test.
- **coturn's limits (R8, R9).** `user-quota=6` (a peer connection takes one allocation per TURN URL, three, and a reconnect
  may overlap), `total-quota=120` (20 desktops × 6), `max-bps=625000` (5 Mbit/s each way per session), `bps-capacity`
  25 MB/s, `max-allocate-lifetime=600`, `no-tcp-relay` (the desktop is UDP 59000 only). **What coturn supports for peers:**
  `allowed-peer-ip` and `denied-peer-ip` are server-wide (also per realm in its database, but a browser's WebRTC stack
  sends no ORIGIN, so a realm cannot be chosen per desktop); there is no peer list per username, and no hook that could
  bind a username to one desktop's address. So a person's credentials can address any pod in `allowed-peer-ip`; the
  NetworkPolicies narrow that to UDP 59000 of stream desktops (Selkies' ICE drops a packet without its session's
  credentials). **Accepted risk** (restated in "After the second review"): a learner who holds a shell in their own desktop (xterm) and the TURN credentials can
  relay UDP between the desktop and their own machine: the "no internet" seal of a desktop then holds only up to their own
  machine, at most 5 Mbit/s, while the desktop is open, within the quota. The narrowest peer range is the runner
  namespace's own IP pool (Cilium multi-pool IPAM): then `allowed-peer-ip` covers desktops and runs only, not the TURN
  pod or any other pod. Stronger options were weighed and left: Selkies and the program as different users with a uid
  egress rule (the image's main process runs as 65532 without privilege, so it cannot switch users; an in-pod rule needs
  NET_ADMIN, which Pod Security restricted forbids), or one TURN server per desktop (a pod and a public port each).
- **The runner's own namespace (R10).** `cloud/runner/k8s/components/own-namespace`: a Namespace (the gitops repo's
  `namespace:` names it, e.g. `tenant-m4-runs`) with Pod Security `restricted` enforced, and the runner's NetworkPolicy
  opened to the API's pods of the API's namespace (`tenant-m4`, a patch). The runner's Role then reaches only its own
  pods; a pod asking for privilege, a host path or root is refused at admission whatever the runner sends.
  `tools/runner_k3d.sh` labels its namespace the same way: the runner, coturn with its init container, the runs, a
  terminal workspace and a desktop all pass `restricted` on k3d. The cluster example adds the component.
- **The quota (R13).** `components/quota` holds the arithmetic of the runner's defaults at their worst (8 python-ml runs, 20
  desktops: about 58 CPUs and 58 Gi; with the runner's new size and the 5 test desktops about 62 and 62 Gi since the second
  review, S6). A 403 "exceeded quota" of the Kubernetes API is `runner.busy` (retryable,
  `params.reason` quota, without the API's text: `src/adapters/sandboxes/kube-quota.ts`), not `sandbox.failed`.
- **The owner key (R15)** is an HMAC of the person's id under a key derived from `NOEMA_RUNNER_SECRET` (label
  "noema-workspace-owner"; `ownerKeyer` in `src/contracts/workspaces.ts`), the same in `code.*` and `learn.check_tool_task`.
  Someone with a list of person ids can no longer link the runner's or coturn's logs (the TURN label is a prefix of the key)
  to people. Keys changed once at deploy (live workspaces are lost at a deploy anyway); `ownerKey` without a key is for
  tests only.
- **The supply chain (R16).** Every third-party action in `.github/workflows/` is pinned by commit (the tag in a comment).
  gVisor's archive is checked against a sha512 pinned in the workflows and `tools/runner_k3d.sh` (`GVISOR_SHA512_X86_64`,
  `_AARCH64`), not against the `.sha512` beside it; `tools/runner_gvisor_pin.sh <date>` checks the archive's runsc, shim and
  `gvisor-bin/` against the runsc `.deb` of gVisor's apt repository, whose `InRelease` must carry a good signature of key
  6F1DF85E3A71C24918E727D56FC6D554E32BD943, and prints the hashes (done for 20261223, both architectures). A `v*` tag also
  pushes every runner image as `<VERSION>-<git tag>`, which gitops sets as `NOEMA_RUNNER_IMAGE_TAG`, so nodes never keep a
  stale `:1`. The desktop's Debian packages are not pinned by version (the base image is, by digest).
- **coturn's secret (R17)** is never an argument or a variable: an init container (`render.sh` in the component's
  ConfigMap) reads the Secret as a file and writes coturn's whole configuration into a memory emptyDir, mode 0600, and
  coturn reads it with `-c`. Proved on Docker (`tests/runner_desktop.js`: coturn's command line is
  `turnserver -c /run/coturn/turnserver.conf`) and on k3d.
- **CI builds the desktop (R3).** `.github/workflows/image.yml` builds, tests under gVisor and pushes `noema-run-desktop`
  (its build context is its own folder); `tools/runner_images_test.sh desktop` starts it as the runner does and checks the
  ready file, KasmVNC's RFB greeting on its WebSocket, Selkies' port, user 65532, a read-only root and no network.
  `tools/runner_k3d.sh` imports it with coturn and adds the TURN component to the k3d overlay: a desktop opens, is labelled
  for the stream network and greets through the runner's stream route.

## The browser's side, the words and the adapters (added 2026-12-24, after the first review of phase 4)

The first review (R4, R14, R20–R25) also found a stream that would stop when its TURN credentials expire, a backend's words
reaching the learner, wrong words for workspaces, "a phone" decided by width alone, device adapters in the composition root
and a clock mixed with another. Decided:

- **Fresh TURN credentials before they expire, in the browser (R4).** The API now mints credentials that outlive the
  desktop (above, R8); the browser keeps a stream alive whatever their life: `code.stream_ice`'s `expiresAt` travels with
  the stream (`StreamIce.expiresAt`, the policy's outcome), and before it (two minutes, or a fifth of their life, ahead:
  `iceRenewInMs` in `src/runtimes/tool-task/stream-policy.ts`, counting the life at most `DESKTOP_LIM.iceMaxMs` so a browser
  clock behind the server's is never late) the desktop screen asks `code.stream_ice` again for its desktop. The fresh
  servers go to the live peer connection (`RTCPeerConnection.setConfiguration`, so any later gathering uses them) and an
  ICE restart is offered over the stream's own signalling: the browser's offer `<peer> {"sdp": offer}` with `iceRestart`,
  which the desktop answers (or answers with an offer of its own). Selkies 2.3.1's signalling is documented only with the
  desktop as the offerer, so a desktop that does not answer within 5 s (or says `ERROR`) leaves the connection as it was
  (rolled back, never ended), and the screen opens a fresh Selkies stream with the fresh credentials out of sight over the
  picture (`.tt-renew`, inert, opacity 0), swaps it in at its first frame and closes the old one; later renewals on that
  page go straight to the fresh stream. The picture never shows "Connection lost" for a renewal. `StreamSession.updateIce`
  is the port's (WebRTC only). Tests: `src/adapters/stream/selkies.test.ts` (in place, no answer, ERROR, the desktop's own
  offer), `src/composition/stream-policy.test.ts`, `tests/stream_frame.js` G (a real WebRTC pair in Chromium, credentials
  of 6 s: renewed in place; a desktop that ignores the restart: a fresh stream swapped in, then the next renewal directly).
  Not tested: a real Selkies 2.3.1 answering a browser's restart offer (so the fallback is what a real desktop will most
  likely see), and a browser's media through coturn over a renewal.
- **A backend's words stay in the runner's log (R14).** `toProblem` answers `sandbox.failed` with a fixed detail ("Our
  code server could not prepare or run the sandbox. Try again in a moment.") and only `params.step`; `runner.unavailable`
  keeps its message (always the catalog's words) and only `params.language`, never `params.detail` (a socket error with a
  cluster address). `BACKEND_DETAILS` in `src/kernel/failure.ts`; the runner's `run_failed` and `workspace_failed` log lines
  carry the backend's message (300 characters).
- **A workspace's words (R20).** `err.runner.unavailable` is an ICU select on `language`: `workspace` says "Workspaces run
  on our code server, which cannot be reached right now. Try again in a moment.", any other value is a language as before.
  Every workspace's raiser (the operations, the HTTP adapter, the probe tool, the device's gateways) sends
  `language: 'workspace'` instead of `bash` or `desktop`; a select on `language` (not a new parameter) keeps every older
  raiser's text whole. German has both texts of the runner now.
- **A phone is a narrow touch screen (R21).** The desktop screen decides on `(hover: none) and (pointer: coarse)`: a touch
  screen narrower than 700 px is a phone (view only, as the owner picked); a wider one (a tablet) starts view only and the
  pill's ⋮ offers **Use anyway** (and back) for a tablet with a keyboard; a computer's window is interactive at any width.
- **Device adapters out of the composition root (R22).** `src/adapters/device/` holds the device's StreamGateway, its
  TerminalGateway and its `code.run_server` (`stream-gateway.ts`, `terminal-gateway.ts`, `code-server.ts`); the build's
  shared-module table names the new path. `src/composition/tool-tasks-device.ts` stays: it wires adapters to ports (the tool
  registry, the gateway and the links), which is the composition root's job. New contracts: `StreamGateway`
  (`src/ports/contract/stream.contract.ts`: memory and device over a fake operations client), `WorkspaceRunner`
  (`workspace-runner.contract.ts`: the HTTP adapter against the runner's service with memory workspaces, and a new memory
  runner `src/adapters/memory/workspace-runner.ts`) and `TurnCredentials` (`turn.contract.ts`, with RFC 2202's vector).
- **The idle bar on the browser's clock (R25).** The terminal's `state` message carries `idleInMs` and `closesInMs`, the
  runner's time from now; the screen counts from them (an older runner's `idleAt` is the fallback), and "No typing for N
  min" counts from `WORKSPACE_LIM.idleMs`, not a fixed 15.
- **Names (R23).** Selkies 2 is named as itself (no longer "selkies-gstreamer") in `src/contracts/streams.ts` and the
  client.

## After the second review of phase 4 (added 2026-12-24)

The second review (S1–S11, and what was left of R1, R7, R9, R10, R13, R24, R29) found an API that a reset connection could
crash, terminal input without flow control, a scrollback that cost a JS object per chunk, and smaller drift. Decided:

- **An upgraded socket always has an `'error'` listener on the API (S1).** Node takes its own off a socket it hands to
  `'upgrade'`; the API's upgrade handler (`api-node.ts`) and both proxies (`api-terminal.ts`, `api-stream.ts`) add one
  first, so an RST while the runner is asked destroys that socket only, and its `'close'` frees the person's count. What a
  browser sends before its 101 (nothing, normally) is kept up to `EARLY_BYTES` (64 KB); past that the socket is destroyed.
- **Flow control from the browser to the shell too (S2).** `TerminalClient` gets `pause` and `resume` (the runner's
  `WsConn`); when the shell's `write` answers false (its TTY takes no more: a program that reads no stdin), the browser's
  socket is read no more until the terminal drains (`onDrain`), a new shell starts, a new browser comes or it goes. A flood
  of input then waits in the sockets' buffers between browser, API and runner. Measured on gVisor
  (`tests/runner_workspace.js`, `sleep 600` and a client sending as fast as its socket takes): 1.4 GB taken and +1.6 GB
  before, now as fast as the TTY takes it (gVisor's echoes and drops some 6 MB/s) with the process flat.
- **The scrollback is a ring (S3):** 64 KB per terminal, made at its first output; every chunk is copied in and none is
  kept (a chunk may be a view into a Kubernetes frame). 65 536 one-byte chunks held 34.5 MB before; now 64 KB.
- **Every call to the Docker Engine has a time (S4):** `DOCKER_CALL_MS`, 60 s (`callMs`), so a hung Engine never holds an
  owner's serial opens for ever. Kubernetes already had its times.
- **The test desktops are counted apart, and that is documented (S5):** `NOEMA_RUNNER_MAX_WORKSPACES` (20) plus at most a
  quarter of it of Test my connection's light desktops (5); the runner may hold `max + ceil(max / 4)` sandboxes.
- **The quota's arithmetic is current (S6):** the runner's 250m / 256 Mi (2 CPUs, 1 GiB limits) and the 5 test desktops:
  `requests.cpu` 62, `requests.memory` 62 Gi, `limits` 64 / 64 Gi (`components/quota`).
- **TURN renewals (S7):** a fixed lead of 2 minutes (half a short life), not a fifth of the life, so credentials that last
  until the desktop closes plus 10 minutes are not renewed while it is open; and a renewal that gets the same `expiresAt`
  restarts nothing and asks no more. A browser-initiated ICE restart against a real Selkies is still not tested.
- **`code.open_workspace` publishes 160 s (S8)**, above the API's own 150 s wait; `cloud/runner/README.md` asks the
  cluster admin for at least 160 s on `/v1/ops` in any ingress or proxy in front of the API.
  Phase 5: opening now needs at least 250 s at the ingress, since `code.open_workspace` publishes 250 s (the open, then
  the uploads of a desktop's starting files within 90 s), and `learn.check_tool_task` needs 45 s (review P17 of phase 5).
- **The TURN server in a namespace of its own (S9, R10).** In the runner's namespace the runner's Role (create pods,
  pods/exec) could read coturn's secret, by exec into coturn's pod or by a pod of its own that mounts the Secret
  `noema-turn`, and then mint TURN credentials for anyone. `cloud/runner/k8s/turn/` is now a kustomization of its own,
  deployed into another namespace (`overlays/turn-cluster-example`, Pod Security restricted); its NetworkPolicy and the
  desktops' (`components/turn`) select each other across the two namespaces by name. `tools/runner_k3d.sh` deploys it into
  `noema-turn-test` and checks that the runner may not exec, list pods or read Secrets there.
- **Buckets are looked at before any is taken (S10):** `RateLimiter.take(key, 0)` takes nothing and answers what is left;
  `code.open_workspace` looks at the desktop bucket (a desktop) or the ticket bucket (a terminal) before it takes an open,
  so a refused desktop costs none of the 10 opens and a learner past 30 tickets a minute is told before a workspace opens;
  `code.stream_test` the same. The ticket itself is still taken only when one is issued (R18).
- **A refused desktop says why (S11).** The rule `workspace.desktops` reads `engine.act.tool.desk.off` ("Streamed programs
  are switched off on this server.") or `engine.act.tool.desk.publishedOnly` (a local copy of a course under the default
  `published`), in all 15 languages; Test my connection shows the first when the server refuses the test for it.
  noema-web writes the API's `NOEMA_RUNNER_DESKTOPS` (given to both services) into `/config.js` as `tools.desktops`; with
  `off` the app hides Settings › Advanced.
- **The live tests run in CI (R24):** `.github/workflows/runner-live.yml` runs `tests/runner_docker.js`,
  `runner_workspace.js` and `runner_desktop.js` on Docker with the pinned gVisor, on changes to the runner, its images and
  manifests, the API's proxies and these tests, and on a manual run.
- **Accepted risks, stated plainly.**
  - *Local-pack terminals (R7).* A task of a course that is not published (the learner's own copy, an author's draft)
    opens a **terminal** workspace with the image, files and folder the device sends. The server cannot check such a task:
    the device holds no key the server could trust beyond the person's own token. So any signed-in learner can open a
    terminal workspace of a known terminal image with files of their choosing, bounded by one workspace per person, 10 new
    ones in 10 minutes, 1 CPU and at most 512 MB, no network, 15 minutes idle and 2 hours at most, and
    `NOEMA_RUNNER_MAX_WORKSPACES` for everyone. There is no per-tenant cap. Desktops are not opened this way unless the
    deployment sets `NOEMA_RUNNER_DESKTOPS=all`. We accept this.
  - *TURN reaches every pod of its peer range (R9).* coturn's `allowed-peer-ip` is server-wide; by default it is the
    cluster's whole pod range (10.42.0.0/16 on k3s), not one desktop's address. A person's credentials can address any pod
    in it; only the NetworkPolicies (UDP 59000 of stream desktops, nothing else) and Selkies' own ICE checks stop more. A
    learner with a shell in their own desktop and its credentials can relay UDP between the desktop and their own machine,
    at most 5 Mbit/s, within the quota, while it is open. Narrowing `allowed-peer-ip` to the runner namespace's own IP pool
    is the cluster admin's to do. We accept this.
- **Tests:** `src/composition/runner-review2.test.ts` (S1 for both proxies: an RST during the wait, the bytes before the
  101; S2, S3, S4, S8, S10; each fails on the code before this change), `tests/runner_workspace.js` (S2 on gVisor),
  `src/composition/stream-policy.test.ts` (S7), `src/composition/web-node.test.ts` and `tests/stream_frame.js` F (S11).

## Consequences

- A learner's program reaches no network (Docker `none`; the NetworkPolicy "runs" gives the run pods no ingress and no
  egress), no service account token, no other pod's files; gVisor stands between it and the node's kernel.
- A run costs one container start (about 0.2–0.4 s under runsc on Docker here) plus its compile: the images are pulled to the
  nodes ahead (`IfNotPresent`), since a pull counts against the run's deadline.
- One runner replica holds its runs' output in memory; the sweeper is safe on several replicas (it removes only what is
  60 s past its deadline).
- The runner's Role needs `patch` on configmaps for the ownership step; without it the step is skipped and the runner and
  its sweeper still delete the ConfigMap.

## Alternatives considered

- **The API starts the pods itself.** Rejected: the API is reachable from the internet; a flaw there would hand out the
  right to start pods. A separate, internal service with its own narrow Role keeps that right away from it.
- **Files as a tar on the container's stdin.** Rejected for one contract on both backends: Kubernetes mounts a ConfigMap at
  /in, so Docker puts the same files at /in too.
- **The Docker CLI.** Rejected: an extra binary in the image and text to parse; the Engine API is small and stable.
- **mTLS between API and runner.** Possible later with a mesh; the HMAC needs no certificates and works the same on
  Docker, k3d and the cluster.
