#!/bin/bash
# Runs the API, the web app and the proxy. If one stops, the container stops, so the host restarts it.
set -euo pipefail

if [ -z "${DATABASE_URL:-}" ]; then
  echo "DATABASE_URL is not set. Add the PostgreSQL connection string to the host's secrets." >&2
  exit 1
fi

# ModelScope keeps only this folder across restarts.
if [ -z "${STORAGE_DIR:-}" ] && [ -d /mnt/workspace ] && [ -w /mnt/workspace ]; then
  export STORAGE_DIR=/mnt/workspace/coursemate-files
fi

cd /srv/api
alembic upgrade head
# One process: background work and login limits are kept in memory.
uvicorn app.main:app --host 127.0.0.1 --port 8000 &
(cd /srv/web && exec node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3000) &
caddy run --config /srv/Caddyfile --adapter caddyfile &

trap 'kill $(jobs -p) 2>/dev/null || true' EXIT
trap 'exit 0' TERM INT
wait -n || true
echo "A process stopped; stopping the container." >&2
exit 1
