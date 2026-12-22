#!/bin/sh
# noema image entrypoint: `api` (default) serves HTTP + MCP on $PORT; `worker` runs noema-worker.
set -eu
case "${1:-api}" in
  api) exec node --experimental-strip-types --no-warnings src/composition/api-node.ts ;;
  worker) exec node --experimental-strip-types --no-warnings src/composition/noema-worker-node.ts ;;
  *) echo "usage: noema [api|worker]" >&2; exit 64 ;;
esac
