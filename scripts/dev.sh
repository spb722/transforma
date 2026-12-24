#!/usr/bin/env bash
# Local dev servers: API on :3000, frontend on :5173, exercise pictures (./media) on :8888.
# Usage: scripts/dev.sh start|stop|restart|status
# Trainers: use the admin page, http://localhost:5173/#/admin. Its sign-in comes from ADMIN_USERNAME
# and ADMIN_PASSWORD in .env. TRAINER_UIDS=id1,id2 only fills the list before its first save.
set -u

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="${TMPDIR:-/tmp}"
LOGS="${TMP%/}/transforma-dev"
API_PORT=3000
WEB_PORT=5173
MEDIA_PORT=8888 # vite proxies /img and /gif here; without it every exercise picture shows as broken
TRAINER_UIDS="${TRAINER_UIDS:-IjePdrQyLZVQomUy,dKxSafSiGJuTkPLV}"
# Reads one setting from .env (which git ignores), so no password ends up in this file.
from_env() { sed -n "s/^$1=//p" "$ROOT/.env" 2>/dev/null | tail -1; }

# shortcut: stop/status go by port, so anything else on 3000/5173 is treated as ours; add pid files if that bites.
pids() { lsof -ti "tcp:$1" -sTCP:LISTEN 2>/dev/null; }

wait_for() { # port name
  for _ in $(seq 1 20); do pids "$1" >/dev/null && { echo "  $2 ready on :$1"; return 0; }; sleep 0.5; done
  echo "  $2 did not start, see $LOGS/$2.log"; return 1
}

start() {
  mkdir -p "$LOGS"
  if pids $API_PORT >/dev/null; then echo "  api already running on :$API_PORT"; else
    (cd "$ROOT/api" && DATA_DIR=../data PORT=$API_PORT RP_ID=localhost ORIGIN="http://localhost:$WEB_PORT" \
      TRAINER_UIDS="$TRAINER_UIDS" ADMIN_USERNAME="$(from_env ADMIN_USERNAME)" ADMIN_PASSWORD="$(from_env ADMIN_PASSWORD)" \
      nohup node server.js >"$LOGS/api.log" 2>&1 &)
    wait_for $API_PORT api
  fi
  if pids $WEB_PORT >/dev/null; then echo "  web already running on :$WEB_PORT"; else
    (cd "$ROOT/frontend" && nohup ./node_modules/.bin/vite --port $WEB_PORT --strictPort >"$LOGS/web.log" 2>&1 &)
    wait_for $WEB_PORT web
  fi
  if pids $MEDIA_PORT >/dev/null; then echo "  media already running on :$MEDIA_PORT"; else
    (cd "$ROOT/media" && nohup python3 -m http.server $MEDIA_PORT --bind 127.0.0.1 >"$LOGS/media.log" 2>&1 &)
    wait_for $MEDIA_PORT media
  fi
  echo "Open http://localhost:$WEB_PORT  (logs: $LOGS)"
}

stop() {
  for port in $API_PORT $WEB_PORT $MEDIA_PORT; do
    p=$(pids $port)
    if [ -n "$p" ]; then kill $p && echo "  stopped :$port"; else echo "  nothing on :$port"; fi
  done
}

status() {
  for port in $API_PORT $WEB_PORT $MEDIA_PORT; do
    if pids $port >/dev/null; then echo "  :$port running"; else echo "  :$port stopped"; fi
  done
}

case "${1:-}" in
  start) start ;;
  stop) stop ;;
  restart) stop; sleep 1; start ;;
  status) status ;;
  *) echo "Usage: $0 start|stop|restart|status"; exit 1 ;;
esac
