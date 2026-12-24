# The server runner: images and deploy (phase 4a)

The languages the browser cannot run are run by the **noema runner** (docs/adr/072): one container per run, under gVisor,
without network, with CPU, memory, process and time limits, removed afterwards. This folder holds what runs those
containers: the images (`images/`) and the Kubernetes manifests of the runner itself (`k8s/`). The runner's code is in
`src/` (`src/composition/runner-node.ts`, `src/adapters/sandboxes/`); the language table, with each language's image
and limits, is `src/contracts/code-runner.ts`.

## Images

| image | base (pinned by digest) | main file (default) | compile | run |
|---|---|---|---|---|
| `noema-run-go` | `golang:1.27.5-alpine3.25` | `main.go` | `go build` of the main file's directory (a minimal `go.mod` is written when the job has none); std only, `GOPROXY=off` | the binary |
| `noema-run-rust` | `rust:1.100.1-slim-trixie` | `main.rs` | `rustc -O --edition 2024`: **std only, no Cargo, no crates** | the binary |
| `noema-run-java` | `eclipse-temurin:25.0.5_8-jdk-alpine-3.24` | `Main.java` | `javac` of every `.java` of the job | `java -cp … Main` (its `package` is read from the main file) |
| `noema-run-c-cpp` | `alpine:3.25.1` + `build-base` | `main.cpp` if present, else `main.c` | `.c`: `gcc -O2 … -lm`; `.cpp/.cc/.cxx`: `g++ -O2 -std=c++20 … -lm` (every such file in the main file's directory) | the binary |
| `noema-run-ruby` | `ruby:4.0.10-alpine3.25` | `main.rb` | — | `ruby` |
| `noema-run-php` | `php:8.6.1-cli-alpine3.25` | `main.php` | — | `php` |
| `noema-run-bash` | `alpine:3.25.1` + bash, coreutils, gawk, jq, bc… | `main.sh` | — | `bash` |
| `noema-run-r` | `r-base:4.6.2` | `main.R` | — | `Rscript` (base R and the recommended packages) |

Not built yet (the language table lists them): `csharp`, `kotlin`, `python-ml` (CPU PyTorch, tensorflow-cpu, JAX,
PySpark with a JRE: several GB, to be built separately).

All images: user 65532, a read-only root file system works (everything written goes to `/work` or `/tmp`: `HOME`,
`TMPDIR`, `GOPATH`, `CARGO_HOME`… point there), nothing is downloaded at run time, the package manager is removed
(apk) or its front ends deleted (apt). The Go image carries the whole standard library already compiled in a read-only
`GOCACHE` (without it every run compiles the runtime again: 5–7 s); the Java image carries an AOT cache for javac
(JEP 514/515, trained at build time: a small compile 1.1 s → 0.55 s under gVisor). Alpine packages are pinned by the base
image's release branch, not by version (Alpine keeps only the newest build in a branch).

Build one (context `cloud/runner/images`):

    docker build -t noema-run-go:dev -f cloud/runner/images/go/Dockerfile cloud/runner/images

Behind a TLS-intercepting proxy the images that install packages (c-cpp, bash) take the proxy's CA as the optional build
secret `build-ca` (`--secret id=build-ca,src=<bundle> --network host --build-arg HTTPS_PROXY=…`); it is not kept in the
image. `tools/runner_images_test.sh` does this by itself.

`.github/workflows/image.yml` (jobs `runner-changes`, `runner`) builds, tests under gVisor and pushes
`ghcr.io/anrpg/noema-run-<lang>` when something under `cloud/runner/images/` changed in a push to main, on every `v*`
tag and on a manual run: `main-<UTC timestamp>` and `<VERSION>-main` on main, `release-<UTC timestamp>` and `<VERSION>` on
a tag. `images/VERSION` is the version of the contract below; the runner's `RUNNER_IMAGE_TAG` (src/contracts) must be
the same.

## The contract of every image

The entry is `/usr/local/bin/noema-run` (`images/common/noema-run`, POSIX sh), the image's `ENTRYPOINT`.

- **`/in`** (read-only; in the image an empty directory owned by root, mode 0755, so Docker can put an archive there and
  Kubernetes can mount a ConfigMap over it) holds the job's files and three optional control files:
  `.entry` (the main file, a relative path of letters, digits and `. _ / + -`), `.stdin` (the program's standard input;
  without it `/dev/null`) and `.args` (the program's arguments: a JSON array of strings, at most 64 KB and 4096 strings;
  `\uXXXX` escapes only for ASCII 1–127, other characters as UTF-8; anything else is refused). A ConfigMap's
  `..data`/`..<timestamp>` entries are skipped and its links followed, so files in folders work through `items[].path`.
- `noema-run` copies `/in` to **`/work`** (without the control files), compiles if the language does (output in
  `/tmp/noema-build`), and runs the program in `/work` with that stdin and those args. stdout and stderr pass through.
- The **last thing on stderr** is a newline and then exactly one line:

      NOEMA-RESULT {"phase":"compile"|"run","exitCode":N,"compileMs":N,"runMs":N}

  The program's own stderr is everything before the last `"\nNOEMA-RESULT "` (that newline is noema-run's, so a program
  whose stderr does not end in a newline loses nothing; the same holds in a Kubernetes log, where stdout and stderr are
  one stream). A compile error ends with phase `compile` and the compiler's exit code; a job the entry refuses (bad
  `.args`, a missing or bad main file) ends with phase `compile`, exit code 125 and one `noema-run: …` line. The
  container's exit code is `exitCode`. Times are wall clock in ms (10 ms steps in the Alpine images, which read
  `/proc/uptime`).
