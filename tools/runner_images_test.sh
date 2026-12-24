#!/usr/bin/env bash
# Build the noema-run-<lang> images (cloud/runner/images) and run each under gVisor the way the runner does: no network,
# read-only root filesystem, user 65532, no capabilities, the job read-only at /in, tmpfs /work and /tmp.
#
#   tools/runner_images_test.sh                 # all images: go rust java c-cpp ruby php bash r workspace desktop
#   tools/runner_images_test.sh go java         # some
#   NOEMA_RUN_RUNTIME=runc tools/runner_images_test.sh    # without gVisor (a machine without runsc)
#   NOEMA_RUN_NO_BUILD=1 tools/runner_images_test.sh      # test images that are already built
#
# Cases per language: hello world, stdin echo, a compile error (phase compile; for ruby, php, bash and r, which have no
# compile step, a syntax error: phase run, non-zero), a runtime error (exit code 7), args
# (a JSON array, quoting and UTF-8); for go also a refused .args and a /in laid out like a Kubernetes ConfigMap volume.
# The workspace image (a terminal workspace, not noema-run) is started as the runner starts a workspace (its keep-alive
# entry; tmpfs /home/learner owned by 65532) and checked with docker exec: bash, git (init, commit, log), a non-root home
# that is writable, a read-only root, no curl or wget, no network.
# The desktop image (a streamed program, phase 4c; its build context is its own folder) is started as the runner starts a
# desktop (its main process noema-desktop, NetworkMode none with the loopback, 2 CPUs, 2 GB, /dev/shm 256 MB) and checked
# with docker exec: the ready file within 60 s, KasmVNC's RFB greeting through its WebSocket on 127.0.0.1:6901 (the runner's
# tunnel goes there), Selkies' signalling port 8080 answering, user 65532, a read-only root, no network (review R3).
# Behind a TLS-intercepting proxy (HTTPS_PROXY set and NOEMA_BUILD_CA a CA bundle, default /root/.ccr/ca-bundle.crt
# when it exists) the builds that download packages get --network host, the proxy and the CA as a build secret.
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
CTX=$ROOT/cloud/runner/images
TAG=${NOEMA_RUN_TAG:-dev}
RUNTIME=${NOEMA_RUN_RUNTIME:-runsc}
IMAGES=${*:-go rust java c-cpp ruby php bash r workspace desktop}
WORKDIR=$(mktemp -d /tmp/noema-run-test.XXXXXX)
trap 'rm -rf "$WORKDIR"' EXIT

ms() { echo $(($(date +%s%N) / 1000000)); }

# ---- docker ---------------------------------------------------------------------------------------------------------
if ! docker ps >/dev/null 2>&1; then
  echo "docker does not answer: starting dockerd"
  # shellcheck disable=SC2024 # the log is ours to write
  (sudo -n dockerd >/tmp/dockerd.log 2>&1 &)
  for _ in $(seq 1 30); do docker ps >/dev/null 2>&1 && break; sleep 1; done
  docker ps >/dev/null 2>&1 || { echo "dockerd did not start (see /tmp/dockerd.log)"; exit 1; }
fi
if [ "$RUNTIME" != runc ] && ! grep -q "\"$RUNTIME\"" <<<"$(docker info --format '{{json .Runtimes}}')"; then
  echo "docker has no runtime $RUNTIME (docker info: Runtimes); NOEMA_RUN_RUNTIME=runc runs without gVisor"; exit 1
fi

# ---- build ----------------------------------------------------------------------------------------------------------
declare -A BUILD_MS
build_args=()
ca=${NOEMA_BUILD_CA:-/root/.ccr/ca-bundle.crt}
if [ -n "${HTTPS_PROXY:-}" ] && [ -s "$ca" ]; then
  build_args=(--network host --build-arg "HTTPS_PROXY=$HTTPS_PROXY" --secret "id=build-ca,src=$ca")
fi
if [ -z "${NOEMA_RUN_NO_BUILD:-}" ]; then
  for img in $IMAGES; do
    echo "== build noema-run-$img:$TAG"
    t0=$(ms)
    # the desktop's context is its own folder (its files: noema-desktop, openbox-rc.xml); the others share images/
    ctx=$CTX; [ "$img" = desktop ] && ctx=$CTX/desktop
    docker build -q "${build_args[@]}" -t "noema-run-$img:$TAG" -f "$CTX/$img/Dockerfile" "$ctx" >/dev/null
    BUILD_MS[$img]=$(($(ms) - t0))
    echo "   ${BUILD_MS[$img]} ms"
  done
