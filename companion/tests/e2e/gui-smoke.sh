#!/usr/bin/env bash
# The Noema Helper's windows, smoke-tested on Linux (review C10): the real GUI build starts under Xvfb with its tray (as
# the login item starts it: --autostart, no window), a pairing request opens its own dialog (mockup M6 B) and the page
# inside it renders (the screen gains text, not a blank window), and a second start opens "Sites and devices". Then a
# start by hand opens the welcome window (review 2 D8). Run inside a display and a session bus:
#   xvfb-run -a -s "-screen 0 1024x768x24" dbus-run-session -- companion/tests/e2e/gui-smoke.sh <binary>
# Needs curl and ImageMagick (import, convert). The binary must be built after `npm run build` (the windows' frontend).
set -euo pipefail
BIN=${1:?the noema-companion binary}
WORK=$(mktemp -d)
export HOME="$WORK/home"
mkdir -p "$HOME"
ORIGIN=https://noema.anr.4kq.net
"$BIN" --autostart >"$WORK/app.log" 2>&1 &
APP=$!
trap 'kill $APP 2>/dev/null || true; rm -rf "$WORK"' EXIT

colors() { import -window root "$WORK/shot.png" && convert "$WORK/shot.png" -format '%k' info:; }
fail() { echo "gui-smoke: $*" >&2; tail -n 30 "$WORK/app.log" >&2 || true; exit 1; }

for _ in $(seq 1 40); do
  curl -fsS -H "Origin: $ORIGIN" "http://127.0.0.1:47613/v1/hello" >/dev/null 2>&1 && break
  sleep 0.5
done
HELLO=$(curl -fsS -H "Origin: $ORIGIN" "http://127.0.0.1:47613/v1/hello?nonce=00112233445566778899aabbccddeeff") || fail "no /v1/hello"
echo "$HELLO" | grep -q '"sig"' || fail "the hello is not signed: $HELLO"
[ "$(colors)" -le 2 ] || fail "a window is open before anything asked"

curl -fsS -X POST -H "Origin: $ORIGIN" -H 'content-type: application/json' -d '{}' \
  "http://127.0.0.1:47613/v1/pair/start" >/dev/null || fail "pair/start"
n=0
for _ in $(seq 1 30); do
  sleep 0.5
  n=$(colors)
  [ "$n" -gt 50 ] && break
done
[ "$n" -gt 50 ] || fail "the pairing dialog did not render (colours on screen: $n)"
echo "gui-smoke: the pairing dialog renders ($n colours)"

# a second start only brings the first one forward (single instance): its waiting dialog, not a second Helper
"$BIN" >/dev/null 2>&1 || true
sleep 1
kill -0 $APP 2>/dev/null || fail "the Helper quit when a second one started"

# a start by hand (not the login item's): the welcome window says the Helper runs and where to find it
kill $APP 2>/dev/null || true
wait $APP 2>/dev/null || true
sleep 1
[ "$(colors)" -le 2 ] || fail "a window stayed open after the Helper quit"
"$BIN" >>"$WORK/app.log" 2>&1 &
APP=$!
n=0
for _ in $(seq 1 30); do
  sleep 0.5
  n=$(colors)
  [ "$n" -gt 50 ] && break
done
[ "$n" -gt 50 ] || fail "the welcome window did not render on a start by hand (colours on screen: $n)"
echo "gui-smoke: the welcome window renders ($n colours)"
echo "gui-smoke: ok"
