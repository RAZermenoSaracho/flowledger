#!/usr/bin/env bash
# Fixture test for flowledger-pull-deploy.sh. Builds a local bare origin, a production-like checkout and
# throwaway SSH keys in a temp dir; stubs deploy, CI and health. Touches no network, host or real key.
set -uo pipefail

SCRIPT=$(cd "$(dirname "$0")/.." && pwd)/flowledger-pull-deploy.sh
ROOT=$(mktemp -d)
cleanup() { chmod -R u+w "$ROOT" 2>/dev/null; rm -r "$ROOT" </dev/null 2>/dev/null || true; }
trap cleanup EXIT
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid
FAILS=0

ssh-keygen -q -t ed25519 -N '' -C trusted -f "$ROOT/trusted"
ssh-keygen -q -t ed25519 -N '' -C untrusted -f "$ROOT/untrusted"
echo "* $(cat "$ROOT/trusted.pub")" > "$ROOT/allowed_signers"
printf '#!/bin/sh\nprintf "%%s\\n" "$DEPLOY_SHA" >> "$DEPLOY_OUT"\n' > "$ROOT/deploy.sh"
printf '#!/bin/sh\n[ "$(cat "$CI_FILE")" = pass ]\n' > "$ROOT/ci.sh"

# t <name> <shell condition>
t() { if eval "$2"; then echo "PASS $1"; else echo "FAIL $1"; FAILS=$((FAILS + 1)); fi; }

# newenv: fresh origin (main at c1), publisher clone W, production checkout C, state S.
newenv() {
  E=$(mktemp -d "$ROOT/env.XXXXXX")
  git init -q --bare -b main "$E/origin.git"
  W=$E/work; C=$E/checkout; S=$E/state
  git clone -q "$E/origin.git" "$W" 2>/dev/null
  git -C "$W" checkout -q -b main
  commit c1 >/dev/null
  git -C "$W" push -q origin main
  git clone -q "$E/origin.git" "$C"
  echo pass > "$E/ci"; : > "$E/deploy.out"
}
# commit <msg>: new commit on the current branch of W; prints its SHA.
commit() { echo "$1" >> "$W/${2:-f}"; git -C "$W" add .; git -C "$W" commit -q -m "$1"; git -C "$W" rev-parse HEAD; }
# tag <name> <sha> <key|none>: push a signed (or unsigned annotated) tag.
tag() {
  if [ "$3" = none ]; then git -C "$W" tag -a -f "$1" "$2" -m "$1" >/dev/null
  else git -C "$W" -c gpg.format=ssh -c user.signingkey="$ROOT/$3" tag -s -f "$1" "$2" -m "$1" >/dev/null; fi
  git -C "$W" push -q -f origin "refs/tags/$1"
}
# run [args]: one cycle with stubs; output in $OUT.
run() {
  OUT=$(CHECKOUT=$C STATE_DIR=$S ALLOWED_SIGNERS=$ROOT/allowed_signers DEPLOY_OUT=$E/deploy.out CI_FILE=$E/ci \
    DEPLOY_CMD="sh $ROOT/deploy.sh" CI_CMD="sh $ROOT/ci.sh" HEALTH_CMD=true bash "$SCRIPT" "$@" 2>&1)
}
deploys() { wc -l < "$E/deploy.out" | tr -d ' '; }

newenv; c2=$(commit c2); git -C "$W" push -q origin main; tag prod-1 "$c2" trusted; run
t "valid signed tag deploys exactly that SHA" '[ "$(cat $E/deploy.out)" = "$c2" ] && [ "$(git -C $C rev-parse HEAD)" = "$c2" ]'
t "deploy is recorded with tag, SHA and result" 'grep -Eq "^prod-1 $c2 deployed [0-9T:Z-]+$" $S/deployed.log'
run
t "replay of a deployed tag is a no-op" '[ "$(deploys)" = 1 ]'

newenv; c2=$(commit c2); git -C "$W" push -q origin main
git -C "$W" tag prod-1 "$c2"; git -C "$W" push -q origin prod-1; run
t "lightweight tag rejected" '[ "$(deploys)" = 0 ] && echo "$OUT" | grep -q "REJECT prod-1"'
tag prod-2 "$c2" none; git -C "$W" tag -d prod-1 >/dev/null; git -C "$W" push -q origin :refs/tags/prod-1; run
t "unsigned annotated tag rejected" '[ "$(deploys)" = 0 ] && echo "$OUT" | grep -q "REJECT prod-2"'

