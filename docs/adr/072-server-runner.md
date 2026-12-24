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
