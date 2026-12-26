#!/usr/bin/env bash
# Build the noema-run-<lang> images (cloud/runner/images) and run each under gVisor the way the runner does: no network,
# read-only root filesystem, user 65532, no capabilities, the job read-only at /in, tmpfs /work and /tmp.
#
#   tools/runner_images_test.sh                 # all images: go rust java c-cpp ruby php bash r workspace desktop blender wireshark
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
# The blender and wireshark images (phase 5) are built FROM the desktop image (build arg BASE=noema-run-desktop:<tag>,
# built first when it is not in the list) with their own folder as the context, and started as the runner starts them
# (blender: 3 CPUs, 4 GB, 512 processes, a 2 GB home, /dev/shm 512 MB). Blender: the desktop's checks, Blender's window
# on :1, glxinfo shows llvmpipe with OpenGL >= 4.3, `blender -b` imports bpy, the probe reads the fixture
# tests/fixtures/blender/done-mug.blend (its line, its JSON, the learner's home unchanged), the probe on
# tests/fixtures/blender/expands.blend beside done-mug.blend (too-big and read, the live Blender kept: review 2 Q4), the
# helper noema-expose gone with its Blender (review 2 Q3), a 64x64 Cycles render in under 30 s; it prints the start, window, probe and render times. Wireshark (2 CPUs, 2 GB, 256 processes, a 512 MB home): its
# window on :1 (with a capture opened by noema-wireshark), the shipped preferences, tshark 4.4, the extcap noema-replay
# (tshark -i … -a duration:5: all 34 frames of the fixture, the fixture's digest), dumpcap refused on lo, eth0 and any (no
# setuid, no capability), the probe on the fixtures (recorded output, author queries), tests/tool_capture_digest.py inside
# the image.
# Behind a TLS-intercepting proxy (HTTPS_PROXY set and NOEMA_BUILD_CA a CA bundle, default /root/.ccr/ca-bundle.crt
# when it exists) the builds that download packages get --network host, the proxy and the CA as a build secret.
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
CTX=$ROOT/cloud/runner/images
TAG=${NOEMA_RUN_TAG:-dev}
RUNTIME=${NOEMA_RUN_RUNTIME:-runsc}
IMAGES=${*:-go rust java c-cpp ruby php bash r workspace desktop blender wireshark}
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
  # blender and wireshark are built FROM the desktop: build it first when the list has one of them and not it
  builds=$IMAGES
  case " $IMAGES " in
    *" desktop "*) ;;
    *" blender "*|*" wireshark "*) builds="desktop $IMAGES" ;;
  esac
  for img in $builds; do
    echo "== build noema-run-$img:$TAG"
    t0=$(ms)
    # the desktop's context is its own folder (its files: noema-desktop, openbox-rc.xml), and so are those of the
    # programs built on it (blender, wireshark: BASE is this run's desktop); the others share images/
    ctx=$CTX; base_args=()
    case $img in
      desktop) ctx=$CTX/desktop ;;
      blender|wireshark) ctx=$CTX/$img; base_args=(--build-arg "BASE=noema-run-desktop:$TAG") ;;
    esac
    docker build -q "${build_args[@]}" "${base_args[@]}" -t "noema-run-$img:$TAG" -f "$CTX/$img/Dockerfile" "$ctx" >/dev/null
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

