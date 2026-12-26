#!/usr/bin/env bash
# Launch Huose locally.
#   ./run.sh          dev mode: API with auto-reload + Vite dev server (open the web URL)
#   ./run.sh --prod   build the frontend and serve everything from the API server
# Ports: API_PORT (default 8000), WEB_PORT (default 5173). Ctrl-C stops everything.
# HOST=0.0.0.0 makes it reachable from other machines on the network (default: this machine only).
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")"
API_PORT="${API_PORT:-8000}"
WEB_PORT="${WEB_PORT:-5173}"
HOST="${HOST:-127.0.0.1}"
MODE=dev

case "${1:-}" in
  "") ;;
  --prod) MODE=prod ;;
  -h | --help) sed -n '2,6p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
  *) echo "unknown option: $1 (try --help)" >&2; exit 2 ;;
esac

for cmd in uv npm; do
  command -v "$cmd" >/dev/null || { echo "error: '$cmd' is not installed or not on PATH" >&2; exit 1; }
done

# Fail early, with a useful message, if a port is taken (e.g. by a server left running).
port_in_use() { (: <"/dev/tcp/127.0.0.1/$1") 2>/dev/null || (: <"/dev/tcp/::1/$1") 2>/dev/null; }
check_port() { # check_port <port> <what> <env var>
  port_in_use "$1" || return 0
  echo "error: port $1 ($2) is already in use. Stop whatever is using it, or set $3." >&2
  command -v ss >/dev/null && ss -ltnpH "sport = :$1" 2>/dev/null | sed 's/^/  /' >&2
  exit 1
}
check_port "$API_PORT" API API_PORT
[[ $MODE == dev ]] && check_port "$WEB_PORT" web WEB_PORT

echo "==> Installing dependencies"
uv sync --quiet
if [[ ! -d frontend/node_modules || frontend/package-lock.json -nt frontend/node_modules ]]; then
  (cd frontend && npm install --no-audit --no-fund)
fi

echo "==> Migrating database"
uv run --quiet alembic upgrade head

# Each background job gets its own process group (job control), so cleanup can stop a
# job together with its children (uvicorn's reloader, Vite's esbuild, the output prefixer).
# Jobs get stdin from /dev/null: a background process group that reads the terminal is
# suspended by the OS (SIGTTIN), and Vite reads it for its keyboard shortcuts.
set -m
pgids=()
start() { # start <label> <command...>
  local label="$1"; shift
  "$@" </dev/null 2>&1 | sed -u "s/^/[$label] /" &
  pgids+=("$(ps -o pgid= "$!" | tr -d ' ')")
}
cleanup() {
  trap - INT TERM EXIT
  for pgid in "${pgids[@]}"; do
    kill -TERM -- "-$pgid" 2>/dev/null || true
    kill -CONT -- "-$pgid" 2>/dev/null || true # a suspended process only acts on TERM once resumed
  done
  wait 2>/dev/null || true
}
trap cleanup EXIT
trap 'echo; echo "==> Stopping"; cleanup; exit 0' INT TERM

# The address to print: this machine's LAN address when listening on all interfaces.
if [[ $HOST == 0.0.0.0 || $HOST == :: ]]; then
  SHOW_HOST="$(hostname -I 2>/dev/null | awk '{print $1}')"
  SHOW_HOST="${SHOW_HOST:-localhost}"
else
  SHOW_HOST=localhost
fi

if [[ $MODE == prod ]]; then
  echo "==> Building frontend"
  (cd frontend && npm run build --silent)
  start api uv run uvicorn huose.main:app --host "$HOST" --port "$API_PORT"
  echo "==> Huose running at http://$SHOW_HOST:$API_PORT  (Ctrl-C to stop)"
else
  export HUOSE_API_PORT="$API_PORT" # read by frontend/vite.config.ts for the /api proxy
  start api uv run uvicorn huose.main:app --reload --host "$HOST" --port "$API_PORT"
  start web npm --prefix frontend run dev -- --host "$HOST" --port "$WEB_PORT" --strictPort
  echo "==> Huose running at http://$SHOW_HOST:$WEB_PORT  (API on :$API_PORT, Ctrl-C to stop)"
fi

# Stay up until Ctrl-C, or until either process dies (then stop the rest and fail).
wait -n || true
echo "==> A process exited; shutting down" >&2
exit 1
