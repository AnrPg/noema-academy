#!/bin/sh
# noema image entrypoint: `api` (default) serves HTTP + MCP on $PORT; `worker` runs noema-worker; `runner` serves the
# server runner (docs/adr/072) on $PORT (default 8790); `vapid-keys` prints a new Web Push key pair.
set -eu
case "${1:-api}" in
  api) exec node --experimental-strip-types --no-warnings src/composition/api-node.ts ;;
  worker) exec node --experimental-strip-types --no-warnings src/composition/noema-worker-node.ts ;;
  runner) exec node --experimental-strip-types --no-warnings src/composition/runner-node.ts ;;
  vapid-keys) exec node --experimental-strip-types --no-warnings src/composition/vapid-keys-node.ts ;;
  *) echo "usage: noema [api|worker|runner|vapid-keys]" >&2; exit 64 ;;
esac
