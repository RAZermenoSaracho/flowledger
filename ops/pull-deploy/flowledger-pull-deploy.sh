#!/usr/bin/env bash
# FlowLedger pull-based production deploy: one poll cycle (run it from a launchd StartInterval job).
#
# Trust model: nothing is pushed to this host. A deploy happens only when the owner signed a `prod-*`
# tag (SSH signature) with a key listed in ALLOWED_SIGNERS, a host file outside any checkout, and the
# tagged commit is on REMOTE/main, descends from the deployed commit (or checkout HEAD if none is recorded) and passed its GitHub-hosted checks.
# Install a reviewed copy outside the repository so a later commit cannot weaken this verifier.
#
# Usage: flowledger-pull-deploy.sh [--dry-run | --rollback <tag>]
#   (default)          one cycle: walk the newest 20 unrecorded tags, deploy the first that passes every rule;
#                      a rejected tag is recorded once as `rejected` and never retried (a fix needs a new tag name)
#   --dry-run          fetches and creates the state dir and lock, logs the decision; never runs DEPLOY_CMD, never
#                      moves the checkout and never records results
#   --rollback <tag>   explicit local rollback: signature + on main + no moved tag; skips the descendant
#                      and CI rules; records the result as `rollback`
# Configuration (env vars): CHECKOUT (required, production checkout), REMOTE (origin), TAG_PATTERN (prod-*),
#   ALLOWED_SIGNERS ($HOME/.config/flowledger-deploy/allowed_signers), STATE_DIR ($HOME/.local/state/flowledger-deploy),
#   DEPLOY_CMD ($HOME/scripts/deploy-flowledger-prod.sh, run in CHECKOUT with DEPLOY_SHA exported),
#   CI_CMD (given the SHA, exit 0 only if all checks passed; default queries the public check-runs API),
#   GITHUB_REPO (RAZermenoSaracho/flowledger), REQUIRED_CHECKS (docs; space-separated check names that must be
#   `success`), HEALTH_CMD (curl the API /health and /health/notification-worker).
set -euo pipefail

