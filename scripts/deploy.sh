#!/usr/bin/env bash
# Deploys one built version on the server, and goes back on its own if it is not healthy.
#
# Runs ON THE SERVER. GitHub Actions sends it over SSH after every merge to main:
#   ssh user@server 'bash -s' -- <full-commit-sha> < scripts/deploy.sh
# It can also be run by hand on the server:
#   bash scripts/deploy.sh <full-commit-sha>
#
# Steps: back up ./data → fetch that commit's compose file → pull its images → restart →
# wait for /api/health. Healthy: keep it. Not healthy: put the previous commit and images back.
# Going back restores the code only. Data written by the new version stays, which is what the
# backup in step 1 is for (~/transforma-backups, newest 10 kept).
set -euo pipefail

# Everything runs inside main(), called on the last line. The script reaches the server on
# standard input (ssh … 'bash -s' < deploy.sh), and bash reads such a script a line at a time,
# so any command that reads stdin (docker compose exec does) would swallow the rest of it and
# bash would stop early, reporting success. A function is read in full before it runs.
main() {

  NEW="${1:?usage: deploy.sh <full-commit-sha>}"
  APP_DIR="${APP_DIR:-$HOME/transforma}"
  BACKUP_DIR="${BACKUP_DIR:-$HOME/transforma-backups}"
  KEEP_BACKUPS=10
  HEALTH_TIMEOUT=120   # seconds to wait for the new version to answer
  MIN_FREE_MB=700      # refuse to start (and change nothing) below this much free disk
  IMAGES="ghcr.io/spb722/transforma-api ghcr.io/spb722/transforma-web"

  [[ "$NEW" =~ ^[0-9a-f]{40}$ ]] || { echo "Version must be a full 40-character commit SHA, got '$NEW'"; exit 1; }
  cd "$APP_DIR"
  SUDO=""; [ "$(id -u)" -ne 0 ] && sudo -n true 2>/dev/null && SUDO="sudo"

  log() { printf '\n▶ %s\n' "$*"; }
  port=$(sed -n 's/^WEB_PORT=//p' .env 2>/dev/null | tail -1); port=${port:-8080}
  healthy() { curl -fsS --max-time 5 "http://127.0.0.1:$port/api/health" >/dev/null 2>&1; }
  wait_healthy() {
    local waited=0
    until healthy; do
      [ "$waited" -ge "$HEALTH_TIMEOUT" ] && return 1
      sleep 3; waited=$((waited + 3))
    done
  }
  # Remove this app's images except the tags given (the running and the previous version).
  # An image a container still uses cannot be removed, so the live site is never touched.
  prune_images() {
    local repo tag
    for repo in $IMAGES; do
      docker images "$repo" --format '{{.Tag}}' | while read -r tag; do
        case " $* " in *" $tag "*) ;; *) docker rmi "$repo:$tag" >/dev/null 2>&1 || true ;; esac
      done
    done
    docker image prune -f >/dev/null 2>&1 || true
  }

  PREV_TAG=$(cat .deployed-tag 2>/dev/null || echo latest)
  PREV_COMMIT=$(git rev-parse HEAD)
  log "Deploying ${NEW:0:7} (running now: ${PREV_TAG:0:7}, commit ${PREV_COMMIT:0:7})"

  # Someone edited tracked files on the server by hand: stop rather than overwrite their work.
  if ! git diff --quiet HEAD; then
    echo "The server copy of the repo has local changes. Commit or undo them first:"; git status --short; exit 1
  fi

  log "Making room on disk"
  prune_images "$PREV_TAG" "$NEW" latest
  free_mb=$(df -Pm / | awk 'NR==2 {print $4}')
  echo "Free: ${free_mb} MB"
  if [ "$free_mb" -lt "$MIN_FREE_MB" ]; then
    echo "Not enough free disk (${free_mb} MB, need ${MIN_FREE_MB} MB). Nothing was changed."; exit 1
  fi

  log "Backing up data"
  mkdir -p "$BACKUP_DIR"
  archive="$BACKUP_DIR/data-$(date +%Y%m%d-%H%M%S)-${PREV_TAG:0:7}.tgz"
  # A clean copy of the live SQLite database, made by the running API with SQLite's own backup.
  # Copying the database files directly while the app writes to them can catch them mid-write.
  if docker compose exec -T api node -e "const DB=require('better-sqlite3');new DB('/data/coaching.sqlite').backup('/data/.deploy-backup.sqlite').then(()=>process.exit(0),e=>{console.error(e.message);process.exit(1)})" </dev/null 2>/dev/null; then
    $SUDO tar czf "$archive" -C "$APP_DIR" --exclude='data/coaching.sqlite' --exclude='data/coaching.sqlite-wal' --exclude='data/coaching.sqlite-shm' data
    $SUDO rm -f data/.deploy-backup.sqlite
  else
    echo "(The API is not running, so its files are copied as they are.)"
    $SUDO tar czf "$archive" -C "$APP_DIR" data
  fi
  $SUDO chown "$(id -u):$(id -g)" "$archive"; chmod 600 "$archive"
  echo "Saved $archive"
  ls -1t "$BACKUP_DIR"/data-*.tgz | tail -n +$((KEEP_BACKUPS + 1)) | xargs -r rm -f

  # Download first, change files second: if the download fails (no disk, no network, no such
  # image), nothing on the server has changed yet and the running version keeps going.
  log "Downloading images for ${NEW:0:7}"
  for repo in $IMAGES; do
    if ! docker pull -q "$repo:$NEW" </dev/null; then
      prune_images "$PREV_TAG" latest
      echo "Could not download $repo:$NEW (see above; often a full disk). Nothing was changed."; exit 1
    fi
  done

  log "Getting the compose file for ${NEW:0:7}"
  git fetch -q origin </dev/null
  git cat-file -e "$NEW^{commit}" 2>/dev/null || { echo "Commit $NEW is not on GitHub. Nothing was changed."; exit 1; }
  git reset -q --hard "$NEW"

  log "Starting ${NEW:0:7}"
  if TAG="$NEW" docker compose up -d --no-build </dev/null && wait_healthy; then
    echo "$NEW" > .deployed-tag
    prune_images "$NEW" "$PREV_TAG"
    log "✓ ${NEW:0:7} is live and healthy"
    exit 0
  fi

  log "✗ ${NEW:0:7} did not pass the health check — going back to ${PREV_TAG:0:7}"
  docker compose logs --tail=40 api 2>/dev/null || true
  git reset -q --hard "$PREV_COMMIT"
  TAG="$PREV_TAG" docker compose up -d --no-build </dev/null || true
  if wait_healthy; then
    log "Back on ${PREV_TAG:0:7}, which is healthy. The failed version needs a fix."
  else
    log "!! The previous version is not healthy either. Someone needs to look at the server."
  fi
  exit 1
}

main "$@"
