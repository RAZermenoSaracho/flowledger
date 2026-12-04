## 1. Owner settings, all five repos (approval-gated; R = flowledger, flowledger_landing, job_scraper, orderkeeper, sezzle-calculator)

- [ ] 1.1 Fork PR approval to all external contributors. Apply: Settings > Actions > General > "Approval for running fork pull request workflows from contributors" > "Require approval for all external contributors" (or `gh api -X PUT repos/RAZermenoSaracho/R/actions/permissions/fork-pr-contributor-approval -f approval_policy=all_external_contributors`). Verify: `gh api repos/RAZermenoSaracho/R/actions/permissions/fork-pr-contributor-approval -q .approval_policy` prints `all_external_contributors` for every R.
- [ ] 1.2 Workflow token read-only and cannot approve PRs. Verify: `gh api repos/RAZermenoSaracho/R/actions/permissions/workflow` shows `read` / `false` for every R.
- [ ] 1.3 `main` ruleset: target default branch, require a pull request (0 approvals), block force pushes, restrict deletions, no bypass list. Verify: `gh api repos/RAZermenoSaracho/R/rulesets` lists it with `enforcement: active`, and `git push origin HEAD:main` from a scratch clone is rejected.
- [ ] 1.4 sezzle-calculator: limit `workflow_dispatch` to `main` (repo PR in that repository) or remove it.
- [ ] 1.5 Confirm one collaborator per repo. Verify: `gh api repos/RAZermenoSaracho/R/collaborators -q length` prints 1.

## 2. Repo changes, this repository (implemented in the #211 PR)

- [x] 2.1 `deploy-prod.yml`: job guard (push, `refs/heads/main`, canonical repository), `permissions: contents: read`, `concurrency` without cancel; `runs-on` unchanged. Verify: actionlint-free YAML review and, after promotion, a successful deploy run. Pending after promotion: a successful deploy run on the next release.
- [x] 2.2 `pr-checks.yml`: also run on `push` to `main` (GitHub-hosted) so the host can require checks on the exact commit; add the workflow policy check. Verify: PR checks pass. Pending after promotion: PR checks pass in GitHub CI (the workflow policy step needs task 2.3 files).
- [x] 2.3 `scripts/check-workflows.mjs` with a test: fails on `pull_request_target` anywhere and on `self-hosted` outside `deploy-prod.yml`. Verify: test fails on bad fixtures, passes on the repo.
- [x] 2.4 `ops/pull-deploy/`: poller script (verification rules of the spec, `--dry-run`, `--once`, `--rollback <tag>`), launchd plist template with placeholders, and a fixture test that builds a local origin, signs tags with throwaway SSH keys and asserts every spec scenario. Run it in GitHub-hosted CI. Verify: test passes; it fails if the signature check is removed. Verified locally: all spec scenarios pass and the test fails with the signature check disabled; GitHub-hosted CI run pending.
- [x] 2.5 Docs: `docs/operations/ci-security.md` (threat model, settings, verification) and `docs/operations/pull-deploy.md` (install, dry run, live switch, rollback, key rotation); link from `docs/operations/deployment.md` and `docs/README.md`. Verify: `npm run docs:check`.

## 3. Migration (owner-approved host steps; see design.md)

- [ ] 3.1 Signing key and host allowed-signers file; `prod-*` tag ruleset (creation by owner only, no update or deletion).
- [ ] 3.2 Install the poller from the reviewed copy in `--dry-run` via launchd; compare its decisions with the next runner deploys.
- [ ] 3.3 Deploy script honours `DEPLOY_SHA`; switch the poller to live and remove `deploy-prod.yml` in the same release; verify health, migrations count and data fingerprint.
- [ ] 3.4 Unregister and uninstall the flowledger runner; verify `gh api repos/RAZermenoSaracho/flowledger/actions/runners -q .total_count` prints 0.
- [ ] 3.5 Per-repo plans executed in each repository (own tasks and PRs); retire or relocate the runner watchdog.

## 4. Verification

- [ ] 4.1 `openspec validate harden-production-runner --strict`.
- [ ] 4.2 Independent security review of the PR.
