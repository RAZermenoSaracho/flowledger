# Pull-based deploy

The production host deploys a revision only when the owner has signed a `prod-*` tag for it. A launchd interval job polls the public repository over HTTPS; no GitHub job runs on the host, no port is opened and no token is stored. Rationale: [CI and runner security](ci-security.md). Release flow and backups: [Deployment](deployment.md).

Reference implementation: `ops/pull-deploy/` (`flowledger-pull-deploy.sh`, a launchd plist template, and a fixture test that signs tags with throwaway keys). The host runs a reviewed copy installed outside the checkout, so a later commit cannot change the verifier that guards it.

## Rules enforced on every cycle

Each cycle walks the newest 20 unrecorded `prod-*` tags and deploys the first that passes every rule: an annotated tag carrying an SSH signature (PGP and X.509 are refused) from a key in the host `ALLOWED_SIGNERS` file; its commit is reachable from `origin/main`; the commit descends from the deployed commit (the checkout `HEAD` when nothing is recorded yet); the tag name was never recorded with another commit; every GitHub-hosted check run on the commit completed with `success`, `skipped` or `neutral`; and each check in `REQUIRED_CHECKS` (default `docs`) concluded `success`. A rejected tag is recorded once as `rejected` with its SHA and never retried, so it does not block later tags; a fixed release needs a new tag name. Git runs with user and system config, hooks and fsmonitor disabled. The host then fast-forwards the checkout to exactly that SHA, runs the deploy command with `DEPLOY_SHA` exported, requires `HEAD` to still equal that SHA with no tracked modifications (otherwise it records `failed` with reason "deploy moved HEAD" and exits non-zero), runs the health check and records `tag sha result timestamp [reason]` in `deployed.log`. A failed SHA is never retried automatically. A second cycle that starts while one runs exits at once.

## Configuration

Environment variables (see the script header for defaults): `CHECKOUT` (required), `REMOTE`, `TAG_PATTERN`, `ALLOWED_SIGNERS`, `STATE_DIR`, `DEPLOY_CMD`, `CI_CMD`, `GITHUB_REPO`, `REQUIRED_CHECKS`, `HEALTH_CMD`. The deploy script MUST deploy exactly `DEPLOY_SHA` instead of pulling; the poller enforces `HEAD == DEPLOY_SHA` afterwards.

## Install

1. **Signing key (owner machine, not the host).** `ssh-keygen -t ed25519 -f ~/.ssh/flowledger-release -C flowledger-release`, then `git config gpg.format ssh` and `git config user.signingkey ~/.ssh/flowledger-release.pub` for the clone used to tag releases.
2. **Allowed signers (host).** Create `~/.config/flowledger-deploy/allowed_signers` outside any checkout, mode 600, one line `* namespaces="git" <contents of flowledger-release.pub>`.
3. **Tag ruleset.** Create the `prod-*` tag ruleset described in [CI and runner security](ci-security.md).
4. **Dry run.** Install the script outside every checkout (mode 500) and the plist template outside the repository, replace every `__PLACEHOLDER__`, keep `--dry-run` in `ProgramArguments`, then load it with `launchctl bootstrap gui/$(id -u) <plist>`. Point the dry-run job at its own clone and `STATE_DIR` with `DEPLOY_CMD=/usr/bin/false`, so its fetches never race a runner deploy in the production checkout and its state never seeds the live job; the live switch points `CHECKOUT` at the production checkout. The log shows `DRY-RUN would deploy ...` or `REJECT ...` decisions; compare them with the real deploys of the next releases.
5. **Live switch (owner approval).** Change the deploy script to honour `DEPLOY_SHA`, remove `--dry-run` from the plist, reload it (`launchctl bootout` then `bootstrap`), and remove `deploy-prod.yml` in the same release so only one mechanism deploys. Verify `/health`, `/health/notification-worker`, the migration count and the data fingerprint.
6. **Retire the runner.** After one successful pull deploy, unregister and uninstall the runner; `gh api repos/RAZermenoSaracho/flowledger/actions/runners -q .total_count` prints `0`.

## Release

Merge to `main`, wait for the PR checks run on the merge commit to pass, back up production as described in [Deployment](deployment.md), then from the owner machine:

```bash
git tag -s prod-YYYYMMDD-N <sha> -m "release notes"
git push origin prod-YYYYMMDD-N
```

Within one interval the host logs `DEPLOY`, then `OK` or `FAILED`. Logs are the launchd `StandardOutPath` and `StandardErrorPath` files; the decision history is `$STATE_DIR/deployed.log`. A `REJECT` line names the failed rule; `WAIT` means checks are missing, pending or failed and the next cycle retries.

## Rollback

On the host, run `CHECKOUT=<checkout> flowledger-pull-deploy.sh --rollback <older-signed-tag>`. It verifies the signature, that the commit is on `main` and that the tag never moved, skips the descendant and CI rules, checks out that SHA, deploys it and records `rollback`. A signed tag pointing at an ancestor is never deployed by the poller. Database migrations are not reverted; restore from the pre-deploy backup if needed.

## Key rotation

Add the new public key line to `allowed_signers`, sign the next release with it, then remove the old line. A lost key: replace the file on the host (local owner-only operation); tags signed by the old key stop verifying.

## Uninstall

`launchctl bootout gui/$(id -u) <plist>`, delete the plist, the copied script and `$STATE_DIR`. Deploys then return to the manual procedure in [Deployment](deployment.md).
