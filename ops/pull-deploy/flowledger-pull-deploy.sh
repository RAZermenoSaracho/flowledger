#!/usr/bin/env bash
# FlowLedger pull-based production deploy: one poll cycle (run it from a launchd StartInterval job).
#
# Trust model: nothing is pushed to this host. A deploy happens only when the owner signed a `prod-*`
# tag (SSH signature) with a key listed in ALLOWED_SIGNERS, a host file outside any checkout, and the
# tagged commit is on REMOTE/main, descends from the deployed commit and passed its GitHub-hosted checks.
# Install a reviewed copy outside the repository so a later commit cannot weaken this verifier.
#
# Usage: flowledger-pull-deploy.sh [--dry-run | --rollback <tag>]
#   (default)          one cycle: deploy the newest valid unrecorded tag
#   --dry-run          log the decision; never run DEPLOY_CMD, never touch the working tree or the state log
#   --rollback <tag>   explicit local rollback: signature + on main + no moved tag; skips the descendant
#                      and CI rules; records the result as `rollback`
# Configuration (env vars): CHECKOUT (required, production checkout), REMOTE (origin), TAG_PATTERN (prod-*),
#   ALLOWED_SIGNERS ($HOME/.config/flowledger-deploy/allowed_signers), STATE_DIR ($HOME/.local/state/flowledger-deploy),
#   DEPLOY_CMD ($HOME/scripts/deploy-flowledger-prod.sh, run in CHECKOUT with DEPLOY_SHA exported),
#   CI_CMD (given the SHA, exit 0 only if all checks passed; default queries the public check-runs API),
#   GITHUB_REPO (RAZermenoSaracho/flowledger), HEALTH_CMD (curl the API /health and /health/notification-worker).
set -euo pipefail

CHECKOUT=${CHECKOUT:?set CHECKOUT to the production checkout}
REMOTE=${REMOTE:-origin}
TAG_PATTERN=${TAG_PATTERN:-prod-*}
ALLOWED_SIGNERS=${ALLOWED_SIGNERS:-$HOME/.config/flowledger-deploy/allowed_signers}
STATE_DIR=${STATE_DIR:-$HOME/.local/state/flowledger-deploy}
DEPLOY_CMD=${DEPLOY_CMD:-$HOME/scripts/deploy-flowledger-prod.sh}
GITHUB_REPO=${GITHUB_REPO:-RAZermenoSaracho/flowledger}
HEALTH_CMD=${HEALTH_CMD:-curl -fsS http://127.0.0.1:4000/health && curl -fsS http://127.0.0.1:4000/health/notification-worker}
LOG=$STATE_DIR/deployed.log # lines: tag sha result timestamp
MODE=cycle
SHA=

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*"; }
g() { git -C "$CHECKOUT" "$@"; }
recorded() { awk -v t="$1" '$1 == t { print $2; exit }' "$LOG"; }
deployed() { awk '$3 == "deployed" || $3 == "rollback" { s = $2 } END { print s }' "$LOG"; }
unlock() { rm -f "$STATE_DIR/lock/pid"; rmdir "$STATE_DIR/lock" 2>/dev/null || true; }

case "${1:-}" in
  "") ;;
  --dry-run) MODE=dry ;;
  --rollback) MODE=rollback; TAG=${2:?--rollback needs a tag} ;;
  *) echo "usage: $0 [--dry-run | --rollback <tag>]" >&2; exit 2 ;;
esac

mkdir -p "$STATE_DIR"
touch "$LOG"
# ponytail: mkdir lock; a crash between mkdir and the pid write leaves a lock that needs a manual rmdir.
if ! mkdir "$STATE_DIR/lock" 2>/dev/null; then
  pid=$(cat "$STATE_DIR/lock/pid" 2>/dev/null || true)
  if [ -z "$pid" ] || kill -0 "$pid" 2>/dev/null; then log "SKIP another cycle holds the lock"; exit 0; fi
  log "stale lock of pid $pid removed"
  unlock
  mkdir "$STATE_DIR/lock" 2>/dev/null || exit 0
fi
echo $$ > "$STATE_DIR/lock/pid"
trap unlock EXIT

# Tags are fetched without force: a tag that moved upstream makes the fetch fail loudly and the local copy is kept.
g fetch -q --no-tags "$REMOTE" "+refs/heads/main:refs/remotes/$REMOTE/main" || { log "ERROR cannot fetch $REMOTE main"; exit 1; }
g fetch -q --no-tags "$REMOTE" "refs/tags/$TAG_PATTERN:refs/tags/$TAG_PATTERN" 2>/dev/null ||
  log "REJECT tag fetch refused: a $TAG_PATTERN tag moved or was rewritten upstream (moved tag), keeping local tags"

