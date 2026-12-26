#!/usr/bin/env bash
# The runner's Kubernetes side on a throw-away k3d cluster (cloud/runner/README.md "Tests"):
#   1. a k3d cluster (k3s in Docker; k3d from PATH, /tmp/k3d, or downloaded: v5.8.3)
#   2. the images imported into it: noema-run-go, noema-run-c-cpp, noema-run-workspace, noema-run-desktop and phase 5's
#      noema-run-blender and noema-run-wireshark (built and tested by tools/runner_images_test.sh when missing) as
#      ghcr.io/anrpg/noema-run-<x>:<VERSION>, coturn, and the
#      noema-api image built from this tree as ghcr.io/anrpg/noema-api:k3d (NOEMA_K3D_API_IMAGE names a local image)
#   3. kubectl apply -k cloud/runner/k8s/overlays/k3d (with the TURN component) in namespace noema-runner-test, labelled
#      with Pod Security "restricted" as components/own-namespace labels the runner's own namespace (every pod below must
#      pass it; review R10), with the Secret noema-runner; the TURN server (overlays/k3d-turn) in a namespace of its own,
#      noema-turn-test, labelled the same, with the Secret noema-turn (review 2 S9); the runner's RBAC checked (nothing in
#      the TURN server's namespace); the TURN server ready after its init container wrote its configuration, its secret on
#      no command line (review R17)
#   4. a run pod made by hand the way the runner makes one (ConfigMap at /in, the same pod spec), its log, the
#      NOEMA-RESULT line; a second run pod that tries the network and must find it closed (NetworkPolicy "runs")
#   5. the runner Deployment (NOEMA_RUNNER_BACKEND=kubernetes) ready, then tests/runner_k3d.js through a port-forward:
#      POST /v1/run signed (go and c: output, stdin, args, compile error, exit code, timeout, oom, the network closed), a
#      terminal workspace (POST /v1/workspaces, its terminal over pods/exec v5.channel.k8s.io, `echo hi`, the probe,
#      DELETE), a desktop (labelled for the stream network, KasmVNC's RFB greeting through the runner's stream route;
#      review R3), nothing of the runner's label left afterwards; then a Blender desktop (phase 5) through the same
#      runner: POST /v1/workspaces with the image blender, its file and one upload announced, the starter .blend
#      (tests/fixtures/blender/starter-mug.blend) uploaded by PUT /v1/workspaces/<id>/files (pods/exec, the bytes on its
#      stdin), a wrong sha256 refused, a 30 MB file, the probes (the file's sha256, Blender's probe of it), the pod's
#      limits (3 CPUs, 4 Gi), DELETE; with timings
#   6. NOEMA_K3D_GVISOR=1: gVisor in the node's containerd (runsc and containerd-shim-runsc-v1 of the dated release
#      GVISOR_RELEASE, sha512-checked; a runtime "runsc" in config.toml.tmpl; RuntimeClass gvisor), then step 5 again
#      with NOEMA_RUNNER_RUNTIME_CLASS=gvisor
#   7. the cluster deleted (NOEMA_K3D_KEEP=1 keeps it; then KUBECONFIG=$WORK/kubeconfig)
# System images are imported from the host's Docker too (pause, coredns, local-path): the cluster pulls nothing.
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
NAME=${NOEMA_K3D_CLUSTER:-noema-runner-test}
NS=noema-runner-test
# the TURN server's own namespace (review 2 S9; overlays/k3d and overlays/k3d-turn name both)
TURN_NS=noema-turn-test
VERSION=$(tr -d ' \n' <"$ROOT/cloud/runner/images/VERSION")
RUN_IMAGE=ghcr.io/anrpg/noema-run-go:$VERSION
# the images the end-to-end test runs: go, c (c-cpp), the terminal workspace, the desktop, and phase 5's Blender (a desktop
# with an upload, below) and Wireshark (imported: the cluster can open it)
RUN_IMAGES="go c-cpp workspace desktop blender wireshark"
# the TURN component's coturn (imported by its tag; the component pins it by digest, the k3d overlay by tag)
COTURN=coturn/coturn:4.19.2@sha256:ccdbc51e6f072130b0fc9eebda21f8d026d0a25581746c52557e887818011a3f
API_IMAGE=${NOEMA_K3D_API_IMAGE:-ghcr.io/anrpg/noema-api:k3d}
# gVisor for NOEMA_K3D_GVISOR=1: a dated release (the same as .github/workflows/image.yml). Its containerd shim speaks
# the shim protocol 3 of containerd 2, so the cluster is then a k3s with containerd 2 (k3d's default k3s, v1.31, has 1.7)
# (v1.34: containerd 2, and a kubelet that still starts on a cgroup v1 host, which 1.35's does not by default)
GVISOR_RELEASE=${GVISOR_RELEASE:-20261223}
# the archive's sha512 per architecture, pinned here as in .github/workflows/image.yml (review R16: not read from the server
# the archive comes from); tools/runner_gvisor_pin.sh prints them for another release. Another GVISOR_RELEASE needs both
GVISOR_SHA512_X86_64=${GVISOR_SHA512_X86_64:-43e83acfca44dbabf59ba62c65aff363e1cea217b224b9a6994d9f608d736ad86f256e3091b2d3ae62ff79771d20793030554587e4295fc53b00429ade794b94}
GVISOR_SHA512_AARCH64=${GVISOR_SHA512_AARCH64:-61475bae831ca4b7296965fb228d5efad5ac0eca235ba9b9cc43fb127330e4d18731c324f15d400b89c522e7ba1ad929a1199dabc142d98c808e60254a8141b8}
K3S_IMAGE=${NOEMA_K3D_K3S_IMAGE:-}
if [ -z "$K3S_IMAGE" ] && [ -n "${NOEMA_K3D_GVISOR:-}" ]; then K3S_IMAGE=rancher/k3s:v1.34.13-k3s1; fi
K3D_VERSION=v5.8.3
WORK=$(mktemp -d /tmp/noema-k3d.XXXXXX)
ARCH=$(uname -m)
case $ARCH in x86_64) GOARCH=amd64 ;; aarch64|arm64) GOARCH=arm64 ;; *) GOARCH=$ARCH ;; esac