# ---- the blender image (phase 5) --------------------------------------------------------------------------------------
# start_desktop <image> <cpus> <memory> <pids> <home size> <shm size>: as the runner starts a desktop of that image (the
# limits of its WORKSPACE_IMAGES entry); waits for the ready file and sets WS_ID, ROWS and READY_MS
start_desktop() {
  local t0 ready=
  t0=$(ms)
  WS_ID=$(docker run -d ${RUNTIME:+--runtime=$RUNTIME} --network none --read-only \
    --tmpfs "/home/learner:rw,exec,nosuid,nodev,size=$5,uid=65532,gid=65532,mode=0755" --tmpfs /tmp:rw,exec,nosuid,nodev,size=512m,mode=1777 \
    --shm-size "$6" --user 65532:65532 --cap-drop ALL --security-opt no-new-privileges --memory "$3" --cpus "$2" --pids-limit "$4" \
    -e HOME=/home/learner -e LANG=C.UTF-8 -v /in "$1")
  START_T0=$t0
  for _ in $(seq 1 600); do
    if docker exec "$WS_ID" test -f /tmp/noema-desktop/ready 2>/dev/null; then ready=1; break; fi
    [ "$(docker inspect -f '{{.State.Running}}' "$WS_ID")" = true ] || break
    sleep 0.1
  done
  READY_MS=$(($(ms) - t0))
  # the runner marks the end of its uploads (~/.noema/uploaded, phase 5 §3a); noema-desktop may wait for it to start the
  # program
  docker exec -u 65532:65532 "$WS_ID" sh -c 'mkdir -p /home/learner/.noema && : >/home/learner/.noema/uploaded' 2>/dev/null || true
  if [ -n "$ready" ]; then
    PASS=$((PASS + 1)); ROWS+=("$(printf '%-7s %-10s PASS  ready in %s ms' "$WS_KIND" ready "$READY_MS")")
  else
    FAIL=$((FAIL + 1)); ROWS+=("$(printf '%-7s %-10s FAIL  not ready after %s ms' "$WS_KIND" ready "$READY_MS")")
    docker logs "$WS_ID" 2>&1 | tail -n 20
    docker exec "$WS_ID" sh -c 'tail -n 20 /tmp/noema-desktop/*.log' 2>/dev/null || true
  fi
}
# rows <label> <ok 0|1> <text>: one result row
row() {
  if [ "$2" = 1 ]; then PASS=$((PASS + 1)); ROWS+=("$(printf '%-7s %-10s PASS  %s' "$WS_KIND" "$1" "$3")")
  else FAIL=$((FAIL + 1)); ROWS+=("$(printf '%-7s %-10s FAIL  %s' "$WS_KIND" "$1" "$3")"); fi
}