newenv; c2=$(commit c2); git -C "$W" push -q origin main; tag prod-1 "$c2" untrusted; run
t "tag signed by an untrusted key rejected" '[ "$(deploys)" = 0 ] && echo "$OUT" | grep -q "REJECT prod-1"'

newenv; git -C "$W" checkout -q -b side; s1=$(commit side); git -C "$W" push -q origin side; tag prod-1 "$s1" trusted; run
t "signed tag on a commit not on main rejected" '[ "$(deploys)" = 0 ] && echo "$OUT" | grep -q "not on origin/main"'

newenv; c2=$(commit c2); git -C "$W" push -q origin main; tag prod-1 "$c2" trusted; run
c3=$(commit c3); git -C "$W" push -q origin main
git -C "$W" push -q origin ":refs/tags/prod-1"; tag prod-1 "$c3" trusted; run
t "moved tag is rejected and reported" '[ "$(deploys)" = 1 ] && echo "$OUT" | grep -q "moved tag"'

newenv; c2=$(commit c2); c3=$(commit c3); git -C "$W" push -q origin main; tag prod-1 "$c3" trusted; run
tag prod-9 "$c2" trusted; run
t "tag on an ancestor of the deployed commit rejected" '[ "$(deploys)" = 1 ] && echo "$OUT" | grep -q "not a descendant"'
git -C "$W" checkout -q -b branch "$(git -C "$W" rev-list --max-parents=0 HEAD)"; s1=$(commit diverge other)
git -C "$W" checkout -q main; git -C "$W" merge -q --no-ff -m merge branch >/dev/null; git -C "$W" push -q origin main
tag prod-95 "$s1" trusted; run
t "tag on a diverging commit on main rejected" 'git -C $W merge-base --is-ancestor $s1 main && [ "$(deploys)" = 1 ] && echo "$OUT" | grep -q "REJECT prod-95: .* not a descendant"'

newenv; c2=$(commit c2); c3=$(commit c3); git -C "$W" push -q origin main
tag prod-1 "$c2" trusted; run; tag prod-2 "$c3" trusted; run
run --rollback prod-1
t "rollback to a signed tag redeploys that SHA" '[ "$(tail -1 $E/deploy.out)" = "$c2" ] && [ "$(git -C $C rev-parse HEAD)" = "$c2" ] && grep -q "^prod-1 $c2 rollback " $S/deployed.log'
git -C "$W" tag -a rb "$c2" -m rb; git -C "$W" push -q origin rb; before=$(deploys); run --rollback rb
t "rollback of an unsigned tag refused" '[ "$(deploys)" = "$before" ] && ! grep -q "^rb " $S/deployed.log'

newenv; c2=$(commit c2); git -C "$W" push -q origin main; tag prod-1 "$c2" trusted; echo fail > "$E/ci"; run
t "failed or missing checks: not deployed" '[ "$(deploys)" = 0 ] && echo "$OUT" | grep -q "WAIT prod-1"'
echo pass > "$E/ci"; run
t "deployed in a later cycle once checks pass" '[ "$(cat $E/deploy.out)" = "$c2" ]'

newenv; c2=$(commit c2); git -C "$W" push -q origin main; tag prod-1 "$c2" trusted; head=$(git -C "$C" rev-parse HEAD); run --dry-run
t "dry-run logs the decision but never deploys or moves the checkout" '[ "$(deploys)" = 0 ] && [ ! -s $S/deployed.log ] && [ "$(git -C $C rev-parse HEAD)" = "$head" ] && echo "$OUT" | grep -q "DRY-RUN would deploy prod-1"'

newenv; c2=$(commit c2); git -C "$W" push -q origin main; tag prod-1 "$c2" trusted
sleep 30 & holder=$!
mkdir -p "$S/lock"; echo "$holder" > "$S/lock/pid"; run
t "cycle exits without acting while another holds the lock" '[ "$(deploys)" = 0 ] && echo "$OUT" | grep -q "SKIP"'
kill "$holder"; wait "$holder" 2>/dev/null; run
t "stale lock of a dead pid is replaced" '[ "$(deploys)" = 1 ]'

# Candidate selection: a rejected newest tag does not block an older valid one, and is recorded once.
newenv; c2=$(commit c2); c3=$(commit c3); git -C "$W" push -q origin main
tag prod-1 "$c2" trusted; tag prod-2 "$c3" untrusted; run
t "rejected newest tag does not block an older valid tag in the same cycle" '[ "$(cat $E/deploy.out)" = "$c2" ]'
run
t "rejected tag is recorded once with its SHA" '[ "$(grep -c "^prod-2 $c3 rejected " $S/deployed.log)" = 1 ] && [ "$(echo "$OUT" | grep -c "REJECT prod-2")" = 0 ]'