say() { printf '\n== %s\n' "$*"; }
FAILED=0
fail() { echo "FAIL: $*"; FAILED=1; }

# shellcheck disable=SC2329 # called by the EXIT trap
cleanup() {
  if [ -n "${NOEMA_K3D_KEEP:-}" ]; then
    echo "kept: cluster $NAME, KUBECONFIG=$WORK/kubeconfig"
  else
    "$K3D" cluster delete "$NAME" >/dev/null 2>&1 || true
    rm -rf "$WORK"
  fi
}

# ---- tools ----------------------------------------------------------------------------------------------------------
if ! docker ps >/dev/null 2>&1; then
  # shellcheck disable=SC2024 # the log is ours to write
  (sudo -n dockerd >/tmp/dockerd.log 2>&1 &)
  for _ in $(seq 1 30); do docker ps >/dev/null 2>&1 && break; sleep 1; done
  docker ps >/dev/null 2>&1 || { echo "dockerd did not start (see /tmp/dockerd.log)"; exit 1; }
fi
K3D=$(command -v k3d || true)
[ -n "$K3D" ] || { [ -x /tmp/k3d ] && K3D=/tmp/k3d; } || true
if [ -z "$K3D" ]; then
  curl -fsSLo /tmp/k3d "https://github.com/k3d-io/k3d/releases/download/$K3D_VERSION/k3d-linux-$GOARCH"
  chmod +x /tmp/k3d
  K3D=/tmp/k3d