- Writable and executable: **`/work` and `/tmp` must both be writable, and `/tmp` must allow exec** (the compiled
  program runs from `/tmp/noema-build`). Docker's `--tmpfs` is `noexec` unless told otherwise: use
  `--tmpfs /tmp:exec,size=…` (the runner's docker adapter sets `exec`); a Kubernetes `emptyDir` allows exec.
- Optional environment (the runner may set it on a pod): `NOEMA_COMPILE_TIMEOUT_S`, `NOEMA_RUN_TIMEOUT_S` (kill after N
  s: exit code 137), `NOEMA_JAVA_OPTS` (JVM options of the run; default `-XX:+UseSerialGC -XX:-UsePerfData
  -XX:MaxRAMPercentage=60 -Xss8m`).

## Tests

- `tools/runner_images_test.sh [lang…]` builds the images and runs each under gVisor as the runner does (`--runtime=runsc
  --network none --read-only --tmpfs /work:exec,… --tmpfs /tmp:exec,… --user 65532:65532 --cap-drop ALL --security-opt
  no-new-privileges --memory 512m --pids-limit 128 -v <job>:/in:ro`): hello world, stdin echo, a compile error, a
  runtime error (exit code 7), args (quotes, spaces, UTF-8, escapes); for Go also a refused `.args` and a `/in` laid out
  like a ConfigMap volume with the main file in a folder. `NOEMA_RUN_RUNTIME=runc` runs without gVisor,
  `NOEMA_RUN_NO_BUILD=1` tests images already built (`NOEMA_RUN_TAG`, default `dev`).
- `tools/runner_k3d.sh` makes a k3d cluster, imports the images (the cluster pulls nothing), applies `k8s/overlays/k3d`,
  checks the runner's RBAC (what it may and may not do), runs a pod by hand exactly as the runner's Kubernetes adapter
  makes one (a ConfigMap at `/in`, the pod spec below), reads its log and the `NOEMA-RESULT` line, checks that a run pod
  reaches neither the Kubernetes API nor the internet (and that a pod without the run label does: the control), shows the
  runner Deployment's state, and deletes the cluster (`NOEMA_K3D_KEEP=1` keeps it).

## Kubernetes (`k8s/`)

A kustomize base without `namespace:` (the gitops repo sets it), and components to add:

- `base/`: ServiceAccount, Role and RoleBinding `noema-runner` (pods, pods/log, pods/exec, pods/attach, configmaps:
  create, get, list, watch, delete; nothing else, its own namespace only), Deployment `noema-runner` (the
  `ghcr.io/anrpg/noema-api` image with `args: ["runner"]`, port 8080, `NOEMA_RUNNER_BACKEND=kubernetes`,
  `NOEMA_RUNNER_RUNTIME_CLASS=gvisor`, `NOEMA_RUNNER_SECRET` from the Secret `noema-runner`, key `NOEMA_RUNNER_SECRET`,
  `NOEMA_RUNNER_IMAGE_PULL_SECRET=noema-pull-secret`, `NOEMA_RUNNER_NAMESPACE` from the pod; non-root, read-only root
  file system, no capabilities, seccomp RuntimeDefault; probes on `/healthz`), Service `noema-runner` (ClusterIP 8080),
  NetworkPolicy `noema-runner-runs` (pods with `app.kubernetes.io/part-of=noema-runner` and a `noema.run/id` label: no
  ingress, no egress) and NetworkPolicy `noema-runner` (ingress only from pods `app=noema-api` on 8080; egress DNS).
- `components/kube-api-cilium`: a CiliumNetworkPolicy that lets the runner reach the Kubernetes API
  (`toEntities: [kube-apiserver]`, 443 and 6443). **On Cilium this one is needed**: Cilium gives the API server the
  reserved identity `kube-apiserver`, which a plain NetworkPolicy's `ipBlock` does not select.
- `components/kube-api-ipblock`: the same with a plain NetworkPolicy (`ipBlock`, for other CNIs; replace `0.0.0.0/0`
  with the API server's addresses in a patch).
- `components/quota`: a suggested ResourceQuota and LimitRange. Not in the base: both apply to the whole namespace.
- `overlays/k3d`: base + kube-api-ipblock, no RuntimeClass, images imported (`imagePullPolicy: Never`, no pull secret).
- `overlays/cluster-example`: base + kube-api-cilium, a reference for the gitops repo.

The pod of a run (made by the runner; `tools/runner_k3d.sh` makes the same by hand): `runtimeClassName` (the cluster's
gVisor class), labels `app.kubernetes.io/part-of=noema-runner` and `noema.run/id`, `automountServiceAccountToken: false`,
`enableServiceLinks: false`, `restartPolicy: Never`, `activeDeadlineSeconds`, user/group 65532, `runAsNonRoot`,
`readOnlyRootFilesystem`, `allowPrivilegeEscalation: false`, capabilities drop ALL, seccomp RuntimeDefault, requests =
limits, the ConfigMap at `/in` (read-only), `emptyDir` at `/work` and `/tmp` with a `sizeLimit`.

### What the cluster admin provides

1. **A gVisor RuntimeClass** on the nodes that may run the runs, and its name (`NOEMA_RUNNER_RUNTIME_CLASS`, default
   `gvisor`; the handler is the admin's, usually `runsc`). Without it the runs would get only runc's isolation.
2. **Egress from the runner to the Kubernetes API**: with Cilium, apply `components/kube-api-cilium` (needs the
   `cilium.io/v2` CRDs). Without any of the two components the runner cannot start a pod.
3. **A pull secret for ghcr.io**, `noema-pull-secret`, in the namespace, used by the runner's Deployment and by the run
   pods (unless the `noema-run-*` packages are public).
4. The Secret `noema-runner` with the key `NOEMA_RUNNER_SECRET` (the same value as the API's `NOEMA_RUNNER_SECRET`), and
   the API's own egress policy allowing it to reach `noema-runner:8080`.
5. Room for the runs: the namespace's quota (see `components/quota`) and nodes able to pull the images (Rust 1.3 GB,
   R 1.4 GB, Go 0.6 GB uncompressed; the first run on a node waits for the pull: pre-pull them, e.g. with a DaemonSet).
6. A check that the CNI enforces a new pod's NetworkPolicy **before** its program starts: on k3s (kube-router) one run in
   several reached the network for its first moment before the policy applied, and gVisor does not close that gap.
   `tools/runner_k3d.sh`'s network check (at once and after 5 s) shows it on a cluster.

## Terminal workspaces (phase 4b, added 2026-12-24)

The image `images/workspace/` is the machine of a `terminal@1` task (docs/adr/072 "Phase 4b"): Alpine with bash, git,
coreutils, findutils, grep, sed, gawk, diffutils, less, nano and tree, no curl or wget, user 65532, git's name and email set
for the learner. Build it locally as `docker build -t noema-run-workspace:dev cloud/runner/images/workspace` and point the
runner at it with `NOEMA_RUNNER_IMAGES=ws-workspace=noema-run-workspace:dev`. `NOEMA_RUNNER_MAX_WORKSPACES` (default 20) caps
the workspaces at once. On Kubernetes the runner's Role needs pods/exec too. `tests/runner_workspace.js` with
`NOEMA_TEST_WORKSPACE_IMAGE=noema-run-workspace:dev` checks it on Docker with gVisor. Not yet in `.github/workflows/image.yml`.
