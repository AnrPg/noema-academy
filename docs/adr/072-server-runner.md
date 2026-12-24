# ADR 072 · The server runner: languages the browser cannot run, one sealed container per run

* **Status:** proposed (2026-12-24); phase 4a of the plan "teach software tools inside the app" (PR 4).
* **See:** ADR 052 (code@1), 056 (the code workshop), 057 (tool tasks: the API calls a provider for the learner), 004 and 012
  (NoemaError and the failure classes); docs/INTERACTIVE_CODE.md "The server runner"; cloud/runner/ (the images and the
  Kubernetes manifests).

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
  (`src/composition/code-server.ts`) for the languages that have an image (`SERVER_LANGUAGES_READY`); code@1's grader runs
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
  `src/composition/terminal-gateway.ts` over the ops client and a WebSocket to the API.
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
  `cloud/runner/k8s/components/turn/`: `use-auth-secret` with a static secret (the TURN REST scheme: user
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