fi
KUBECTL=$(command -v kubectl || true)
[ -n "$KUBECTL" ] || { [ -x /tmp/kubectl ] && KUBECTL=/tmp/kubectl; } || true
if [ -z "$KUBECTL" ]; then
  kv=$(curl -fsSL https://dl.k8s.io/release/stable.txt)
  curl -fsSLo /tmp/kubectl "https://dl.k8s.io/release/$kv/bin/linux/$GOARCH/kubectl"
  chmod +x /tmp/kubectl
  KUBECTL=/tmp/kubectl
fi
echo "k3d: $("$K3D" version | head -n 1); kubectl: $("$KUBECTL" version --client 2>/dev/null | head -n 1)"

# every overlay renders (the cluster example too: no cluster needed for that)
say "kustomize"
for o in base overlays/k3d overlays/cluster-example turn overlays/k3d-turn overlays/turn-cluster-example; do
  "$KUBECTL" kustomize "$ROOT/cloud/runner/k8s/$o" >"$WORK/rendered.yaml" || { echo "kustomize $o failed"; exit 1; }
  if grep -q '^  namespace:' "$WORK/rendered.yaml"; then fail "$o sets a namespace (the gitops repo sets it)"; fi
  echo "$o: $(grep -c '^kind:' "$WORK/rendered.yaml") objects"
done

# ---- images ---------------------------------------------------------------------------------------------------------
say "images"
for img in $RUN_IMAGES; do
  ref=ghcr.io/anrpg/noema-run-$img:$VERSION
  if ! docker image inspect "$ref" >/dev/null 2>&1 || [ -n "${NOEMA_K3D_REBUILD:-}" ]; then
    if ! docker image inspect "noema-run-$img:dev" >/dev/null 2>&1 || [ -n "${NOEMA_K3D_REBUILD:-}" ]; then
      NOEMA_RUN_NO_BUILD='' NOEMA_RUN_TAG=dev "$ROOT/tools/runner_images_test.sh" "$img" >"$WORK/images-$img.log" 2>&1 \
        || { tail -n 30 "$WORK/images-$img.log"; echo "noema-run-$img does not build or pass its tests"; exit 1; }
    fi
    docker tag "noema-run-$img:dev" "$ref"
  fi
  echo "run image: $ref"
done
# the runner is the noema-api image of this tree (`noema runner`); behind a TLS-intercepting proxy npm gets its CA as a
# build secret (a copy of the Dockerfile with that one mount; the image keeps the stock bundle)
if [ -z "${NOEMA_K3D_API_IMAGE:-}" ]; then
  api_build=(-f "$ROOT/Dockerfile")
  ca=${NOEMA_BUILD_CA:-/root/.ccr/ca-bundle.crt}
  if [ -n "${HTTPS_PROXY:-}" ] && [ -s "$ca" ]; then
    sed 's#^RUN npm ci #RUN --mount=type=secret,id=build-ca,required=false NODE_EXTRA_CA_CERTS=/run/secrets/build-ca npm ci #' \
      "$ROOT/Dockerfile" >"$WORK/api.Dockerfile"
    api_build=(-f "$WORK/api.Dockerfile" --network host --build-arg "HTTPS_PROXY=$HTTPS_PROXY" --secret "id=build-ca,src=$ca")
  fi
  t0=$(date +%s)
  docker build -q "${api_build[@]}" -t ghcr.io/anrpg/noema-api:k3d "$ROOT" >"$WORK/api-build.log" 2>&1 \
    || { tail -n 30 "$WORK/api-build.log"; echo "the noema-api image does not build"; exit 1; }
  echo "api image: ghcr.io/anrpg/noema-api:k3d (built from this tree in $(($(date +%s) - t0)) s)"
else
  docker image inspect "$API_IMAGE" >/dev/null 2>&1 || { echo "no local image $API_IMAGE"; exit 1; }
  docker tag "$API_IMAGE" ghcr.io/anrpg/noema-api:k3d
  echo "api image: $API_IMAGE"
fi
if [ -n "${NOEMA_K3D_GVISOR:-}" ]; then
  gv=/tmp/noema-gvisor-$GVISOR_RELEASE
  if [ ! -x "$gv/runsc" ] || [ ! -x "$gv/containerd-shim-runsc-v1" ] || [ ! -d "$gv/gvisor-bin" ]; then
    mkdir -p "$gv"
    url="https://storage.googleapis.com/gvisor/releases/release/$GVISOR_RELEASE/$ARCH"
    case "$ARCH" in x86_64) want=$GVISOR_SHA512_X86_64 ;; aarch64) want=$GVISOR_SHA512_AARCH64 ;; *) echo "no pinned gVisor for $ARCH"; exit 1 ;; esac
    (cd "$gv" && curl -fsSLO "$url/gvisor.tar.bz2" && echo "$want  gvisor.tar.bz2" | sha512sum -c - >/dev/null \
      && tar xjf gvisor.tar.bz2 runsc containerd-shim-runsc-v1 gvisor-bin && rm -f gvisor.tar.bz2) || { echo "gVisor $GVISOR_RELEASE: download or sha512 failed"; exit 1; }
  fi
  echo "gVisor: $("$gv/runsc" --version | head -n 1)"
fi

# ---- cluster --------------------------------------------------------------------------------------------------------
say "cluster $NAME"
"$K3D" cluster delete "$NAME" >/dev/null 2>&1 || true
trap cleanup EXIT
t0=$(date +%s)
"$K3D" cluster create "$NAME" --no-lb --wait --timeout 180s ${K3S_IMAGE:+--image "$K3S_IMAGE"} \
  --k3s-arg '--disable=traefik,metrics-server@server:0' >"$WORK/k3d.log" 2>&1 || { cat "$WORK/k3d.log"; exit 1; }
"$K3D" kubeconfig write "$NAME" --output "$WORK/kubeconfig" >/dev/null
export KUBECONFIG=$WORK/kubeconfig
NODE=k3d-$NAME-server-0
echo "up in $(($(date +%s) - t0)) s ($("$KUBECTL" get nodes -o jsonpath='{.items[0].status.nodeInfo.kubeletVersion} {.items[0].status.nodeInfo.containerRuntimeVersion}'))"

