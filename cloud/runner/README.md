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
`ghcr.io/anrpg/noema-run-<lang>` and `ghcr.io/anrpg/noema-run-workspace` when something under `cloud/runner/images/`
changed in a push to main, on every `v*` tag and on a manual run (gVisor pinned to a dated release, `GVISOR_RELEASE`:
`releases/release/<YYYYMMDD>/<arch>/gvisor.tar.bz2`, checked by its `.sha512`, `runsc` taken from it): `main-<UTC timestamp>` and `<VERSION>-main` on main, `release-<UTC timestamp>` and `<VERSION>` on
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
  like a ConfigMap volume with the main file in a folder. The workspace image is started as the runner starts a
  workspace (its own waiting entry, a tmpfs home owned by 65532) and checked with `docker exec`: bash 5, user and home,
  a read-only root, git (init, commit as Learner, branch main), the tools, no curl, wget, nc or apk and no network.
  `NOEMA_RUN_RUNTIME=runc` runs without gVisor,
  `NOEMA_RUN_NO_BUILD=1` tests images already built (`NOEMA_RUN_TAG`, default `dev`).
- `tools/runner_k3d.sh` makes a k3d cluster (k3d v5.8.3), imports the images (the cluster pulls nothing: system images
  too, by `docker save | ctr import`; containerd's `restrict_oom_score_adj` on a machine whose root lacks
  CAP_SYS_RESOURCE), builds the noema-api image from the tree (`ghcr.io/anrpg/noema-api:k3d`), applies `k8s/overlays/k3d`,
  checks the runner's RBAC (what it may and may not do), runs a pod by hand exactly as the runner's Kubernetes adapter
  makes one (a ConfigMap at `/in`, the pod spec below), reads its log and the `NOEMA-RESULT` line, checks that a run pod
  reaches neither the Kubernetes API nor the internet (and that a pod without the run label does: the control), then
  waits for the runner Deployment (`NOEMA_RUNNER_BACKEND=kubernetes`, in-cluster ServiceAccount) and runs
  **`tests/runner_k3d.js`** through a `kubectl port-forward`: `POST /v1/run` signed with the HMAC for Go and C (output,
  stdin, args, a compile error, an exit code, a timeout, out of memory, an unsigned call refused), a program that tries
  the Kubernetes API, the node, the runner and the internet (NetworkPolicy `noema-runner-runs`: all closed after 5 s; a
  warning when the CNI let the first moment through), a terminal workspace (`POST /v1/workspaces`, the runner's terminal
  WebSocket over pods/exec, `v5.channel.k8s.io` also checked against the API, `echo hi` typed and read back, no network,
  the probe, `DELETE`) and that no pod or ConfigMap of the runner's label is left. Then it deletes the cluster
  (`NOEMA_K3D_KEEP=1` keeps it; `NOEMA_K3D_API_IMAGE` uses a local image instead of building one).