# verify <tag>: annotated, signed by an allowed signer, not moved, reachable from REMOTE/main. Sets SHA.
verify() {
  local otype inner rec
  IFS='|' read -r otype inner SHA <<EOT
$(g for-each-ref --format='%(objecttype)|%(tag)|%(*objectname)' "refs/tags/$1")
EOT
  [ "$otype" = tag ] || { log "REJECT $1: missing or not an annotated tag"; return 1; }
  [ "$inner" = "$1" ] || { log "REJECT $1: signed tag object is named $inner"; return 1; }
  g -c gpg.format=ssh -c gpg.ssh.allowedSignersFile="$ALLOWED_SIGNERS" verify-tag "$1" >/dev/null 2>&1 ||
    { log "REJECT $1: signature missing or not from an allowed signer"; return 1; }
  rec=$(recorded "$1")
  [ -z "$rec" ] || [ "$rec" = "$SHA" ] || { log "REJECT $1: moved tag, recorded at $rec but now at $SHA"; return 1; }
  g merge-base --is-ancestor "$SHA" "refs/remotes/$REMOTE/main" || { log "REJECT $1: $SHA is not on $REMOTE/main"; return 1; }
}

# ci_default <sha>: anonymous public API; every check run must be completed and success|skipped|neutral.
ci_default() {
  local json
  json=$(curl -fsS "https://api.github.com/repos/$GITHUB_REPO/commits/$1/check-runs?per_page=100") || return 1
  if command -v node >/dev/null 2>&1; then
    printf '%s' "$json" | node -e 'const j=JSON.parse(require("fs").readFileSync(0,"utf8"));process.exit(j.total_count>0&&j.check_runs.length===j.total_count&&j.check_runs.every(r=>r.status==="completed"&&["success","skipped","neutral"].includes(r.conclusion))?0:1)'
  else
    printf '%s' "$json" | python3 -c 'import json,sys;j=json.load(sys.stdin);sys.exit(0 if j["total_count"]>0 and len(j["check_runs"])==j["total_count"] and all(r["status"]=="completed" and r["conclusion"] in ("success","skipped","neutral") for r in j["check_runs"]) else 1)'
  fi
}
run_ci() { if [ -n "${CI_CMD:-}" ]; then sh -c "$CI_CMD \"\$1\"" _ "$1"; else ci_default "$1"; fi; }

# release <tag> <sha>: move the checkout to exactly SHA, deploy, health check, record the outcome.
release() {
  local result=deployed
  [ "$MODE" != rollback ] || result=rollback
  if [ "$MODE" = dry ]; then log "DRY-RUN would deploy $1 at $2"; return 0; fi
  log "DEPLOY $1 at $2 ($result)"
  if { if [ "$MODE" = rollback ]; then g checkout -q --detach "$2"; else g checkout -q main && g merge -q --ff-only "$2"; fi; } &&
    [ "$(g rev-parse HEAD)" = "$2" ] &&
    (cd "$CHECKOUT" && DEPLOY_SHA=$2 sh -c "$DEPLOY_CMD") &&
    sh -c "$HEALTH_CMD"; then
    echo "$1 $2 $result $(date -u +%Y-%m-%dT%H:%M:%SZ)" >> "$LOG"
    log "OK $1 at $2"
  else
    echo "$1 $2 failed $(date -u +%Y-%m-%dT%H:%M:%SZ)" >> "$LOG"
    log "FAILED $1 at $2; not retried automatically, see the deploy output above"
    exit 1
  fi
}

if [ "$MODE" = rollback ]; then
  verify "$TAG" || exit 1
  release "$TAG" "$SHA"
  exit 0
fi

# Newest unrecorded tag is the candidate; recorded tags that now point elsewhere are reported.
cand=
while IFS='|' read -r name commit; do
  [ -n "$name" ] || continue
  rec=$(recorded "$name")
  if [ -n "$rec" ]; then
    [ "$rec" = "$commit" ] || log "REJECT $name: moved tag, recorded at $rec but now at ${commit:-a lightweight tag}"
  elif [ -z "$cand" ]; then
    cand=$name
  fi
done <<EOT
$(g for-each-ref --sort=-refname --sort=-creatordate --format='%(refname:strip=2)|%(*objectname)' "refs/tags/$TAG_PATTERN")
EOT
[ -n "$cand" ] || exit 0

verify "$cand" || exit 0
dep=$(deployed)
if [ -n "$dep" ] && { [ "$dep" = "$SHA" ] || ! g merge-base --is-ancestor "$dep" "$SHA"; }; then
  log "REJECT $cand: $SHA is not a descendant of deployed $dep (use --rollback locally)"
  exit 0
fi
run_ci "$SHA" || { log "WAIT $cand: checks on $SHA are missing, pending or failed"; exit 0; }
release "$cand" "$SHA"