# The kubelet gives every pod sandbox oom_score_adj -998, which needs CAP_SYS_RESOURCE. A machine whose root lacks it
# (a microVM sandbox, for one) fails every pod with "runc create failed: ... can't get final child's PID from pipe";
# containerd's restrict_oom_score_adj (as for rootless k3s) clamps the value instead. Only applied when needed.
# NOEMA_K3D_GVISOR=1 adds the runtime handler runsc (io.containerd.runsc.v1: runsc, its sidecars gvisor-bin/ and the
# shim in /usr/local/bin). Both go into config.toml.tmpl, which k3s takes instead of its own config (containerd 1.7's
# version 2 or containerd 2's version 3, whichever the node has), and k3s is restarted once.
ctd=/var/lib/rancher/k3s/agent/etc/containerd
docker exec "$NODE" cat "$ctd/config.toml" >"$WORK/config.toml"
if grep -q "^\[plugins\.'io\.containerd\.cri\.v1\.runtime'\]" "$WORK/config.toml"; then
  cri="plugins.'io.containerd.cri.v1.runtime'"; q="'"
else
  cri='plugins."io.containerd.grpc.v1.cri"'; q='"'
fi
cri_re=$(printf '%s' "$cri" | sed 's/[].[]/\\&/g')
SYS_RESOURCE=1
tmpl_edits=()
if ! docker exec "$NODE" sh -c 'echo -1 >/proc/self/oom_score_adj' 2>/dev/null; then
  SYS_RESOURCE=
  echo "no CAP_SYS_RESOURCE here: containerd restrict_oom_score_adj = true"
  tmpl_edits+=(-e "/^\[$cri_re\]\$/a\\  restrict_oom_score_adj = true")
fi
if [ -n "${NOEMA_K3D_GVISOR:-}" ]; then
  docker exec "$NODE" mkdir -p /usr/local/bin
  docker cp "$gv/runsc" "$NODE:/usr/local/bin/runsc"
  docker cp "$gv/gvisor-bin" "$NODE:/usr/local/bin/gvisor-bin"
  # NOEMA_K3D_GVISOR_SHIM: another containerd-shim-runsc-v1 (an experiment; the release's by default)
  docker cp "${NOEMA_K3D_GVISOR_SHIM:-$gv/containerd-shim-runsc-v1}" "$NODE:/usr/local/bin/containerd-shim-runsc-v1"
  docker exec "$NODE" chmod 0755 /usr/local/bin/runsc /usr/local/bin/containerd-shim-runsc-v1
  echo "gVisor: runsc, its sidecars and its containerd shim in the node, runtime handler runsc"
