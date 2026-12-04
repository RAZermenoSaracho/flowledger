## Why

Five PUBLIC repositories (flowledger, flowledger_landing, job_scraper, orderkeeper, sezzle-calculator) each register a persistent self-hosted GitHub Actions runner on the production host, all running as the user that owns every production checkout, database backup and credential on that host. A fork pull request can bring its own workflow targeting `self-hosted`; the current fork-approval policy (`first_time_contributors`) only stops first-time contributors, `main` is unprotected in four repos and weakly protected here, and nothing isolates a job from production. One malicious or mistaken job compromises every project on the host.

## What Changes

- Owner settings on all five repos, now: fork PR approval for all external contributors, a `main` ruleset (PR required, no force push or deletion, no bypass), read-only workflow token, a `prod-*` tag ruleset. Exact steps and `gh api` verification in design.md and tasks.md.
- Interim hardening of `deploy-prod.yml` in this repo (guard, least-privilege permissions, concurrency), GitHub-hosted CI on `push` to `main`, and a workflow policy check in PR CI that rejects `self-hosted` outside the deploy workflow and any `pull_request_target`.
- Target architecture: pull-based deploy. A host launchd interval job deploys only a `prod-*` tag signed by a host-trusted key, on `main`, descending from the deployed commit, never seen before, with green GitHub-hosted checks; it reuses the existing deploy script and health checks. Reference implementation, launchd template, fixture-based tests and runbook live in `ops/pull-deploy/`; installation on the host and runner removal are separate owner-approved steps.
- Per-repository plans for the other four repositories (their own PRs, not changed here).
- No production, runner, launchd, credential or GitHub-settings change is made by this change; those are owner-approved migration steps.

## Capabilities

### New Capabilities
- `ci-runner-security`: rules that keep untrusted code off the production host and define the authenticated pull-based deploy.

### Modified Capabilities

## Impact

- `.github/workflows/deploy-prod.yml`, `.github/workflows/pr-checks.yml`, new `scripts/check-workflows.mjs` with a test.
- New `ops/pull-deploy/` (script, launchd template, tests) and `docs/operations/` pages (CI security, pull-based deploy runbook).
- GitHub settings of five repositories and the host (owner, manual, approval-gated).
- `~/scripts/deploy-flowledger-prod.sh` gains `DEPLOY_SHA` support at migration step 5 (owner-approved, host-only).