# shellcheck disable=SC2016 # the commands run in the desktop's bash, not here
blender_cases() {
  local t0 ok out wall nonce=imagetest-0123456789 fx=$ROOT/tests/fixtures/blender
  WS_KIND=blender
  start_desktop "noema-run-blender:$TAG" 3 4g 512 2048m 512m
  # Blender's own window on :1 (noema-blender copied the preferences first)
  ok=0
  for _ in $(seq 1 600); do
    docker exec "$WS_ID" sh -c 'xwininfo -root -tree 2>/dev/null | grep -q "Blender [0-9]"' 2>/dev/null && { ok=1; break; }
    sleep 0.1
  done
  row window $ok "Blender's window on :1 $(($(ms) - START_T0)) ms after the start"
  ws_check prefs 'test -s ~/.config/blender/5.2/config/userpref.blend && test -s ~/.config/blender/5.2/config/startup.blend && test -d ~/.noema/blender-autosave && echo ok' ok
  ws_check app 'pgrep -f "^/opt/blender/blender --gpu-backend opengl --offline-mode --no-window-focus" >/dev/null && echo ok' ok
  # llvmpipe on Xkasmvnc :1 under gVisor, OpenGL 4.3 or newer (core profile): what Blender's OpenGL backend needs
  local r v
  out=$(docker exec -u 65532:65532 "$WS_ID" glxinfo -B 2>&1) || true
  r=$(printf '%s\n' "$out" | sed -n 's/^OpenGL renderer string: //p')
  v=$(printf '%s\n' "$out" | sed -n 's/^ *Max core profile version: //p')
  ok=0
  case $r in llvmpipe*) [ "$(printf '%s\n4.3\n' "$v" | sort -V | head -n 1)" = 4.3 ] && ok=1 ;; esac
  row gl $ok "renderer '$r', core profile $v"
  ws_check bpy 'blender -b --factory-startup --offline-mode --python-exit-code 3 --python-expr "import bpy, sys; print(\"bpy-ok\", bpy.app.version_string.split()[0], sys.version.split()[0])" 2>/dev/null | grep "^bpy-ok" | cut -d" " -f1' bpy-ok
  ws_check user 'echo "$(id -u):$(id -g) $HOME"' '65532:65532 /home/learner'
  ws_check root-ro '{ touch /etc/x /opt/blender/x 2>/dev/null && echo ROOT-WRITABLE || echo root-ro; }' root-ro
  ws_check no-net '(exec 3<>/dev/tcp/1.1.1.1/443) 2>/dev/null && echo NET || echo no-net' no-net
  ws_check licence 'test -s /opt/blender/copyright.txt && test -d /opt/blender/license && grep -q "^Source: https://download.blender.org/source/" /opt/blender/SOURCE.txt && echo ok' ok
  # the probe as the runner runs it (Workspaces.exec: 65532, the home, a time limit) on the fixture, put in the home as
  # the runner's upload does (stdin, not docker cp: the home is a tmpfs inside the sandbox)
  docker exec -i -u 65532:65532 "$WS_ID" sh -c 'cat >/home/learner/done-mug.blend' <"$fx/done-mug.blend"
  local before after
  before=$(docker exec -u 65532:65532 "$WS_ID" sh -c 'cd ~ && find . -path ./.noema -prune -o -path ./.config -prune -o -path ./.cache -prune -o -printf "%p %s %T@\n" | sort')
  t0=$(ms)
  out=$(docker exec -u 65532:65532 -w /home/learner -e HOME=/home/learner "$WS_ID" timeout 30 /opt/noema/probe/blender "$nonce" done-mug.blend nope.blend 2>&1) || true
  wall=$(($(ms) - t0))
  after=$(docker exec -u 65532:65532 "$WS_ID" sh -c 'cd ~ && find . -path ./.noema -prune -o -path ./.config -prune -o -path ./.cache -prune -o -printf "%p %s %T@\n" | sort')
  ok=$(printf '%s' "$out" | NONCE=$nonce python3 -c '
import json, os, sys
out = sys.stdin.read()
lines = out.split("\n")
pre = "NOEMA-PROBE %s " % os.environ["NONCE"]
assert len(lines) == 1 and lines[0].startswith(pre), "not one probe line: %r" % out[:300]
d = json.loads(lines[0][len(pre):])
assert d["main"] == "done-mug.blend" and d["renders"] == [], d.get("main")
f, nope = d["files"]
assert f["ok"] is True and f["version"] == "5.2" and nope["ok"] is False and nope["error"] == "missing", (f.get("error"), nope)
mug = next(o for o in f["objects"] if o["name"] == "Mug")
mods = {m["type"]: m for m in mug["modifiers"]}
assert mods["SOLIDIFY"]["thickness"] == 0.05 and mods["SUBSURF"]["levels"] == 2, mods
assert mug["materials"] == ["Glaze"] and mug["mesh"]["shadeSmooth"] is True, mug
glaze = next(m for m in f["materials"] if m["name"] == "Glaze")
assert glaze["principled"]["baseColor"][0] > 0.5 > glaze["principled"]["baseColor"][1], glaze
r = f["scenes"][0]["render"]
assert (r["engine"], r["resolutionX"], r["resolutionY"], r["fileFormat"]) == ("CYCLES", 640, 360, "PNG"), r
print(1)' 2>&1 | tail -n 1) || true
  [ "$before" = "$after" ] || ok="the home changed: $(diff <(echo "$before") <(echo "$after") | head -c 300 | tr '\n' '|')"
  row probe "$([ "$ok" = 1 ] && echo 1 || echo 0)" "$([ "$ok" = 1 ] && echo "probeMs=$wall" || echo "$ok")"
  # review P3: no target at all (a task that names none) is a line with no main file and the renders, not a usage error;
  # review P5: the probe's Blender is bounded (ulimit -v 2 GB, nice 10) and a .blend over 128 MB is not opened (too-big)
  docker exec -u 65532:65532 "$WS_ID" sh -c 'truncate -s 129M /home/learner/huge.blend'
  out=$(docker exec -u 65532:65532 -w /home/learner -e HOME=/home/learner "$WS_ID" timeout 30 /opt/noema/probe/blender "$nonce" 2>&1) || true
  ok=$(printf '%s' "$out" | NONCE=$nonce python3 -c '
import json, os, sys
out = sys.stdin.read()
pre = "NOEMA-PROBE %s " % os.environ["NONCE"]
assert out.startswith(pre) and out.count("\n") == 0, "not one probe line: %r" % out[:300]
d = json.loads(out[len(pre):])
assert d["main"] is None and d["files"] == [] and d["renders"] == [], d
print(1)' 2>&1 | tail -n 1) || true
  big=$(docker exec -u 65532:65532 -w /home/learner -e HOME=/home/learner "$WS_ID" timeout 30 /opt/noema/probe/blender "$nonce" huge.blend 2>&1 | grep -c '"error":"too-big"') || true
  bounds=$(docker exec -u 65532:65532 "$WS_ID" sh -c 'grep -c "ulimit -v 2097152" /opt/noema/probe/blender; grep -c "nice -n 10 /opt/blender/blender" /opt/noema/probe/blender' | tr '\n' ' ')
  docker exec -u 65532:65532 "$WS_ID" rm -f /home/learner/huge.blend
  [ "$big" = 1 ] || ok="a .blend over 128 MB was opened ($big)"
  [ "$bounds" = "1 1 " ] || ok="the probe is not bounded: $bounds"
  row probe-bounds "$([ "$ok" = 1 ] && echo 1 || echo 0)" "$([ "$ok" = 1 ] && echo "no targets: renders only; 129 MB: too-big; ulimit -v, nice" || echo "$ok")"
  # review 2 Q4, and P5 beside the live Blender: a small .blend that expands past the probe's 2 GB stops the probe's Blender;
  # the probe reads the other file alone and answers the big one too-big, and the learner's own Blender keeps running
  docker exec -i -u 65532:65532 "$WS_ID" sh -c 'cat >/home/learner/expands.blend' <"$fx/expands.blend"
  local live live2
  live=$(docker exec "$WS_ID" pgrep -f "^/opt/blender/blender --gpu-backend opengl" | head -n 1) || true
  t0=$(ms)
  out=$(docker exec -u 65532:65532 -w /home/learner -e HOME=/home/learner "$WS_ID" timeout 30 /opt/noema/probe/blender "$nonce" done-mug.blend expands.blend 2>/dev/null) || true
  wall=$(($(ms) - t0))
  live2=$(docker exec "$WS_ID" pgrep -f "^/opt/blender/blender --gpu-backend opengl" | head -n 1) || true
  ok=$(printf '%s' "$out" | NONCE=$nonce python3 -c '
import json, os, sys
out = sys.stdin.read()
pre = "NOEMA-PROBE %s " % os.environ["NONCE"]
assert out.startswith(pre) and out.count("\n") == 0, "not one probe line: %r" % out[:300]
d = json.loads(out[len(pre):])
good, big = d["files"]
assert good["path"] == "done-mug.blend" and good["ok"] is True and any(o["name"] == "Mug" for o in good["objects"]), good.get("error")
assert big["path"] == "expands.blend" and big["ok"] is False and big["error"] == "too-big" and big["savedAt"], big
print(1)' 2>&1 | tail -n 1) || true
  [ -n "$live" ] && [ "$live" = "$live2" ] || ok="the live Blender did not survive the probe (pid '$live', then '$live2')"
  docker exec -u 65532:65532 "$WS_ID" rm -f /home/learner/expands.blend
  row probe-crash "$([ "$ok" = 1 ] && echo 1 || echo 0)" "$([ "$ok" = 1 ] && echo "expands.blend too-big, done-mug.blend read, the live Blender kept: probeMs=$wall" || echo "$ok")"
  # review 2 Q3: noema-expose exits with its Blender, even one that exits before any window (here: --version)
  out=$(docker exec -u 65532:65532 -e HOME=/home/learner -e DISPLAY=:1 "$WS_ID" bash -c '/usr/local/bin/noema-blender --version >/dev/null 2>&1 & p=$!; wait $p; sleep 2; if pgrep -f "noema-expose blender 300 $p\$" >/dev/null; then echo left; else echo gone; fi' 2>&1) || true
  row expose-exit "$([ "$out" = gone ] && echo 1 || echo 0)" "$([ "$out" = gone ] && echo "no noema-expose left 2 s after its Blender exited" || echo "noema-expose stayed: $out")"
  # a 64x64 Cycles render of the fixture (its 16 samples) in under 30 s
  t0=$(ms)
  out=$(docker exec -u 65532:65532 -w /home/learner -e HOME=/home/learner "$WS_ID" sh -c 'timeout 60 blender -b --factory-startup --offline-mode ~/done-mug.blend -o /tmp/r/f_#### -F PNG --python-expr "import bpy; s = bpy.context.scene; s.render.resolution_x = s.render.resolution_y = 64; s.render.resolution_percentage = 100" -f 1 >/tmp/r.log 2>&1; test -s /tmp/r/f_0001.png && echo rendered || tail -n 5 /tmp/r.log' 2>&1)
  wall=$(($(ms) - t0))
  row render "$([ "$out" = rendered ] && [ "$wall" -lt 30000 ] && echo 1 || echo 0)" "$([ "$out" = rendered ] && echo "renderMs=$wall (64x64, Cycles, 16 samples)" || echo "$out")"
  ROWS+=("$(printf '%-7s %-10s ----  %s' blender version "$(docker exec "$WS_ID" sh -c 'blender -b --factory-startup --python-expr "import sys; print(\"PY\", sys.version.split()[0])" 2>/dev/null | sed -n "s/^Blender \([0-9][^ ]*\).*/Blender \1/p; s/^PY /Python /p" | tr "\n" " "')")")
  docker rm -f -v "$WS_ID" >/dev/null
  WS_KIND=workspace
}

# ---- the wireshark image (phase 5) ------------------------------------------------------------------------------------
# shellcheck disable=SC2016 # the commands run in the desktop's bash, not here
wireshark_cases() {
  local t0 ok out wall nonce=0123456789abcdef0123456789abcdef fx=$ROOT/tests/fixtures/wireshark
  WS_KIND=wireshark
  start_desktop "noema-run-wireshark:$TAG" 2 2g 256 512m 256m
  # Wireshark's own window on :1 (noema-wireshark copied the preferences first)
  ok=0
  for _ in $(seq 1 600); do
    docker exec "$WS_ID" sh -c 'xwininfo -root -tree 2>/dev/null | grep -q "(\"wireshark\" \"Wireshark\")"' 2>/dev/null && { ok=1; break; }
    sleep 0.1
  done
  row window $ok "Wireshark's window on :1 $(($(ms) - START_T0)) ms after the start"
  ws_check prefs 'grep -qx "nameres.network_name: FALSE" ~/.config/wireshark/preferences && grep -qx "sys.warn_if_no_capture: FALSE" ~/.config/wireshark/recent_common && test -d ~/captures/live && echo ok' ok
  ws_check tshark 'tshark -v | head -n 1 | cut -d. -f1,2' 'TShark (Wireshark) 4.4'
  # the fixture, put in the home as the runner's upload does (stdin: the home is a tmpfs inside the sandbox)
  docker exec -i -u 65532:65532 "$WS_ID" sh -c 'mkdir -p ~/captures/live && cat >~/captures/login.pcapng' <"$fx/login.pcapng"
  docker exec -u 65532:65532 "$WS_ID" sh -c 'cp ~/captures/login.pcapng ~/captures/live/login.pcapng'
  # noema-wireshark with a file (the app line of noema-desktop with NOEMA_DESKTOP_OPEN): a window titled by the file
  docker exec -d -u 65532:65532 -e HOME=/home/learner "$WS_ID" sh -c 'DISPLAY=:1 noema-wireshark ~/captures/login.pcapng >/tmp/open.log 2>&1'
  ok=0; t0=$(ms)
  for _ in $(seq 1 300); do
    docker exec "$WS_ID" sh -c 'xwininfo -root -tree 2>/dev/null | grep -q "\"login.pcapng\": (\"wireshark\""' 2>/dev/null && { ok=1; break; }
    sleep 0.1
  done
  row open $ok "login.pcapng's window $(($(ms) - t0)) ms after noema-wireshark"
  docker exec "$WS_ID" pkill -f '^/usr/bin/wireshark -r ' >/dev/null 2>&1 || true
  # the extcap: tshark lists the interface and replays the whole file (34 frames, ~2.4 s at speed 1) into a pcap
  ws_check ext-list 'tshark -D 2>/dev/null | grep -c "noema-replay-login.pcapng (Lesson traffic: login.pcapng)"' 1
  t0=$(ms)
  out=$(docker exec -u 65532:65532 -w /home/learner -e HOME=/home/learner "$WS_ID" bash -c 'timeout 20 tshark -i noema-replay-login.pcapng -a duration:5 -w /tmp/replay.pcapng >/dev/null 2>&1; echo "$(tshark -r /tmp/replay.pcapng 2>/dev/null | wc -l) $(python3 -I -S -c "import sys; sys.path.insert(0, \"/opt/noema/probe\"); import wireshark_probe as w; print(w.capture_digest(w.read_capture(\"/tmp/replay.pcapng\")[\"frames\"]))")"' 2>&1)
  wall=$(($(ms) - t0))
  [ "$out" = "34 $(python3 -c 'import json, sys; print(json.load(open(sys.argv[1]))["login.pcapng"]["digest"])' "$fx/expected.json")" ] && ok=1 || ok=0
  row extcap $ok "$([ $ok = 1 ] && echo "34 frames, the fixture's digest, ${wall} ms" || echo "$out")"
  ws_check ext-filter 'tshark -i noema-replay-login.pcapng -f "tcp port 80" -a duration:2 -w /tmp/f.pcapng 2>&1 | grep -c "does not support capture filters"' 1
  # no live capture: dumpcap without setuid and capability, refused on every real interface
  ws_check dumpcap 'test ! -u /usr/bin/dumpcap && test ! -g /usr/bin/dumpcap && python3 -I -S -c "import os, sys; sys.exit(\"security.capability\" in os.listxattr(\"/usr/bin/dumpcap\"))" && for i in lo eth0 any; do timeout 10 dumpcap -i $i -a duration:1 -w /tmp/d.pcapng >/dev/null 2>&1 && echo "CAPTURED $i"; done; echo refused' refused
  ws_check extcaps 'ls /usr/lib/x86_64-linux-gnu/wireshark/extcap/ | tr "\n" " "' 'noema-replay '
  # the probe as the runner runs it (Workspaces.exec: 65532, a time limit) on the fixtures' home (profiles, recent
  # state) with the author's queries; the output must be the recorded one
  tar -C "$fx/home" -cf - . | docker exec -i -u 65532:65532 "$WS_ID" sh -c 'mkdir -p /tmp/fxh && tar -x -C /tmp/fxh'
  local q
  q=$(python3 -c 'import json, sys; sys.path.insert(0, sys.argv[1]); import tool_capture_digest as t; print(json.dumps(t.QUERIES))' "$ROOT/tests" 2>/dev/null)
  t0=$(ms)
  out=$(docker exec -u 65532:65532 -w /tmp/fxh -e HOME=/tmp/fxh "$WS_ID" timeout 20 /opt/noema/probe/wireshark "$nonce" captures/login.pcapng --queries "$q" 2>&1) || true
  wall=$(($(ms) - t0))
  ok=$(printf '%s' "$out" | NONCE=$nonce python3 -c '
import json, os, sys
sys.path.insert(0, sys.argv[1])
import tool_capture_digest as t
d = t.probe_json(sys.stdin.read() + "\n", os.environ["NONCE"])
want = json.load(open(os.path.join(t.FX, "probe-output-queries.json")))
assert t.normalise(d) == want, "differs from probe-output-queries.json"
print(1)' "$ROOT/tests" 2>&1 | tail -n 1) || true
  row probe "$([ "$ok" = 1 ] && echo 1 || echo 0)" "$([ "$ok" = 1 ] && echo "probeMs=$wall (1 capture, 2 tshark queries)" || echo "$ok")"
  # the probe on the learner's own home (the shipped preferences), without queries
  ws_check probe-home 'timeout 20 /opt/noema/probe/wireshark -- '"$nonce"' captures/login.pcapng | python3 -I -S -c "import json, sys; d = json.loads(sys.stdin.read().split(\" \", 2)[2]); p = d[\"wireshark\"][\"profiles\"][0]; print(d[\"captures\"][0][\"ok\"], p[\"columnsSource\"], {x[\"name\"]: x[\"value\"] for x in p[\"prefs\"]}[\"nameres.network_name\"])"' 'True default FALSE'
  ws_check user 'echo "$(id -u):$(id -g) $HOME"' '65532:65532 /home/learner'
  ws_check root-ro '{ touch /etc/x /opt/noema/probe/x 2>/dev/null && echo ROOT-WRITABLE || echo root-ro; }' root-ro
  ws_check no-net '(exec 3<>/dev/tcp/1.1.1.1/443) 2>/dev/null && echo NET || echo no-net' no-net
  docker rm -f -v "$WS_ID" >/dev/null
  # the unit tests of the reader, the probe, the digest helper and the extcap, with this image's python3 and tshark
  t0=$(ms)
  out=$(docker run --rm ${RUNTIME:+--runtime=$RUNTIME} --network none --read-only --tmpfs /tmp:exec,size=256m \
    --user 65532:65532 --cap-drop ALL --security-opt no-new-privileges -e NOEMA_REQUIRE_TSHARK=1 \
    -v "$ROOT/tests:/repo/tests:ro" -v "$ROOT/tools:/repo/tools:ro" -v "$ROOT/cloud/runner/images/wireshark:/repo/cloud/runner/images/wireshark:ro" \
    --entrypoint python3 "noema-run-wireshark:$TAG" /repo/tests/tool_capture_digest.py 2>&1 | tail -n 1)
  case $out in *" 0 failed, 0 skipped") ok=1 ;; *) ok=0 ;; esac
  row unit $ok "$out ($(($(ms) - t0)) ms)"
  ROWS+=("$(printf '%-7s %-10s ----  %s' wireshark size "$(docker image inspect -f '{{.Size}}' "noema-run-wireshark:$TAG" | awk '{printf "%.0f MB", $1 / 1e6}')")")
  WS_KIND=workspace
}

for img in $IMAGES; do
  if [ "$img" = workspace ]; then ws_cases; continue; fi
  if [ "$img" = desktop ]; then desktop_cases; continue; fi
  if [ "$img" = blender ]; then blender_cases; continue; fi
  if [ "$img" = wireshark ]; then wireshark_cases; continue; fi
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