- **gVisor on k3d**, `NOEMA_K3D_GVISOR=1`: the cluster is k3s v1.34 (`NOEMA_K3D_K3S_IMAGE`; containerd 2: gVisor's
  containerd shim speaks the shim protocol 3, which k3d's default k3s v1.31 with containerd 1.7 refuses with "unsupported
  shim version (3)"), `runsc`, its sidecars (`gvisor-bin/`, without which runsc refuses: `sidecar "gvisor_sentry" not
  usable`) and `containerd-shim-runsc-v1` of the same dated release go into the node, a runtime `runsc`
  (`io.containerd.runsc.v1`) into containerd's `config.toml.tmpl`, a RuntimeClass `gvisor` (handler `runsc`), and the
  end-to-end test runs again with `NOEMA_RUNNER_RUNTIME_CLASS=gvisor` (it also checks that the programs see gVisor's
  kernel). On a machine whose root lacks CAP_SYS_RESOURCE that pass is skipped with the reason: gVisor's shim sets its
  own `oom_score_adj` to -999 and fails every pod ("failed to set OOM Score on shim: … permission denied"); no containerd
  setting avoids it (`restrict_oom_score_adj` is runc's). `NOEMA_K3D_GVISOR_SHIM` names another shim binary to use.
- `.github/workflows/runner-k3d.yml` runs `tools/runner_k3d.sh` on a manual run and on changes to the runner's Kubernetes
  side (`cloud/runner/**`, `src/adapters/sandboxes/**`, the runner's composition, the script and the test), twice: runc
  and gVisor (the gVisor leg may fail without failing the run until it has been green once on GitHub's runners).

## Kubernetes (`k8s/`)

A kustomize base without `namespace:` (the gitops repo sets it), and components to add:

- `base/`: ServiceAccount, Role and RoleBinding `noema-runner` (pods, pods/log, pods/exec, pods/attach: create, get,
  list, watch, delete; configmaps: the same and patch, for their ownerReferences; nothing else, its own namespace only), Deployment `noema-runner` (the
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
7. **Time on the way to the API** (review 2 S8): opening a workspace may take up to 150 s on a cold node (a pod polled
   90 s, its ready check 30 s, and the margin), and `code.open_workspace` says 160 s (`timeoutMs`). An ingress, a load
   balancer or a proxy in front of the API with a shorter read timeout (60 s is a common default) cuts such an open:
   give `/v1/ops` (and the MCP endpoint) at least 160 s. The WebSockets of terminals and streams
   (`/v1/workspaces/terminal`, `/v1/workspaces/stream/*`) are long-lived: no idle timeout below 20 minutes (the runner
   closes an idle workspace after 15).

## Terminal workspaces (phase 4b, added 2026-12-24)

The image `images/workspace/` is the machine of a `terminal@1` task (docs/adr/072 "Phase 4b"): Alpine with bash, git,
coreutils, findutils, grep, sed, gawk, diffutils, less, nano and tree, no curl or wget, user 65532, git's name and email set
for the learner. Build it locally as `docker build -t noema-run-workspace:dev cloud/runner/images/workspace` and point the
runner at it with `NOEMA_RUNNER_IMAGES=ws-workspace=noema-run-workspace:dev`. `NOEMA_RUNNER_MAX_WORKSPACES` (default 20) caps
the workspaces at once. Test my connection's desktops (1 CPU, 1 GB, 3 minutes at most) are counted apart, at most a quarter of
it more (5 by default), so the runner may hold `max + ceil(max / 4)` sandboxes at once. On Kubernetes the runner's Role needs pods/exec too. `tests/runner_workspace.js` with
`NOEMA_TEST_WORKSPACE_IMAGE=noema-run-workspace:dev` checks it on Docker with gVisor, `tests/runner_k3d.js` on Kubernetes
(k3d). `.github/workflows/image.yml` builds, tests (`tools/runner_images_test.sh workspace`) and pushes it with the run
images.

## Streamed programs (phase 4c, added 2026-12-24)

The image `images/desktop/` is the machine of a `desktop@1` task (docs/adr/072 "Phase 4c"): Debian trixie-slim with
KasmVNC 1.4.3 as the X display (its WebSocket on the loopback, port 6901), openbox, xterm as the demo program, and
Selkies 2.3.1 (WebRTC, signalling on the loopback, port 8080, media on UDP 59000), user 65532, software rendering only.
Build it as `docker build -t noema-run-desktop:dev cloud/runner/images/desktop` (behind a TLS-inspecting proxy add
`--secret id=build-ca,src=<the proxy's CA bundle> --network host`) and point the runner at it with
`NOEMA_RUNNER_IMAGES=ws-desktop=noema-run-desktop:dev`. `tests/runner_desktop.js` (with `NOEMA_TEST_DESKTOP_IMAGE` to skip
the build) checks it on Docker with gVisor, with coturn on an internal network.

Without a TURN server a desktop streams over KasmVNC alone, through the API and the runner as a terminal does: nothing to
open. Selkies' WebRTC media needs the TURN server of `k8s/turn/`, in a namespace of its own (review 2 S9), and the runner's
side of it, `k8s/components/turn/`:

- **The TURN server**: apply `k8s/turn` (as `overlays/turn-cluster-example` shows) into its own namespace, never the
  runner's: the runner's Role may create pods and exec into every pod of its namespace, so beside it a compromised runner
  could read coturn's secret (from coturn's pod, or from a pod of its own that mounts the Secret) and mint TURN credentials
  for anyone. It runs coturn 4.19.2 (non-root, read-only root, every capability dropped but `NET_BIND_SERVICE`, which its
  binary carries as a file capability), a Service of type LoadBalancer and its NetworkPolicy, whose namespace selectors
  name the runner's namespace (patch them).
- **The component**: add `../../components/turn` to the runner's overlay's `components`. It adds the desktops'
  NetworkPolicy (its namespace selector names the TURN server's namespace: patch it) and sets
  `NOEMA_RUNNER_DESKTOP_WEBRTC=1` on the runner, so that desktops get the label `noema.run/net=stream`.
- **The secret**: create the Secret `noema-turn`, in the TURN server's namespace, with the key `static-auth-secret` (at
  least 32 random characters, see `secret.example.yaml`) and give the API the same value as `NOEMA_TURN_SECRET`, with `NOEMA_TURN_URLS` the addresses
  browsers use, for example `turn:turn.example.org:3478?transport=udp,turns:turn.example.org:443?transport=tcp`. The API
  mints credentials good for 10 minutes (the TURN REST scheme); no credential reaches a desktop.
- **What the cluster admin opens** to the internet, on the TURN Service's load balancer only: UDP 3478 and TCP 3478 (TURN),
  or, where only 443 may pass, TCP 443 alone (TURN over TLS, mapped to 5349; it needs the Secret `noema-turn-tls` with
  `tls.crt` and `tls.key` for the TURN host name, and a layer-4 passthrough load balancer: an HTTP ingress cannot carry
  it). Nothing else: the relay ports 49152–49407 face the desktops inside the cluster only, because the browser's
  `iceTransportPolicy` is `relay` and coturn relays to pod addresses only.
- **The pod network**: `allowed-peer-ip` in `turn/configmap.yaml` is k3s' default pod network, 10.42.0.0/16; change it to the
  cluster's pod CIDR. Every other peer is denied, so the TURN server is no way out for anyone.
- **The NetworkPolicy** lets a desktop on the stream network take UDP 59000 from the TURN server and send to its relay
  ports, and nothing else, in or out; the CNI must enforce NetworkPolicies (k3s' default does).

With Docker (local), `NOEMA_RUNNER_DOCKER_DESKTOP_NETWORK` names an internal network (`docker network create --internal …`)
that the TURN server is on too; desktops on it can reach each other's UDP 6901 and 59000, so use it for development only.

## After the first review of phase 4 (added 2026-12-24)

docs/adr/072 "Who may open what, TURN, the namespace and the supply chain" records the decisions; here is what they ask
of whoever deploys.

- **Which desktops the API opens** (review R7): `NOEMA_RUNNER_DESKTOPS` on the API is `published` (the default: a
  `desktop@1` task of a published pack only, its image, files and folder read from the pack, never from the device),
  `all` (a person's own local tasks too, for development) or `off` (no desktops, and no Test my connection either). A
  person opens at most 6 desktops an hour. A terminal or desktop task of a published pack is opened as the pack names it:
  the device sends the pack's publisher and subject, and the API reads the task from the published packs.
- **TURN credentials** (review R4, R8): `stream_ice` names the desktop (`workspaceId`); the API mints a credential only
  for an open Selkies desktop of the person who asks, with one username per desktop, good until the desktop closes plus
  10 minutes (at most 2 h 10 min). This replaces the 10 minutes of "Streamed programs" above.
- **The TURN server's limits** (review R9): `configmap.yaml` sets `user-quota`, `total-quota`, `max-bps`,
  `bps-capacity`, `no-tcp-relay` and `max-allocate-lifetime` (the arithmetic is in its comment). coturn's
  `allowed-peer-ip` and `denied-peer-ip` are server-wide, with no list per user: it cannot bind a username to one
  desktop's address. The narrowest peer range is therefore the desktops' own: where the CNI gives a namespace its own IP
  pool (Calico's IPPool with a namespace selector, Cilium's multi-pool IPAM), give the runner's namespace one and set
  `allowed-peer-ip` to it; otherwise the cluster's pod CIDR, which the NetworkPolicies narrow to UDP 59000 of the
  stream-labelled pods. The accepted rest: a person with a live credential can send UDP to another desktop's port 59000,
  which Selkies answers only for its own WebRTC session. For metrics, coturn's `prometheus` option can be added to the
  ConfigMap with a NetworkPolicy for the scraper.
- **The TURN secret** (review R17): the Secret `noema-turn` is mounted as a file; the init container runs `render.sh`
  (from the ConfigMap), which refuses a secret shorter than 32 characters or with characters other than letters, digits,
  `+`, `/`, `=`, `_`, `.` and `-`, and writes coturn's configuration with the secret into a memory volume, mode 0600. coturn's
  command line is `turnserver -c /run/coturn/turnserver.conf`: the secret is in no process list and no environment.
- **Its own namespace** (review R10): add `../../components/own-namespace` to the overlay (the cluster example does) and
  give the overlay its `namespace:` (the gitops repository's name, e.g. `tenant-m4-runs`). The Namespace carries Pod
  Security Admission "restricted" (enforce, warn, audit): the cluster must run the PodSecurity admission plugin (every
  Kubernetes since 1.25 does) and no policy engine that exempts the namespace. Patch the component's `tenant-m4` to the
  API's namespace; the API then sets `NOEMA_RUNNER_URL=http://noema-runner.<runner namespace>.svc:8080` and its egress
  policy allows that port. User namespaces (`hostUsers: false`) are not set: gVisor already gives every sandbox a kernel
  of its own, and not every cluster has the feature.
- **The quota** (review R13): `components/quota` is sized for the defaults (8 runs, 20 workspaces or desktops, the runner
  and coturn); its kustomization's comment shows the sum. A quota exceeded is `runner.busy` (retryable) for the learner.
  Lower `NOEMA_RUNNER_MAX_WORKSPACES` and `NOEMA_RUNNER_MAX_RUNS` before the quota.
- **Owner keys** (review R15): with `NOEMA_RUNNER_SECRET` set (at least its minimum length) the API keys workspace owners
  with an HMAC under a key derived from it; workspaces opened before an upgrade belong to nobody afterwards and close at
  their time limit.
- **The supply chain** (review R16): every action in `.github/workflows/` is pinned by its commit SHA, the version in a
  comment; update a pin and its comment together. gVisor is pinned by release
  date and the SHA-512 of `runsc` and `containerd-shim-runsc-v1` per architecture in `image.yml`, `runner-k3d.yml`,
  `runner-live.yml` and `tools/runner_k3d.sh`; `tools/runner_gvisor_pin.sh <release>` checks a new release's archives against the `.deb` of
  gVisor's signed apt repository (its key's fingerprint is pinned in the script) and prints the hashes to paste. A `v*`
  tag pushes each image as `<VERSION>-<tag>` too, which is never pushed again: the gitops repository pins that tag (or
  the digest) and sets `NOEMA_RUNNER_IMAGE_TAG` on the runner to it. The images' apt and apk packages follow their base
  image's release and are not pinned one by one.
- **The desktop in CI** (review R3): `image.yml` builds, tests (`tools/runner_images_test.sh desktop`: the ready file, the
  RFB greeting through KasmVNC's WebSocket, Selkies' port, the user, the read-only root, no network) and pushes
  `images/desktop/` with the other images; `tools/runner_k3d.sh` and `tests/runner_k3d.js` open a desktop on k3d with
  the TURN component under Pod Security "restricted"; `tests/runner_desktop.js` checks the TURN limits against a real
  coturn (another person's username refused, an expired one refused, the loopback and TCP relays refused, the quota).
- **The live tests in CI** (review R24, the second review): `.github/workflows/runner-live.yml` runs
  `tests/runner_docker.js`, `tests/runner_workspace.js` and `tests/runner_desktop.js`, each on its own GitHub runner with
  Docker and the pinned gVisor, on changes to the runner's code, images and manifests, the API's terminal and stream
  proxies and these tests, and on a manual run. A test that says "skipped" or did not run under runsc fails the job.

## Blender and Wireshark (phase 5, added 2026-12-25)

docs/adr/074 records the decisions; here is what they ask of whoever builds and deploys.

| image | built `FROM` | program | probe | limits (`WORKSPACE_IMAGES`) |
|---|---|---|---|---|
| `noema-run-blender` (`images/blender/`) | the desktop image (`BASE`) | Blender 5.2 LTS, the official tarball pinned by sha256, software OpenGL (llvmpipe), `--gpu-backend opengl --offline-mode` | `/opt/noema/probe/blender` (`images/blender/PROBE.md`): 30 s, 1 MB | 3 CPUs, 4096 MB, 512 processes, home 2048 MB, /dev/shm 512 MB |
| `noema-run-wireshark` (`images/wireshark/`) | the desktop image (`BASE`) | Debian trixie's Wireshark 4.4 (Qt 6) and tshark, no live capture | `/opt/noema/probe/wireshark` (`images/wireshark/PROBE.md`): 20 s, 512 KB | 2 CPUs, 2048 MB, 256 processes, home 512 MB, /dev/shm 256 MB |

- **Building them**: build the desktop image first, then `docker build --build-arg BASE=noema-run-desktop:dev -t
  noema-run-blender:dev cloud/runner/images/blender` (and the same for `wireshark`); behind a TLS-inspecting proxy add
  `--secret id=build-ca,src=<bundle> --network host`. `image.yml` builds the desktop and then both in one job, and tests them
  with `tools/runner_images_test.sh blender` and `wireshark`. Point the runner at local builds with
  `NOEMA_RUNNER_IMAGES=ws-blender=noema-run-blender:dev,ws-wireshark=noema-run-wireshark:dev`.
- **Sizes** (measured): Blender 5.2.6's image is 2.44 GB on disk and 650 MB compressed, Wireshark 4.4.19's 1.27 GB. A node
  that has not pulled them yet takes longer to open the first desktop; pre-pull them where the cold start matters.
- **`noema-put`** (`images/desktop/noema-put`, in the desktop image and so in both, and in the terminal workspace's):
  `noema-put [--replace] <path> <sha256> <bytes>` with the file on stdin writes one starting file into the home: a temp
  file beside the target, its size and sha256 checked, then moved into place; an existing file is refused without
  `--replace`. Exit 0 written, 2 usage, 3 there already, 4 another size, 5 another sha256, 6 cannot write. The runner execs it
  for each `PUT /v1/workspaces/<id>/files?owner=…&path=…&sha256=…` (signed, the raw bytes, at most 32 MB), then writes
  `~/.noema/uploaded`, after which the desktop starts its program with the task's file (`NOEMA_DESKTOP_OPEN`).
- **The extcap "Lesson traffic"** (`/usr/lib/x86_64-linux-gnu/wireshark/extcap/noema-replay`, root's, 0755, the only extcap
  of the image): one capture interface per file of `~/captures/live/`, replayed with its original gaps; capture filters are
  refused. `dumpcap` has no setuid and no file capability, and the sandbox drops every capability: capturing on `lo`,
  `eth0` or `any` fails, as it should. Nothing of the sandbox is loosened for Wireshark.
- **The probe contract** (both images): `/opt/noema/probe/<kind> <nonce> [<target>…]` (Wireshark also `--queries <json>`),
  run by exec as uid 65532 in the learner's home, prints exactly one line `NOEMA-PROBE <nonce> <json>` and exits 0; it
  reads and never writes in the home. The runner passes only the published task's targets (`POST
  /v1/workspaces/<id>/probe`, body `{targets}` of at most 4 KB, checked again by `probeTargetsProblem`), caps the output
  and refuses it cut or without its line (`workspace.probe`). Measured under gVisor: Blender's probe 1.6–3.2 s (Blender
  starts in 2–4 s, and holds 1.6 GB idle), Wireshark's 0.25 s without dissections and up to 1.2 s with two.
- **Time on the way to the API** (beside review 2 S8 above): `code.open_workspace` now publishes 250 s (the open, then the
  uploads of a desktop's starting files, 90 s at most) and `learn.check_tool_task` 45 s (Blender's probes, 40 s in all). An
  ingress, a load balancer or a proxy in front of the API must give `/v1/ops` (and the MCP endpoint) at least 250 s for the
  open and 45 s for the check; the 160 s above are no longer enough.
- **The quota**: `components/quota` counts desktops of 3 CPUs and 4 GB; lower `NOEMA_RUNNER_MAX_WORKSPACES` where the nodes
  cannot hold that many Blender desktops at once.
  `NOEMA_RUNNER_MAX_BLENDER` (default 4) caps the Blender desktops one runner holds at once, within
  `NOEMA_RUNNER_MAX_WORKSPACES`; past it an open is `runner.busy` (retryable). The quota is sized for it: at the defaults
  (8 runs, 20 workspaces of which 4 Blender desktops, 5 test desktops, the runner) `requests.cpu` 66, `requests.memory`
  70 Gi, `limits.cpu` 68, `limits.memory` 72 Gi, ephemeral storage 36 Gi, 40 pods and 80 ConfigMaps; the LimitRange lets
  one container ask for at most 3 CPUs and 4 Gi (a Blender desktop). Lower `NOEMA_RUNNER_MAX_BLENDER` with the quota where
  the nodes are smaller (each Blender desktop: 3 CPUs, 4 Gi, 4 Gi of ephemeral storage).
- **Starting files in storage**: publishing puts each at `noema-public/<owner>/<subject>/tool-files/<sha256>`; the API reads
  them from `NOEMA_PACKS_URL` and keeps an LRU of 512 MB in memory.
- **Deploy order for the upload signature** (review 2 of phase 5, Q5; added 2026-12-26): the API now signs an upload over
  its method and path with an empty body, and the runner verifies that before it reads the bytes (review P6). A runner of
  the release before verifies an upload over its bytes. For one release the API answers both: when the runner refuses the
  empty-body signature (`runner.signature`, why `bad signature`), the API sends the upload once more, signed over its bytes,
  within the same time. So **deploy the API first, then the runner**: an old runner with a new API works (one extra send per
  file), a new runner with a new API works at once. The other order (a new runner with an old API) refuses every upload
  until the API is updated; a learner's open then fails and closes its desktop. The fallback goes in the release after,
  once every runner verifies before reading.
- **The Blender probe beside a live Blender** (review 2 of phase 5, Q4): the probe's Blender has 2 GB of address space
  (it needs about 1.2 GB for itself, measured under gVisor; files over 128 MB on disk are not opened). A small compressed
  .blend can still expand past it: the probe then opens each file alone and once more without the ones that stopped
  Blender, which become entries with `too-big` (out of memory) or `unreadable`; the other files are still read, and the
  learner's own Blender is never touched.
- **Lesson traffic's total** (review 2 of phase 5, P14): one capture of `noema-replay` stops after 100,000 packets or 64 MB
  of packets (beside its 2,000 packets a second and its pause between loops), so a loop left running cannot fill the
  desktop's 2 GB; the learner starts the capture again.
- **`noema-expose`** (review 2 of phase 5, Q3) is given its Blender's pid and exits when that Blender does, also before
  any window; a Blender that crashes at start no longer leaves helpers behind.
