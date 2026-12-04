## 1. Owner manual (GitHub and host settings)

- [ ] 1.1 Set fork PR approval to "Require approval for all external contributors". Verify with a test fork PR from a second account that checks wait for approval.
- [ ] 1.2 Confirm workflow token is read-only and cannot approve PRs. Verify `gh api repos/RAZermenoSaracho/flowledger/actions/permissions/workflow`.
- [ ] 1.3 Protect `main` (PR required, no force push or deletion, applies to admins, CODEOWNERS review). Verify with `gh api repos/RAZermenoSaracho/flowledger/rulesets` or `.../branches/main/protection`.
- [ ] 1.4 Confirm sole collaborator. Verify `gh api repos/RAZermenoSaracho/flowledger/collaborators -q length` returns 1.
- [ ] 1.5 Create the `production` environment limited to `main`. Verify `gh api repos/RAZermenoSaracho/flowledger/environments`.
- [ ] 1.6 Add the `flowledger-prod` label to the runner. Verify `gh api repos/RAZermenoSaracho/flowledger/actions/runners`.
- [ ] 1.7 Decide the isolation path (dedicated runner account, or pull-based deploy). Verify the decision is recorded in Odoo #211.
- [ ] 1.8 After the repo tasks merge, enable "Require actions to be pinned to a full-length commit SHA". Verify `sha_pinning_required: true` in `actions/permissions`.

## 2. Repo changes (after owner approval of this plan)

- [ ] 2.1 Guard and harden `deploy-prod.yml` (job `if`, `permissions`, `environment`, label, `concurrency`). Verify with `actionlint` and a successful deploy after a docs-only promotion.
- [ ] 2.2 SHA-pin actions in `pr-checks.yml`. Verify the PR checks pass.
- [ ] 2.3 Add a script and CI step that fails if a non-deploy workflow uses `self-hosted`, with a unit test of the check. Verify it fails on a sample bad workflow and passes on the current ones.
- [ ] 2.4 Add `.github/CODEOWNERS` for `.github/`. Verify GitHub shows no CODEOWNERS errors.
- [ ] 2.5 Add a short CI-security note under `docs/` and update `scripts/check-docs.mjs` references if needed. Verify `node scripts/check-docs.mjs`.
- [ ] 2.6 If pull-based deploy is chosen, add the host job definition and runbook as a separate approved change. Verify one deploy succeeds before removing the runner.

## 3. Final verification

- [ ] 3.1 Promote a docs-only change to `main`; confirm the deploy run succeeds and pm2 services remain online.
- [ ] 3.2 Run `openspec validate harden-production-runner --strict`.
