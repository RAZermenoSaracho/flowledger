## Why

The production deploy runs on a persistent self-hosted runner (`flowledger-prod-runner`) registered to the PUBLIC repository `RAZermenoSaracho/flowledger`. The runner executes as the same OS user that owns production (`~/production/flowledger`, pm2, database dumps) and shares its host with four other runners. GitHub documents that self-hosted runners on public repositories are unsafe: a fork pull request can bring its own workflow file targeting `runs-on: self-hosted`, and any approved run executes arbitrary code on the production host. Today the approval setting cannot be read through the API, no environment or ruleset exists, and the runner is not isolated.

## What Changes

- Owner-only GitHub settings: require approval for all outside contributors, keep fork PR tokens read-only, require pull requests and review on `main`, and verify with `gh api`.
- Repo workflow hardening after approval: restrict `deploy-prod.yml` to push on `main` of the canonical repository, least-privilege `permissions`, a dedicated runner label, a `production` environment, and SHA-pinned actions.
- Runner isolation (owner decision): run it as a dedicated low-privilege user, or replace push-triggered runner deploys with a pull-based deploy and remove the runner from the repo.
- No change to the deploy script behaviour or production services in this proposal; planning only.

## Capabilities

### New Capabilities
- `ci-runner-security`: rules that keep untrusted code from reaching the production self-hosted runner and limit what that runner can reach.

### Modified Capabilities

## Impact

- `.github/workflows/deploy-prod.yml`, `.github/workflows/pr-checks.yml` (after approval).
- GitHub repository settings (manual, owner).
- Runner host configuration (manual, owner); production deploy path `~/scripts/deploy-flowledger-prod.sh` is untouched.
- Docs: a short CI-security note in `docs/`.