CHECKOUT=${CHECKOUT:?set CHECKOUT to the production checkout}
REMOTE=${REMOTE:-origin}
TAG_PATTERN=${TAG_PATTERN:-prod-*}
ALLOWED_SIGNERS=${ALLOWED_SIGNERS:-$HOME/.config/flowledger-deploy/allowed_signers}
STATE_DIR=${STATE_DIR:-$HOME/.local/state/flowledger-deploy}
DEPLOY_CMD=${DEPLOY_CMD:-$HOME/scripts/deploy-flowledger-prod.sh}
GITHUB_REPO=${GITHUB_REPO:-RAZermenoSaracho/flowledger}
REQUIRED_CHECKS=${REQUIRED_CHECKS:-docs}
HEALTH_CMD=${HEALTH_CMD:-curl -fsS --max-time 20 http://127.0.0.1:4000/health && curl -fsS --max-time 20 http://127.0.0.1:4000/health/notification-worker}
LOG=$STATE_DIR/deployed.log # lines: tag sha result timestamp [reason]
MODE=cycle
SHA=
REASON=
T=
SSHKG=$(command -v ssh-keygen) || { echo "ssh-keygen not found" >&2; exit 1; }
case $SSHKG in /*) ;; *) echo "ssh-keygen is not an absolute path" >&2; exit 1 ;; esac

ts() { date -u +%Y-%m-%dT%H:%M:%SZ; }
log() { printf '%s %s\n' "$(ts)" "$*"; }
# Every git call that verifies or checks out ignores user/system config, hooks, fsmonitor and non-SSH signers.
g() {
  GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null git -C "$CHECKOUT" \
    -c gpg.format=ssh -c gpg.ssh.program="$SSHKG" -c gpg.program=false -c gpg.x509.program=false \
    -c gpg.ssh.allowedSignersFile="$ALLOWED_SIGNERS" -c core.hooksPath=/dev/null -c core.fsmonitor=false \
    -c core.sshCommand=ssh -c credential.helper= -c protocol.ext.allow=never "$@"
}
# recorded <tag>: prints "sha result" of the first log line for the tag.
recorded() { awk -v t="$1" '$1 == t { print $2 " " $3; exit }' "$LOG"; }
deployed() { awk '$3 == "deployed" || $3 == "rollback" { s = $2 } END { print s }' "$LOG"; }
unlock() { rm -f "$STATE_DIR/lock/pid" "$STATE_DIR/lock.$$"; rmdir "$STATE_DIR/lock" 2>/dev/null || true; }
# reject <tag> <sha> <reason>: record once so later cycles skip the tag silently (cycle mode only).
reject() { [ "$MODE" != cycle ] || echo "$1 ${2:--} rejected $(ts) $3" >> "$LOG"; }
fail() { REASON=$*; log "REJECT $T: $REASON"; return 1; }

case "${1:-}" in
  "") ;;
  --dry-run) MODE=dry ;;
  --rollback)
    MODE=rollback; TAG=${2:?--rollback needs a tag}
    case $TAG in prod-[A-Za-z0-9._-]*) ;; *) echo "invalid tag name" >&2; exit 2 ;; esac
    case $TAG in *[!A-Za-z0-9._-]*) echo "invalid tag name" >&2; exit 2 ;; esac ;;
  *) echo "usage: $0 [--dry-run | --rollback <tag>]" >&2; exit 2 ;;
esac

mkdir -p "$STATE_DIR"
touch "$LOG"
# ponytail: mkdir lock + pid file; a crash between mkdir and the pid mv leaves a lock needing a manual rmdir,
# and a recycled pid keeps a stale lock alive. Use flock/lockf with a lease if either bites.
if ! mkdir "$STATE_DIR/lock" 2>/dev/null; then
  pid=$(cat "$STATE_DIR/lock/pid" 2>/dev/null || true)
  if [ -z "$pid" ] || kill -0 "$pid" 2>/dev/null; then log "SKIP another cycle holds the lock"; exit 0; fi
  log "stale lock of pid $pid removed"
  unlock
  mkdir "$STATE_DIR/lock" 2>/dev/null || exit 0
fi
trap unlock EXIT
echo $$ > "$STATE_DIR/lock.$$" && mv "$STATE_DIR/lock.$$" "$STATE_DIR/lock/pid"

# Tags are fetched without force: a tag that moved upstream makes the fetch fail loudly and the local copy is kept.
g fetch -q --no-tags "$REMOTE" "+refs/heads/main:refs/remotes/$REMOTE/main" || { log "ERROR cannot fetch $REMOTE main"; exit 1; }
g fetch -q --no-tags "$REMOTE" "refs/tags/$TAG_PATTERN:refs/tags/$TAG_PATTERN" 2>/dev/null ||
  log "REJECT tag fetch refused: a $TAG_PATTERN tag moved or was rewritten upstream (moved tag), keeping local tags"

# verify <tag>: annotated, SSH-signed by an allowed signer, not moved, reachable from REMOTE/main. Sets SHA, REASON.
verify() {
  local otype inner rec
  T=$1; SHA=
  IFS=$'\t' read -r otype inner SHA <<EOT
$(g for-each-ref --format='%(objecttype)%09%(tag)%09%(*objectname)' "refs/tags/$1")
EOT
  [ "$otype" = tag ] || { SHA=; fail "missing or not an annotated tag"; return 1; }
  [ "$inner" = "$1" ] || fail "signed tag object is named $inner" || return 1
  g cat-file tag "refs/tags/$1" | grep -q -e '-----BEGIN SSH SIGNATURE-----' || fail "no SSH signature" || return 1
  g verify-tag "refs/tags/$1" >/dev/null 2>&1 || fail "signature missing or not from an allowed signer" || return 1
  rec=$(recorded "$1")
  [ -z "$rec" ] || [ "${rec%% *}" = "$SHA" ] || fail "moved tag, recorded at ${rec%% *} but now at $SHA" || return 1
  g merge-base --is-ancestor "$SHA" "refs/remotes/$REMOTE/main" || fail "$SHA is not on $REMOTE/main" || return 1
}

# ci_default <sha>: anonymous public API; every check run completed and success|skipped|neutral, and each
# REQUIRED_CHECKS name present with conclusion success. CI_JSON_FILE replaces the HTTP call (tests only).
ci_default() {
  local json
  if [ -n "${CI_JSON_FILE:-}" ]; then json=$(cat "$CI_JSON_FILE")
  else json=$(curl -fsS --connect-timeout 10 --max-time 20 --retry 2 "https://api.github.com/repos/$GITHUB_REPO/commits/$1/check-runs?per_page=100") || return 1; fi
  export REQUIRED_CHECKS
  if command -v node >/dev/null 2>&1; then
    printf '%s' "$json" | node -e 'const j=JSON.parse(require("fs").readFileSync(0,"utf8"));const rc=(process.env.REQUIRED_CHECKS||"").split(/\s+/).filter(Boolean);process.exit(j.total_count>0&&j.check_runs.length===j.total_count&&j.check_runs.every(r=>r.status==="completed"&&["success","skipped","neutral"].includes(r.conclusion))&&rc.every(n=>j.check_runs.some(r=>r.name===n&&r.conclusion==="success"))?0:1)'
  else
    printf '%s' "$json" | python3 -c 'import json,os,sys;j=json.load(sys.stdin);rc=os.environ.get("REQUIRED_CHECKS","").split();sys.exit(0 if j["total_count"]>0 and len(j["check_runs"])==j["total_count"] and all(r["status"]=="completed" and r["conclusion"] in ("success","skipped","neutral") for r in j["check_runs"]) and all(any(r["name"]==n and r["conclusion"]=="success" for r in j["check_runs"]) for n in rc) else 1)'
  fi
}
run_ci() { if [ -n "${CI_CMD:-}" ]; then sh -c "$CI_CMD \"\$1\"" _ "$1"; else ci_default "$1"; fi; }

# failed <tag> <sha> <reason>: record the failure and stop; never retried automatically.
failed() {
  echo "$1 $2 failed $(ts) $3" >> "$LOG"
  log "FAILED $1 at $2: $3; not retried automatically, see the deploy output above"
  exit 1
}

# release <tag> <sha>: move the checkout to exactly SHA, deploy, require HEAD still SHA, health check, record.
release() {
  local result=deployed
  [ "$MODE" != rollback ] || result=rollback
  if [ "$MODE" = dry ]; then log "DRY-RUN would deploy $1 at $2"; return 0; fi
  log "DEPLOY $1 at $2 ($result)"
  { if [ "$MODE" = rollback ]; then g checkout -q --detach "$2" --; else g checkout -q main -- && g merge -q --ff-only "$2"; fi; } ||
    failed "$1" "$2" "checkout failed"
  [ "$(g rev-parse HEAD)" = "$2" ] || failed "$1" "$2" "checkout did not reach the SHA"
  (cd "$CHECKOUT" && DEPLOY_SHA=$2 sh -c "$DEPLOY_CMD") || failed "$1" "$2" "deploy command failed"
  { [ "$(g rev-parse HEAD)" = "$2" ] && g diff --quiet HEAD --; } || failed "$1" "$2" "deploy moved HEAD"
  sh -c "$HEALTH_CMD" || failed "$1" "$2" "health check failed"
  echo "$1 $2 $result $(ts)" >> "$LOG"
  log "OK $1 at $2"
}

if [ "$MODE" = rollback ]; then
  verify "$TAG" || exit 1
  release "$TAG" "$SHA"
  exit 0
fi

# Newest-first, at most 20 unrecorded tags: the first one passing every rule deploys. A rejected tag is
# recorded once and never blocks later tags; recorded tags that now point elsewhere are reported.
n=0
while IFS=$'\t' read -r name commit; do
  [ -n "$name" ] || continue
  rec=$(recorded "$name")
  if [ -n "$rec" ]; then
    case $rec in
      *" rejected") ;;
      *) [ "${rec%% *}" = "${commit:--}" ] || log "REJECT $name: moved tag, recorded at ${rec%% *} but now at ${commit:-a lightweight tag}" ;;
    esac
    continue
  fi
  n=$((n + 1)); [ "$n" -le 20 ] || break
  verify "$name" || { reject "$name" "$SHA" "$REASON"; continue; }
  dep=$(deployed); [ -n "$dep" ] || dep=$(g rev-parse HEAD)
  if [ "$dep" = "$SHA" ] || ! g merge-base --is-ancestor "$dep" "$SHA"; then
    fail "$SHA is not a descendant of deployed $dep (use --rollback locally)" || true
    reject "$name" "$SHA" "$REASON"; continue
  fi
  run_ci "$SHA" || { log "WAIT $name: checks on $SHA are missing, pending or failed"; continue; }
  release "$name" "$SHA"
  exit 0
done <<EOT
$(g for-each-ref --sort=-refname --sort=-creatordate --format='%(refname:strip=2)%09%(*objectname)' "refs/tags/$TAG_PATTERN")
EOT
