#!/usr/bin/env bash
# The runner's Kubernetes side on a throw-away k3d cluster (cloud/runner/README.md):
#   1. a k3d cluster (k3s in Docker; k3d from PATH, /tmp/k3d, or downloaded: v5.8.3)
#   2. the images imported into it: noema-run-go (built if missing) as ghcr.io/anrpg/noema-run-go:<VERSION>, and the
#      noema-api image as ghcr.io/anrpg/noema-api:k3d when there is one (NOEMA_K3D_API_IMAGE names another local image)
#   3. kubectl apply -k cloud/runner/k8s/overlays/k3d in namespace noema-runner-test (+ the Secret noema-runner)
#   4. a run pod made by hand the way the runner makes one (ConfigMap at /in, the same pod spec), its log, the
#      NOEMA-RESULT line; a second run pod that tries the network and must find it closed (NetworkPolicy "runs")
#   5. the runner Deployment's state (it needs `noema runner` in the noema-api image; NOEMA_K3D_REQUIRE_RUNNER=1 fails
#      the script when it is not ready)
#   6. the cluster deleted (NOEMA_K3D_KEEP=1 keeps it; then KUBECONFIG=$WORK/kubeconfig)
# System images are imported from the host's Docker too (pause, coredns, local-path): the cluster pulls nothing.
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
NAME=${NOEMA_K3D_CLUSTER:-noema-runner-test}
NS=noema-runner-test
VERSION=$(tr -d ' \n' <"$ROOT/cloud/runner/images/VERSION")
RUN_IMAGE=ghcr.io/anrpg/noema-run-go:$VERSION
API_IMAGE=${NOEMA_K3D_API_IMAGE:-ghcr.io/anrpg/noema-api:k3d}
K3D_VERSION=v5.8.3
WORK=$(mktemp -d /tmp/noema-k3d.XXXXXX)
ARCH=$(uname -m)
case $ARCH in x86_64) GOARCH=amd64 ;; aarch64|arm64) GOARCH=arm64 ;; *) GOARCH=$ARCH ;; esac

say() { printf '\n== %s\n' "$*"; }
FAILED=0
fail() { echo "FAIL: $*"; FAILED=1; }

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
for o in base overlays/k3d overlays/cluster-example; do
  "$KUBECTL" kustomize "$ROOT/cloud/runner/k8s/$o" >"$WORK/rendered.yaml" || { echo "kustomize $o failed"; exit 1; }
  if grep -q '^  namespace:' "$WORK/rendered.yaml"; then fail "$o sets a namespace (the gitops repo sets it)"; fi
  echo "$o: $(grep -c '^kind:' "$WORK/rendered.yaml") objects"
done

# ---- images ---------------------------------------------------------------------------------------------------------
say "images"
if ! docker image inspect "$RUN_IMAGE" >/dev/null 2>&1; then
  if ! docker image inspect noema-run-go:dev >/dev/null 2>&1; then
    NOEMA_RUN_NO_BUILD= "$ROOT/tools/runner_images_test.sh" go >/dev/null || { echo "noema-run-go does not build or pass its tests"; exit 1; }
  fi
  docker tag noema-run-go:dev "$RUN_IMAGE"
fi
echo "run image: $RUN_IMAGE"
HAVE_API=
if docker image inspect "$API_IMAGE" >/dev/null 2>&1; then
  HAVE_API=1
  [ "$API_IMAGE" = ghcr.io/anrpg/noema-api:k3d ] || docker tag "$API_IMAGE" ghcr.io/anrpg/noema-api:k3d
  echo "api image: $API_IMAGE"
else
  echo "no local $API_IMAGE: the runner Deployment is applied but cannot start (docker build -t $API_IMAGE . first)"
fi

# ---- cluster --------------------------------------------------------------------------------------------------------
say "cluster $NAME"
"$K3D" cluster delete "$NAME" >/dev/null 2>&1 || true
trap cleanup EXIT
t0=$(date +%s)
"$K3D" cluster create "$NAME" --no-lb --wait --timeout 180s \
  --k3s-arg '--disable=traefik,metrics-server@server:0' >"$WORK/k3d.log" 2>&1 || { cat "$WORK/k3d.log"; exit 1; }
"$K3D" kubeconfig write "$NAME" --output "$WORK/kubeconfig" >/dev/null
export KUBECONFIG=$WORK/kubeconfig
NODE=k3d-$NAME-server-0
echo "up in $(($(date +%s) - t0)) s"