# Deploy command that moves HEAD to another main commit is recorded failed.
newenv; c2=$(commit c2); c3=$(commit c3); git -C "$W" push -q origin main; tag prod-1 "$c2" trusted
printf '#!/bin/sh\ngit checkout -q %s\n' "$c3" > "$ROOT/move.sh"
OUT=$(CHECKOUT=$C STATE_DIR=$S ALLOWED_SIGNERS=$ROOT/allowed_signers DEPLOY_CMD="sh $ROOT/move.sh" CI_CMD="sh $ROOT/ci.sh" \
  CI_FILE=$E/ci HEALTH_CMD=true bash "$SCRIPT" 2>&1); rc=$?
t "deploy that moves HEAD is recorded failed and exits non-zero" '[ $rc != 0 ] && grep -q "^prod-1 $c2 failed .*deploy moved HEAD" $S/deployed.log'

# A non-SSH signature block is rejected, even if a PGP verifier would accept it.
newenv; c2=$(commit c2); git -C "$W" push -q origin main; tag prod-1 "$c2" none
{ git -C "$W" cat-file tag prod-1; printf -- '-----BEGIN PGP SIGNATURE-----\n\nabc\n-----END PGP SIGNATURE-----\n'; } > "$E/fake.tag"
obj=$(git -C "$W" hash-object -t tag -w "$E/fake.tag"); git -C "$W" update-ref refs/tags/prod-1 "$obj"; git -C "$W" push -q -f origin refs/tags/prod-1
printf '#!/bin/sh\necho "[GNUPG:] GOODSIG 1 x"\necho "[GNUPG:] VALIDSIG 1 2 3 4 5 6 7 8 9 1"\n' > "$ROOT/gpg.sh"
GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=gpg.program GIT_CONFIG_VALUE_0="sh $ROOT/gpg.sh" run
t "non-SSH (PGP armor) signature rejected" '[ "$(deploys)" = 0 ] && echo "$OUT" | grep -q "REJECT prod-1: no SSH signature"'

# --rollback input validation.
newenv; c2=$(commit c2); git -C "$W" push -q origin main; tag prod-1 "$c2" trusted
run --rollback -x; r1=$?; run --rollback 'prod-a;b'; r2=$?
t "--rollback rejects option-like and metacharacter names" '[ "$(deploys)" = 0 ] && [ $r1 != 0 ] && [ $r2 != 0 ]'

# CI parser: all green but the required `docs` check missing is not deployable.
printf '{"total_count":1,"check_runs":[{"name":"web","status":"completed","conclusion":"success"}]}' > "$ROOT/ci-nodocs.json"
printf '{"total_count":2,"check_runs":[{"name":"web","status":"completed","conclusion":"success"},{"name":"docs","status":"completed","conclusion":"success"}]}' > "$ROOT/ci-docs.json"
printf '{"total_count":2,"check_runs":[{"name":"web","status":"completed","conclusion":"success"},{"name":"docs","status":"completed","conclusion":"skipped"}]}' > "$ROOT/ci-skip.json"
ci() { CI_JSON_FILE=$1 CHECKOUT=x LOG=/dev/null bash -c 'eval "$(sed -n "/^ci_default()/,/^}/p" "$0")"; REQUIRED_CHECKS=docs; ci_default sha' "$SCRIPT"; }
t "CI parser: missing docs check fails" '! ci $ROOT/ci-nodocs.json'
t "CI parser: docs success passes" 'ci $ROOT/ci-docs.json'
t "CI parser: docs skipped fails" '! ci $ROOT/ci-skip.json'

# Empty state: deployed commit defaults to checkout HEAD, so a tag on an ancestor is rejected.
newenv; c2=$(commit c2); git -C "$W" push -q origin main; git -C "$C" pull -q;
c1=$(git -C "$W" rev-list --max-parents=0 HEAD); tag prod-1 "$c1" trusted; run
t "empty state: tag on an ancestor of checkout HEAD rejected" '[ "$(deploys)" = 0 ] && echo "$OUT" | grep -q "not a descendant"'


[ "$FAILS" = 0 ] && echo "ALL PASSED" || echo "$FAILS FAILED"
[ "$FAILS" = 0 ]