fi

# ---- the cases ------------------------------------------------------------------------------------------------------
# src <lang> <case>: the program of a case on stdout; main file name in MAIN
# shellcheck disable=SC2016 # the programs' own $ (Ruby, PHP, bash), not this shell's
src() {
  case $1 in
    go)
      MAIN=main.go
      case $2 in
        hello) printf 'package main\n\nimport "fmt"\n\nfunc main() { fmt.Println("hello, noema") }\n' ;;
        stdin) printf 'package main\n\nimport (\n\t"bufio"\n\t"fmt"\n\t"os"\n)\n\nfunc main() {\n\ts := bufio.NewScanner(os.Stdin)\n\tfor s.Scan() {\n\t\tfmt.Println(s.Text())\n\t}\n}\n' ;;
        compile) printf 'package main\n\nfunc main() { x := 1 }\n' ;;
        runtime) printf 'package main\n\nimport (\n\t"fmt"\n\t"os"\n)\n\nfunc main() {\n\tfmt.Fprintln(os.Stderr, "boom")\n\tos.Exit(7)\n}\n' ;;
        args) printf 'package main\n\nimport (\n\t"fmt"\n\t"os"\n)\n\nfunc main() {\n\tfor _, a := range os.Args[1:] {\n\t\tfmt.Printf("[%%s]\\n", a)\n\t}\n}\n' ;;
      esac ;;
    rust)
      MAIN=main.rs
      case $2 in
        hello) printf 'fn main() {\n    println!("hello, noema");\n}\n' ;;
        stdin) printf 'use std::io::{self, BufRead};\n\nfn main() {\n    for line in io::stdin().lock().lines() {\n        println!("{}", line.unwrap());\n    }\n}\n' ;;
        compile) printf 'fn main() {\n    let x: i32 = "s";\n}\n' ;;
        runtime) printf 'fn main() {\n    eprintln!("boom");\n    std::process::exit(7);\n}\n' ;;
        args) printf 'fn main() {\n    for a in std::env::args().skip(1) {\n        println!("[{}]", a);\n    }\n}\n' ;;
      esac ;;
    java)
      MAIN=Main.java
      case $2 in
        hello) printf 'public class Main {\n    public static void main(String[] args) {\n        System.out.println("hello, noema");\n    }\n}\n' ;;
        stdin) printf 'import java.io.*;\n\npublic class Main {\n    public static void main(String[] args) throws IOException {\n        BufferedReader r = new BufferedReader(new InputStreamReader(System.in));\n        for (String l; (l = r.readLine()) != null; ) System.out.println(l);\n    }\n}\n' ;;
        compile) printf 'public class Main {\n    public static void main(String[] args) {\n        int x = "s";\n    }\n}\n' ;;
        runtime) printf 'public class Main {\n    public static void main(String[] args) {\n        System.err.println("boom");\n        System.exit(7);\n    }\n}\n' ;;
        args) printf 'public class Main {\n    public static void main(String[] args) {\n        for (String a : args) System.out.println("[" + a + "]");\n    }\n}\n' ;;
      esac ;;
    c)
      MAIN=main.c
      case $2 in
        hello) printf '#include <math.h>\n#include <stdio.h>\n\nint main(void) {\n    volatile double d = 16.0;\n    if ((int)sqrt(d) != 4) return 1;\n    puts("hello, noema");\n    return 0;\n}\n' ;;
        stdin) printf '#include <stdio.h>\n\nint main(void) {\n    char buf[4096];\n    while (fgets(buf, sizeof buf, stdin)) fputs(buf, stdout);\n    return 0;\n}\n' ;;
        compile) printf 'int main(void) {\n    return x;\n}\n' ;;
        runtime) printf '#include <stdio.h>\n\nint main(void) {\n    fprintf(stderr, "boom\\n");\n    return 7;\n}\n' ;;
        args) printf '#include <stdio.h>\n\nint main(int argc, char **argv) {\n    for (int i = 1; i < argc; i++) printf("[%%s]\\n", argv[i]);\n    return 0;\n}\n' ;;
      esac ;;
    cpp)
      MAIN=main.cpp
      case $2 in
        hello) printf '#include <iostream>\n#include <string_view>\n\nint main() {\n    std::string_view s = "hello, noema";\n    if (!s.starts_with("hello")) return 1;  // C++20\n    std::cout << s << "\\n";\n}\n' ;;
        stdin) printf '#include <iostream>\n#include <string>\n\nint main() {\n    for (std::string l; std::getline(std::cin, l); ) std::cout << l << "\\n";\n}\n' ;;
        compile) printf 'int main() {\n    return x;\n}\n' ;;
        runtime) printf '#include <iostream>\n\nint main() {\n    std::cerr << "boom\\n";\n    return 7;\n}\n' ;;
        args) printf '#include <cstdio>\n\nint main(int argc, char **argv) {\n    for (int i = 1; i < argc; i++) std::printf("[%%s]\\n", argv[i]);\n}\n' ;;
      esac ;;
    ruby)
      MAIN=main.rb
      case $2 in
        hello) printf 'puts "hello, noema"\n' ;;
        stdin) printf '$stdin.each_line { |l| puts l.chomp }\n' ;;
        compile) printf 'def broken(\n  puts 1\n' ;;
        runtime) printf 'warn "boom"\nexit 7\n' ;;
        args) printf 'ARGV.each { |a| puts "[#{a}]" }\n' ;;
      esac ;;
    php)
      MAIN=main.php
      case $2 in
        hello) printf '<?php\necho "hello, noema\\n";\n' ;;
        stdin) printf '<?php\nwhile (($l = fgets(STDIN)) !== false) echo rtrim($l, "\\n"), "\\n";\n' ;;
        compile) printf '<?php\nfunction (\n' ;;
        runtime) printf '<?php\nfwrite(STDERR, "boom\\n");\nexit(7);\n' ;;
        args) printf '<?php\nforeach (array_slice($argv, 1) as $a) echo "[$a]\\n";\n' ;;
      esac ;;
    bash)
      MAIN=main.sh
      case $2 in
        hello) printf 'echo "hello, noema"\n' ;;
        stdin) printf 'while IFS= read -r l; do printf "%%s\\n" "$l"; done\n' ;;
        compile) printf 'if then fi (\n' ;;
        runtime) printf 'echo boom >&2\nexit 7\n' ;;
        args) printf 'for a in "$@"; do printf "[%%s]\\n" "$a"; done\n' ;;
      esac ;;
    r)
      MAIN=main.R
      case $2 in
        hello) printf 'cat("hello, noema\\n")\n' ;;
        stdin) printf 'for (l in readLines(file("stdin"))) cat(l, "\\n", sep = "")\n' ;;
        compile) printf 'f <- function( {\n' ;;
        runtime) printf 'message("boom")\nquit(status = 7)\n' ;;
        args) printf 'for (a in commandArgs(trailingOnly = TRUE)) cat("[", a, "]\\n", sep = "")\n' ;;
      esac ;;
  esac
}