# The kubelet gives every pod sandbox oom_score_adj -998, which needs CAP_SYS_RESOURCE. A machine whose root lacks it
# (a microVM sandbox, for one) fails every pod with "runc create failed: ... can't get final child's PID from pipe";
# containerd's restrict_oom_score_adj (as for rootless k3s) clamps the value instead. Only applied when needed.
if ! docker exec "$NODE" sh -c 'echo -1 >/proc/self/oom_score_adj' 2>/dev/null; then
  echo "no CAP_SYS_RESOURCE here: containerd restrict_oom_score_adj = true, k3s restarted"
  docker exec "$NODE" sh -c 'c=/var/lib/rancher/k3s/agent/etc/containerd; sed "/^\[plugins.\"io.containerd.grpc.v1.cri\"\]\$/a\  restrict_oom_score_adj = true" $c/config.toml >$c/config.toml.tmpl && grep -q restrict_oom_score_adj $c/config.toml.tmpl'
  docker restart "$NODE" >/dev/null
  for _ in $(seq 1 60); do
    "$KUBECTL" get nodes 2>/dev/null | grep -q ' Ready ' && break
    sleep 2
  done
fi
# the system pods exist (their images are imported below)
for _ in $(seq 1 60); do
  "$KUBECTL" -n kube-system get pods -o name 2>/dev/null | grep -q coredns && break
  sleep 1
done

# images into the node's containerd (k8s.io); one platform, since docker save of a multi-platform index refers to
# blobs the host never pulled. "k3d image import" is not used: with Docker's containerd image store it imports nothing.
import_images() {
  docker save --platform "linux/$GOARCH" "$@" | docker exec -i "$NODE" ctr -n k8s.io images import - >/dev/null
}
sys_images="rancher/mirrored-pause:3.6 $("$KUBECTL" get pods -A -o jsonpath='{range .items[*]}{.spec.containers[*].image}{"\n"}{end}' | sort -u | tr '\n' ' ')"
for i in $sys_images; do docker image inspect "$i" >/dev/null 2>&1 || docker pull -q "$i" >/dev/null; done
# shellcheck disable=SC2086 # a list of image names
import_images $sys_images
import_images "$RUN_IMAGE"
[ -n "$HAVE_API" ] && import_images ghcr.io/anrpg/noema-api:k3d
docker exec "$NODE" crictl images | sed 's/^/  /'

# ---- the runner's objects -------------------------------------------------------------------------------------------
say "apply overlays/k3d in $NS"
"$KUBECTL" create namespace "$NS" >/dev/null
"$KUBECTL" -n "$NS" create secret generic noema-runner --from-literal=NOEMA_RUNNER_SECRET="$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')" >/dev/null
"$KUBECTL" -n "$NS" apply -k "$ROOT/cloud/runner/k8s/overlays/k3d"
# the runner's account may do what the runner needs, and no more
for check in "create pods" "delete pods" "create configmaps" "get pods/log" "create pods/exec" "watch pods" "create pods/attach"; do
  # shellcheck disable=SC2086 # verb and resource
  r=$("$KUBECTL" -n "$NS" auth can-i $check --as="system:serviceaccount:$NS:noema-runner")
  [ "$r" = yes ] || fail "noema-runner cannot $check"
done
for check in "create secrets" "get secrets" "create deployments" "patch pods" "create pods --namespace=default"; do
  # shellcheck disable=SC2086
  r=$("$KUBECTL" -n "$NS" auth can-i $check --as="system:serviceaccount:$NS:noema-runner" || true)
  [ "$r" = no ] || fail "noema-runner may $check"
done
echo "RBAC: as designed"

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
if printf '%s' "$last" | grep -Eq '^NOEMA-RESULT \{"phase":"run","exitCode":0,"compileMs":[0-9]+,"runMs":[0-9]+\}$'; then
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

# ---- the runner Deployment ------------------------------------------------------------------------------------------
say "runner Deployment"
if [ -n "$HAVE_API" ] && "$KUBECTL" -n "$NS" rollout status deployment/noema-runner --timeout=90s; then
  echo "noema-runner is ready"
else
  "$KUBECTL" -n "$NS" get pods -l app=noema-runner -o wide || true
  "$KUBECTL" -n "$NS" logs deployment/noema-runner --tail=20 2>/dev/null | sed 's/^/  | /' || true
  if [ -n "${NOEMA_K3D_REQUIRE_RUNNER:-}" ]; then fail "noema-runner is not ready"; else echo "noema-runner is not ready (not required: NOEMA_K3D_REQUIRE_RUNNER=1 makes it so)"; fi
fi

echo
if [ "$FAILED" = 0 ]; then echo "k3d: all checks passed"; else echo "k3d: some checks FAILED"; fi
exit "$FAILED"