fi
if [ ${#tmpl_edits[@]} -gt 0 ] || [ -n "${NOEMA_K3D_GVISOR:-}" ]; then
  if [ ${#tmpl_edits[@]} -gt 0 ]; then sed "${tmpl_edits[@]}" "$WORK/config.toml" >"$WORK/config.toml.tmpl"; else cp "$WORK/config.toml" "$WORK/config.toml.tmpl"; fi
  if [ -n "${NOEMA_K3D_GVISOR:-}" ]; then
    printf '\n[%s.containerd.runtimes.runsc]\n  runtime_type = %sio.containerd.runsc.v1%s\n' "$cri" "$q" "$q" >>"$WORK/config.toml.tmpl"
  fi
  docker cp "$WORK/config.toml.tmpl" "$NODE:$ctd/config.toml.tmpl"
  docker restart "$NODE" >/dev/null
  sleep 5
  for _ in $(seq 1 60); do
    grep -q ' Ready ' <<<"$("$KUBECTL" get nodes 2>/dev/null)" && break
    sleep 2
  done
  if [ ${#tmpl_edits[@]} -gt 0 ]; then
    docker exec "$NODE" grep -q restrict_oom_score_adj "$ctd/config.toml" || fail "restrict_oom_score_adj is not in the node's containerd config"
  fi
fi
# the system pods exist (their images are imported below)
for _ in $(seq 1 60); do
  grep -q coredns <<<"$("$KUBECTL" -n kube-system get pods -o name 2>/dev/null)" && break
  sleep 1
done

# images into the node's containerd (k8s.io); one platform, since docker save of a multi-platform index refers to
# blobs the host never pulled. "k3d image import" is not used: with Docker's containerd image store it imports nothing.
import_images() {
  docker save --platform "linux/$GOARCH" "$@" | docker exec -i "$NODE" ctr -n k8s.io images import - >/dev/null
}
pause=$(grep -oE 'rancher/mirrored-pause:[0-9.]+' "$WORK/config.toml" | head -n 1)
sys_images="${pause:-rancher/mirrored-pause:3.6} $("$KUBECTL" get pods -A -o jsonpath='{range .items[*]}{.spec.containers[*].image}{"\n"}{end}' | sort -u | tr '\n' ' ')"
for i in $sys_images; do docker image inspect "$i" >/dev/null 2>&1 || docker pull -q "$i" >/dev/null; done
# shellcheck disable=SC2086 # a list of image names
import_images $sys_images
for img in $RUN_IMAGES; do import_images "ghcr.io/anrpg/noema-run-$img:$VERSION"; done
docker image inspect "$COTURN" >/dev/null 2>&1 || docker pull -q "$COTURN" >/dev/null
docker tag "$COTURN" coturn/coturn:4.19.2
import_images coturn/coturn:4.19.2
import_images ghcr.io/anrpg/noema-api:k3d
docker exec "$NODE" crictl images | sed 's/^/  /'

# ---- the runner's objects -------------------------------------------------------------------------------------------
say "apply overlays/k3d in $NS"
"$KUBECTL" create namespace "$NS" >/dev/null
# Pod Security "restricted", the labels of the runner's own namespace (components/own-namespace): every pod of the test
# (the runner, coturn, the runs, the workspace, the desktop, the hand-made ones) must pass its admission
mapfile -t pss < <(grep -oE 'pod-security\.kubernetes\.io/[a-z-]+: [a-z0-9.]+' "$ROOT/cloud/runner/k8s/components/own-namespace/namespace.yaml" | sed 's/: /=/')
[ "${#pss[@]}" -ge 2 ] || fail "no Pod Security labels in components/own-namespace"
"$KUBECTL" label namespace "$NS" "${pss[@]}" >/dev/null
SECRET=$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')
"$KUBECTL" -n "$NS" create secret generic noema-runner --from-literal=NOEMA_RUNNER_SECRET="$SECRET" >/dev/null
TURN_SECRET=$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')
"$KUBECTL" create namespace "$TURN_NS" >/dev/null
"$KUBECTL" label namespace "$TURN_NS" "${pss[@]}" >/dev/null
"$KUBECTL" -n "$TURN_NS" create secret generic noema-turn --from-literal=static-auth-secret="$TURN_SECRET" >/dev/null
"$KUBECTL" -n "$NS" apply -k "$ROOT/cloud/runner/k8s/overlays/k3d"
"$KUBECTL" -n "$TURN_NS" apply -k "$ROOT/cloud/runner/k8s/overlays/k3d-turn"
# the runner's account may do what the runner needs, and no more
for check in "create pods" "delete pods" "create configmaps" "patch configmaps" "get pods/log" "create pods/exec" "watch pods" "create pods/attach"; do
  # shellcheck disable=SC2086 # verb and resource
  r=$("$KUBECTL" -n "$NS" auth can-i $check --as="system:serviceaccount:$NS:noema-runner")
  [ "$r" = yes ] || fail "noema-runner cannot $check"
done
for check in "create secrets" "get secrets" "create deployments" "patch pods" "create pods --namespace=default" \
  "create pods/exec --namespace=$TURN_NS" "get pods --namespace=$TURN_NS" "get secrets --namespace=$TURN_NS"; do
  # shellcheck disable=SC2086
  r=$("$KUBECTL" -n "$NS" auth can-i $check --as="system:serviceaccount:$NS:noema-runner" || true)
  [ "$r" = no ] || fail "noema-runner may $check"
done
echo "RBAC: as designed"
# the TURN server: its init container renders the configuration with the secret (a file, never an argument)
if "$KUBECTL" -n "$TURN_NS" rollout status deployment/noema-turn --timeout=120s >/dev/null; then
  cmd=$("$KUBECTL" -n "$TURN_NS" exec deployment/noema-turn -c coturn -- sh -c 'tr "\000" " " </proc/1/cmdline; echo; stat -c "%a %U" /run/coturn/turnserver.conf')
  if grep -q "$TURN_SECRET" <<<"$cmd" || ! grep -q '^600 nobody$' <<<"$cmd"; then fail "coturn's secret or configuration is exposed: $cmd"; fi
  echo "TURN: ready under Pod Security restricted; command line: $(head -n 1 <<<"$cmd")"
else
  "$KUBECTL" -n "$TURN_NS" get pods -l app=noema-turn -o wide || true
  "$KUBECTL" -n "$TURN_NS" logs deployment/noema-turn --all-containers --tail=20 2>/dev/null | sed 's/^/  | /' || true
  fail "noema-turn is not ready"
fi

# ---- a run made by hand ---------------------------------------------------------------------------------------------
# run_pod <id> <dir with main.go, .stdin, .args> [run-label]: the ConfigMap and pod the runner's kubernetes adapter makes;
# run-label "none" leaves out the label noema.run/id (then the NetworkPolicy "runs" does not select the pod)
run_pod() {
  local id=$1 dir=$2 run_label="noema.run/id: \"$1\""
  [ "${3:-}" = none ] && run_label="noema.test/control: \"$1\""
  "$KUBECTL" -n "$NS" create configmap "noema-run-$id" --from-file="$dir" --dry-run=client -o yaml \
    | "$KUBECTL" label --local -f - -o yaml app.kubernetes.io/part-of=noema-runner "noema.run/id=$id" \
    | "$KUBECTL" -n "$NS" apply -f - >/dev/null
  "$KUBECTL" -n "$NS" apply -f - >/dev/null <<EOF
apiVersion: v1
kind: Pod
metadata:
  name: noema-run-$id
  labels:
    app.kubernetes.io/part-of: noema-runner
    $run_label
spec:
  restartPolicy: Never
  activeDeadlineSeconds: 60
  automountServiceAccountToken: false
  enableServiceLinks: false
  securityContext:
    runAsNonRoot: true
    runAsUser: 65532
    runAsGroup: 65532
    fsGroup: 65532
    seccompProfile:
      type: RuntimeDefault
  containers:
    - name: run
      image: $RUN_IMAGE
      imagePullPolicy: Never
      securityContext:
        allowPrivilegeEscalation: false
        readOnlyRootFilesystem: true
        capabilities:
          drop: [ALL]
      resources:
        requests: { cpu: "1", memory: 256Mi, ephemeral-storage: 128Mi }
        limits: { cpu: "1", memory: 256Mi, ephemeral-storage: 128Mi }
      volumeMounts:
        - { name: in, mountPath: /in, readOnly: true }
        - { name: work, mountPath: /work }
        - { name: tmp, mountPath: /tmp }
  volumes:
    - name: in
      configMap:
        name: noema-run-$id
        defaultMode: 0444
    - name: work
      emptyDir: { sizeLimit: 64Mi }
    - name: tmp
      emptyDir: { sizeLimit: 64Mi }
EOF
  local phase=
  for _ in $(seq 1 90); do
    phase=$("$KUBECTL" -n "$NS" get pod "noema-run-$id" -o jsonpath='{.status.phase}')
    case $phase in Succeeded|Failed) break ;; esac
    sleep 1
  done
  echo "pod noema-run-$id: $phase"
  "$KUBECTL" -n "$NS" logs "noema-run-$id" >"$WORK/$id.log" || true
  "$KUBECTL" -n "$NS" delete pod "noema-run-$id" --wait=false >/dev/null
  "$KUBECTL" -n "$NS" delete configmap "noema-run-$id" >/dev/null
}

say "run pod: hello (stdin, args)"
mkdir -p "$WORK/hello"
cat >"$WORK/hello/main.go" <<'EOF'
package main

import (
	"bufio"
	"fmt"
	"os"
)

func main() {
	fmt.Println("hello from k3d", os.Args[1:])
	s := bufio.NewScanner(os.Stdin)
	for s.Scan() {
		fmt.Println("stdin:", s.Text())
	}
}
EOF
printf 'line one\n' >"$WORK/hello/.stdin"
printf '["a b","c"]' >"$WORK/hello/.args"
t0=$(date +%s%N)
run_pod hello "$WORK/hello"
echo "pod created to log read: $((($(date +%s%N) - t0) / 1000000)) ms"
sed 's/^/  | /' "$WORK/hello.log"
last=$(tail -n 1 "$WORK/hello.log")
if grep -Eq '^NOEMA-RESULT \{"phase":"run","exitCode":0,"compileMs":[0-9]+,"runMs":[0-9]+\}$' <<<"$last"; then
  echo "NOEMA-RESULT: ok"
else
  fail "the last log line is not a successful NOEMA-RESULT: $last"
fi
grep -qx 'hello from k3d \[a b c\]' "$WORK/hello.log" || fail "stdout of the run is not as expected"
grep -qx 'stdin: line one' "$WORK/hello.log" || fail "stdin did not reach the program"

say "run pod: the network is closed (NetworkPolicy noema-runner-runs)"
mkdir -p "$WORK/net"
cat >"$WORK/net/main.go" <<'EOF'
package main

import (
	"fmt"
	"net"
	"os"
	"time"
)

// the Kubernetes API (its service address is in the environment of every pod) and a public address, at once and 5 s
// later (a CNI may program a new pod's policy only after the pod started)
func main() {
	targets := []string{net.JoinHostPort(os.Getenv("KUBERNETES_SERVICE_HOST"), os.Getenv("KUBERNETES_SERVICE_PORT")), "1.1.1.1:443"}
	for _, round := range []string{"t0", "t5"} {
		if round == "t5" {
			time.Sleep(5 * time.Second)
		}
		for _, t := range targets {
			c, err := net.DialTimeout("tcp", t, 2*time.Second)
			if err == nil {
				c.Close()
				fmt.Println(round, "open", t)
			} else {
				fmt.Println(round, "closed", t)
			}
		}
	}
}
EOF
run_pod net "$WORK/net"
sed 's/^/  | /' "$WORK/net.log"
grep -q '^t5 ' "$WORK/net.log" || fail "the network check did not run"
if grep -q '^t5 open ' "$WORK/net.log"; then fail "a run pod reached the network"; fi
if grep -q '^t0 open ' "$WORK/net.log"; then
  echo "WARNING: at its start the run pod reached the network: this CNI applied the policy only after the pod started"
fi
# the control: the same pod without the label noema.run/id reaches the Kubernetes API, so "closed" above is the policy
run_pod control "$WORK/net" none
sed 's/^/  | /' "$WORK/control.log"
if grep -q "^t5 open $("$KUBECTL" get svc kubernetes -n default -o jsonpath='{.spec.clusterIP}')" "$WORK/control.log"; then
  echo "control: without the policy the Kubernetes API is open, with it closed: the policy holds"
else
  echo "control: the Kubernetes API is closed even without the policy: the check above proves nothing here"
fi

# ---- the runner Deployment and the end-to-end test ------------------------------------------------------------------
# e2e <runtime class>: the runner ready with NOEMA_RUNNER_RUNTIME_CLASS=<class>, then tests/runner_k3d.js against it
e2e() {
  local class=$1
  say "runner Deployment (NOEMA_RUNNER_RUNTIME_CLASS=${class:-none}) and tests/runner_k3d.js"
  "$KUBECTL" -n "$NS" set env deployment/noema-runner NOEMA_RUNNER_RUNTIME_CLASS="$class" >/dev/null
  if ! "$KUBECTL" -n "$NS" rollout status deployment/noema-runner --timeout=120s; then
    "$KUBECTL" -n "$NS" get pods -l app=noema-runner -o wide || true
    "$KUBECTL" -n "$NS" logs deployment/noema-runner --tail=30 2>/dev/null | sed 's/^/  | /' || true
    fail "noema-runner is not ready"
    return
  fi
  KUBECONFIG=$KUBECONFIG KUBECTL=$KUBECTL NOEMA_K3D_NS=$NS NOEMA_RUNNER_SECRET=$SECRET NOEMA_K3D_RUNTIME_CLASS=$class \
    node "$ROOT/tests/runner_k3d.js" || fail "tests/runner_k3d.js (runtime class ${class:-none})"
  echo "  runner log (last lines):"
  "$KUBECTL" -n "$NS" logs deployment/noema-runner --tail=12 2>/dev/null | sed 's/^/  | /' || true
}
e2e ""

# ---- phase 5: a Blender desktop with its starting file -------------------------------------------------------------
# blender_desktop: through a port-forward, signed as the API signs (the runner's HTTP adapter of this tree): open a
# Blender desktop that announces one upload, upload the starter .blend (pods/exec, its bytes on stdin), probe it, close
blender_desktop() {
  say "a Blender desktop: open, upload over pods/exec stdin, probe, close"
  cat >"$WORK/blender.mjs" <<'NODE'
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const ROOT = process.env.NOEMA_ROOT, kubectl = process.env.KUBECTL, ns = process.env.NOEMA_K3D_NS;
const { workspacesHttp } = await import(`${ROOT}/src/adapters/runner-http/workspaces-http.ts`);
const { ownerKey } = await import(`${ROOT}/src/contracts/workspaces.ts`);
let fails = 0;
const ok = (c, m) => { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) fails++; };
const pf = spawn(kubectl, ['-n', ns, 'port-forward', 'svc/noema-runner', ':8080'], { stdio: ['ignore', 'pipe', 'pipe'] });
let out = '';
pf.stdout.on('data', b => { out += b; });
pf.stderr.on('data', b => { out += b; });
let port = 0;
for (let i = 0; i < 200 && !port; i++) {
  await new Promise(r => setTimeout(r, 100));
  port = Number(/Forwarding from 127\.0\.0\.1:(\d+)/.exec(out)?.[1] || 0);
}
try {
  if (!port) throw new Error('kubectl port-forward did not start: ' + out);
  const ws = workspacesHttp({ url: `http://127.0.0.1:${port}`, secret: process.env.NOEMA_RUNNER_SECRET, now: Date.now });
  const owner = ownerKey('k3d-learner');
  const bytes = readFileSync(`${ROOT}/tests/fixtures/blender/starter-mug.blend`);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  let t0 = Date.now();
  const o = await ws.open({ owner, activity: 'blender-first-mug', image: 'blender', open: 'mug.blend', uploads: 1, streams: ['kasmvnc'] });
  ok(o.ok, 'open a Blender desktop: ' + (o.ok ? `${Date.now() - t0} ms (the image imported, nothing pulled)` : `${o.error.code} ${o.error.message}`));
  if (!o.ok) throw new Error('no desktop');
  const id = o.value.id;
  const pods = JSON.parse(spawnSync(kubectl, ['-n', ns, 'get', 'pods', '-o', 'json'], { encoding: 'utf8' }).stdout || '{"items":[]}').items;
  const pod = pods.find(p => JSON.stringify(p.metadata.labels || {}).includes(id) || p.metadata.name.includes(id));
  const lim = pod?.spec?.containers?.[0]?.resources?.limits || {};
  ok(['3', '3000m'].includes(lim.cpu) && ['4Gi', '4096Mi'].includes(lim.memory), `the pod ${pod?.metadata?.name}: limits ${JSON.stringify(lim)}`);
  t0 = Date.now();
  const up = await ws.upload(id, owner, { path: 'mug.blend', sha256, bytes });
  ok(up.ok, `PUT the starter (${bytes.length} bytes) over pods/exec stdin: ` + (up.ok ? `${Date.now() - t0} ms` : `${up.error.code} ${up.error.message}`));
  const bad = await ws.upload(id, owner, { path: 'other.blend', sha256: 'c'.repeat(64), bytes });
  ok(!bad.ok && bad.error.code === 'input.invalid', 'a wrong sha256 is refused: ' + (bad.ok ? 'accepted' : bad.error.code));
  t0 = Date.now();
  const p = await ws.probe(id, owner, { targets: { targets: ['mug.blend'] } });
  const f = p.ok ? p.value.files.find(x => x.path === 'mug.blend') : null;
  ok(!!f && f.sha256 === sha256 && p.value.blender?.main === 'mug.blend' && p.value.blender.files?.[0]?.ok === true,
    'the probes: mug.blend arrived whole and Blender reads it: ' + (p.ok ? `${Date.now() - t0} ms` : `${p.error.code} ${p.error.message}`));
  ok(p.ok && !p.value.files.some(x => x.path === 'other.blend'), 'nothing is left of the refused upload');
  // a large file (30 MB, under the 32 MB cap) through pods/exec's flow control
  const big = (await import('node:crypto')).randomBytes(30 * 1024 * 1024);
  t0 = Date.now();
  const upBig = await ws.upload(id, owner, { path: 'textures/big.png', sha256: createHash('sha256').update(big).digest('hex'), bytes: big });
  ok(upBig.ok, 'PUT a 30 MB file: ' + (upBig.ok ? `${Date.now() - t0} ms` : `${upBig.error.code} ${upBig.error.message}`));
  await ws.close(id, owner);
} catch (e) {
  ok(false, String((e && e.stack) || e));
} finally {
  pf.kill();
}
process.exit(fails ? 1 : 0);
NODE
  NOEMA_ROOT=$ROOT KUBECONFIG=$KUBECONFIG KUBECTL=$KUBECTL NOEMA_K3D_NS=$NS NOEMA_RUNNER_SECRET=$SECRET \
    node --experimental-strip-types --no-warnings "$WORK/blender.mjs" || fail "the Blender desktop on k3d"
}
blender_desktop

if [ -n "${NOEMA_K3D_GVISOR:-}" ] && [ -z "$SYS_RESOURCE" ] && [ -z "${NOEMA_K3D_GVISOR_SHIM:-}" ]; then
  # pkg/shim/v1/manager.go of gVisor: sys.SetOOMScore(shim, -999) unconditionally, and containerd's SetOOMScore forgives
  # EACCES only to a non-root or user-namespaced caller; no containerd option (restrict_oom_score_adj is runc's) avoids it
  say "gVisor: skipped"
  echo "this machine's root lacks CAP_SYS_RESOURCE: gVisor's containerd shim sets its own oom_score_adj to -999 and fails"
  echo "every pod (\"failed to set OOM Score on shim: ... permission denied\"). A host whose root has it (a CI runner) runs it."
elif [ -n "${NOEMA_K3D_GVISOR:-}" ]; then
  say "gVisor: RuntimeClass gvisor (handler runsc)"
  "$KUBECTL" apply -f - <<'EOF'
apiVersion: node.k8s.io/v1
kind: RuntimeClass
metadata:
  name: gvisor
handler: runsc
EOF
  e2e gvisor
fi

echo
if [ "$FAILED" = 0 ]; then echo "k3d: all checks passed"; else echo "k3d: some checks FAILED"; fi
exit "$FAILED"