ARGS_JSON='["a b","it'\''s","ü","--x","","tab\there","\u0041"]'
ARGS_OUT=$(printf '[a b]\n[it'\''s]\n[ü]\n[--x]\n[]\n[tab\there]\n[A]')

PASS=0
FAIL=0
ROWS=()

# run_case <image> <label> <dir> <want-phase> <want-exit> <want-stdout or -> <stderr-must-contain or ->
run_case() {
  local image=$1 label=$2 dir=$3 want_phase=$4 want_exit=$5 want_out=$6 want_err=$7
  local out=$WORKDIR/out err=$WORKDIR/err rc t0 wall
  chmod -R a+rX "$dir"
  t0=$(ms)
  set +e
  docker run --rm ${RUNTIME:+--runtime=$RUNTIME} --network none --read-only \
    --tmpfs /work:exec,size=64m,uid=65532,gid=65532 --tmpfs /tmp:exec,size=64m,uid=65532,gid=65532 \
    --user 65532:65532 --cap-drop ALL --security-opt no-new-privileges --memory 512m --pids-limit 128 \
    -v "$dir":/in:ro "$image" >"$out" 2>"$err"
  rc=$?
  set -e
  wall=$(($(ms) - t0))
  local last phase exit_code cms rms ok=1 why=
  last=$(tail -n 1 "$err")
  case $last in
    'NOEMA-RESULT {'*) ;;
    *) ok=0; why="no NOEMA-RESULT as the last stderr line" ;;
  esac
  phase=$(printf '%s' "$last" | sed -n 's/.*"phase":"\([a-z]*\)".*/\1/p')
  exit_code=$(printf '%s' "$last" | sed -n 's/.*"exitCode":\([0-9]*\).*/\1/p')
  cms=$(printf '%s' "$last" | sed -n 's/.*"compileMs":\([0-9]*\).*/\1/p')
  rms=$(printf '%s' "$last" | sed -n 's/.*"runMs":\([0-9]*\).*/\1/p')
  if [ $ok = 1 ] && ! grep -Eq '^NOEMA-RESULT \{"phase":"(compile|run)","exitCode":[0-9]+,"compileMs":[0-9]+,"runMs":[0-9]+\}$' <<<"$last"; then
    ok=0; why="the result line is not in the contract's form: $last"
  fi
  [ $ok = 1 ] && [ "$phase" != "$want_phase" ] && { ok=0; why="phase $phase, want $want_phase"; }
  if [ $ok = 1 ]; then
    if [ "$want_exit" = nonzero ]; then
      [ "$exit_code" != 0 ] || { ok=0; why="exit code 0, want non-zero"; }
    else
      [ "$exit_code" = "$want_exit" ] || { ok=0; why="exit code $exit_code, want $want_exit"; }
    fi
  fi
  [ $ok = 1 ] && [ "$rc" != "$exit_code" ] && { ok=0; why="container exit $rc differs from exitCode $exit_code"; }
  if [ $ok = 1 ] && [ "$want_out" != - ] && [ "$(cat "$out")" != "$want_out" ]; then
    ok=0; why="stdout: $(head -c 300 "$out" | tr '\n' '|')"
  fi
  if [ $ok = 1 ] && [ "$want_err" != - ] && ! grep -q -- "$want_err" "$err"; then
    ok=0; why="stderr lacks '$want_err'"
  fi
  if [ $ok = 1 ]; then
    PASS=$((PASS + 1)); ROWS+=("$(printf '%-7s %-10s PASS  phase=%-7s exit=%-3s compileMs=%-6s runMs=%-5s wallMs=%s' "$(i=${image#noema-run-}; echo "${i%%:*}")" "$label" "$phase" "$exit_code" "$cms" "$rms" "$wall")")
  else
    FAIL=$((FAIL + 1)); ROWS+=("$(printf '%-7s %-10s FAIL  %s' "$(i=${image#noema-run-}; echo "${i%%:*}")" "$label" "$why")")
    echo "---- $image $label: stderr"; tail -n 20 "$err"; echo "---- stdout"; head -c 2000 "$out"; echo
  fi
}

# ---- the workspace image ----------------------------------------------------------------------------------------------
# ws_check <label> <command run by bash in the workspace> <stdout it must print>
ws_check() {
  local label=$1 cmd=$2 want=$3 out t0 wall
  t0=$(ms)
  out=$(docker exec -u 65532:65532 -w /home/learner -e HOME=/home/learner "$WS_ID" /bin/bash -c "$cmd" 2>&1) || true
  wall=$(($(ms) - t0))
  if [ "$out" = "$want" ]; then
    PASS=$((PASS + 1)); ROWS+=("$(printf '%-7s %-10s PASS  wallMs=%s' "${WS_KIND:-workspace}" "$label" "$wall")")
  else
    FAIL=$((FAIL + 1)); ROWS+=("$(printf '%-7s %-10s FAIL  got %s' "${WS_KIND:-workspace}" "$label" "$(printf '%s' "$out" | head -c 300 | tr '\n' '|')")")
  fi
}
# shellcheck disable=SC2016 # the commands run in the workspace's bash, not here
ws_cases() {
  local t0
  t0=$(ms)
  # as the runner's docker adapter starts a workspace (src/adapters/sandboxes/docker-workspaces.ts), with the image's own
  # entry (it waits); the home is a tmpfs owned by the learner
  WS_ID=$(docker run -d ${RUNTIME:+--runtime=$RUNTIME} --network none --read-only \
    --tmpfs /home/learner:rw,exec,nosuid,nodev,size=64m,uid=65532,gid=65532,mode=0755 --tmpfs /tmp:rw,exec,nosuid,nodev,size=64m,mode=1777 \
    --user 65532:65532 --cap-drop ALL --security-opt no-new-privileges --memory 512m --pids-limit 128 \
    "noema-run-workspace:$TAG")
  for _ in $(seq 1 50); do [ "$(docker inspect -f '{{.State.Running}}' "$WS_ID")" = true ] && break; sleep 0.1; done
  ROWS+=("$(printf '%-7s %-10s ----  started in %s ms' workspace start $(($(ms) - t0)))")
  ws_check bash 'echo "$BASH_VERSION" | grep -Eq "^5\." && echo ok' ok
  ws_check user 'echo "$(id -u):$(id -g) $HOME $(stat -c %u /home/learner)"' '65532:65532 /home/learner 65532'
  ws_check home 'echo hi >~/f && cat ~/f && { touch /etc/x 2>/dev/null && echo ROOT-WRITABLE || echo root-ro; }' "$(printf 'hi\nroot-ro')"
  ws_check git 'mkdir -p ~/p && cd ~/p && git init -q && echo a >a && git add a && git commit -q -m first && git log --format="%s %an %ae" && git branch --show-current' \
    "$(printf 'first Learner learner@workspace.invalid\nmain')"
  ws_check tools 'for t in less nano tree diff gawk sed grep find; do command -v $t >/dev/null || echo "no $t"; done; echo ok' ok
  ws_check no-net 'for t in curl wget nc apk; do command -v $t >/dev/null && echo "has $t"; done; (exec 3<>/dev/tcp/1.1.1.1/443) 2>/dev/null && echo NET || echo no-net' no-net
  docker rm -f "$WS_ID" >/dev/null
}

# ---- the desktop image ------------------------------------------------------------------------------------------------
# shellcheck disable=SC2016 # the commands run in the desktop's bash, not here
desktop_cases() {
  local t0 ready=
  WS_KIND=desktop
  t0=$(ms)
  # as the runner's docker adapter starts a desktop (src/adapters/sandboxes/docker-workspaces.ts): its own main process,
  # NetworkMode none (not NetworkDisabled: the streamers listen on the loopback), the limits of WORKSPACE_IMAGES.desktop
  WS_ID=$(docker run -d ${RUNTIME:+--runtime=$RUNTIME} --network none --read-only \
    --tmpfs /home/learner:rw,exec,nosuid,nodev,size=512m,uid=65532,gid=65532,mode=0755 --tmpfs /tmp:rw,exec,nosuid,nodev,size=512m,mode=1777 \
    --shm-size 256m --user 65532:65532 --cap-drop ALL --security-opt no-new-privileges --memory 2g --cpus 2 --pids-limit 256 \
    -e HOME=/home/learner -e LANG=C.UTF-8 -v /in "noema-run-desktop:$TAG")
  for _ in $(seq 1 600); do
    if docker exec "$WS_ID" test -f /tmp/noema-desktop/ready 2>/dev/null; then ready=1; break; fi
    [ "$(docker inspect -f '{{.State.Running}}' "$WS_ID")" = true ] || break
    sleep 0.1
  done
  if [ -n "$ready" ]; then
    PASS=$((PASS + 1)); ROWS+=("$(printf '%-7s %-10s PASS  ready in %s ms' desktop ready $(($(ms) - t0)))")
  else
    FAIL=$((FAIL + 1)); ROWS+=("$(printf '%-7s %-10s FAIL  not ready after %s ms' desktop ready $(($(ms) - t0)))")
    docker logs "$WS_ID" 2>&1 | tail -n 20
    docker exec "$WS_ID" sh -c 'tail -n 20 /tmp/noema-desktop/*.log' 2>/dev/null || true
  fi
  # KasmVNC's WebSocket as the runner's tunnel reaches it: an upgrade with an Origin and the sub-protocol binary, then the
  # first binary frame, which carries the RFB greeting
  ws_check rfb 'exec 3<>/dev/tcp/127.0.0.1/6901 && printf "GET /websockify HTTP/1.1\r\nHost: 127.0.0.1:6901\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Protocol: binary\r\nOrigin: http://127.0.0.1\r\n\r\n" >&3 && timeout 3 cat <&3 | head -c 512 | tr -d "\000" | grep -aoE "101 Switching Protocols|RFB 003\.00[0-9]" | sort -u | tr "\n" " "' \
    '101 Switching Protocols RFB 003.008 '
  ws_check selkies '(: </dev/tcp/127.0.0.1/8080) 2>/dev/null && echo listening' listening
  ws_check user 'echo "$(id -u):$(id -g) $HOME"' '65532:65532 /home/learner'
  ws_check root-ro '{ touch /etc/x 2>/dev/null && echo ROOT-WRITABLE || echo root-ro; }' root-ro
  ws_check no-net '(exec 3<>/dev/tcp/1.1.1.1/443) 2>/dev/null && echo NET || echo no-net' no-net
  docker rm -f -v "$WS_ID" >/dev/null
  WS_KIND=workspace
}

for img in $IMAGES; do
  if [ "$img" = workspace ]; then ws_cases; continue; fi
  if [ "$img" = desktop ]; then desktop_cases; continue; fi
  case $img in
    c-cpp) langs="c cpp" ;;
    *) langs=$img ;;
  esac
  for lang in $langs; do
    for c in hello stdin compile runtime args; do
      d=$WORKDIR/$lang-$c
      mkdir -p "$d"
      src "$lang" "$c" >"$d/src.tmp"
      mv "$d/src.tmp" "$d/$MAIN"
      case $c in
        hello) run_case "noema-run-$img:$TAG" "$lang:$c" "$d" run 0 'hello, noema' - ;;
        stdin) printf 'one\ntwo words\nüç\n' >"$d/.stdin"
               run_case "noema-run-$img:$TAG" "$lang:$c" "$d" run 0 "$(printf 'one\ntwo words\nüç')" - ;;
        compile)
          case $lang in
            ruby|php|bash|r) run_case "noema-run-$img:$TAG" "$lang:syntax" "$d" run nonzero - - ;;
            *) run_case "noema-run-$img:$TAG" "$lang:$c" "$d" compile nonzero - - ;;
          esac ;;
        runtime) run_case "noema-run-$img:$TAG" "$lang:$c" "$d" run 7 - boom ;;
        args) printf '%s' "$ARGS_JSON" >"$d/.args"
              run_case "noema-run-$img:$TAG" "$lang:$c" "$d" run 0 "$ARGS_OUT" - ;;
      esac
    done
  done
  if [ "$img" = go ]; then
    # .args that is not an array of strings is refused before anything runs
    d=$WORKDIR/go-badargs; mkdir -p "$d"; src go hello >"$d/main.go"; printf '["ok", 1]' >"$d/.args"
    run_case "noema-run-go:$TAG" go:badargs "$d" compile 125 - 'must be a string'
    # /in as a Kubernetes ConfigMap volume lays it out: ..<timestamp>/ with the files, ..data -> it, name -> ..data/name;
    # .entry names a main file in a subdirectory
    d=$WORKDIR/go-configmap; mkdir -p "$d/..2026_12_24_00_00_00.000000000/cmd"
    src go args >"$d/..2026_12_24_00_00_00.000000000/cmd/prog.go"
    printf 'cmd/prog.go\n' >"$d/..2026_12_24_00_00_00.000000000/.entry"
    printf '["from a configmap"]' >"$d/..2026_12_24_00_00_00.000000000/.args"
    ln -s ..2026_12_24_00_00_00.000000000 "$d/..data"
    ln -s ..data/cmd "$d/cmd"; ln -s ..data/.entry "$d/.entry"; ln -s ..data/.args "$d/.args"
    run_case "noema-run-go:$TAG" go:configmap "$d" run 0 '[from a configmap]' -
  fi
done

echo
echo "== results (runtime: $RUNTIME)"
printf '%s\n' "${ROWS[@]}"
echo
echo "== images"
for img in $IMAGES; do
  size=$(docker image inspect --format '{{.Size}}' "noema-run-$img:$TAG")
  printf '%-22s %5d MB%s\n' "noema-run-$img:$TAG" $((size / 1000000)) "${BUILD_MS[$img]:+  (build ${BUILD_MS[$img]} ms)}"
done
echo
echo "$PASS passed, $FAIL failed"
[ "$FAIL" = 0 ]
