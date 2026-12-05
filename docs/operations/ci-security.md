# CI and runner security

Why untrusted code must never run on the production host, the settings that enforce it, and how to verify them. The production deploy mechanism (which replaced the retired self-hosted runner) is described in [Pull-based deploy](pull-deploy.md); the release flow is in [Deployment](deployment.md). Requirements: `openspec/specs/ci-runner-security/spec.md` once the change `harden-production-runner` is archived.

## Threat model

The repositories are public and a self-hosted runner executes workflow code as the OS user that owns the production checkouts, process manager, credentials and backups.

- **Fork pull requests.** A fork can add a workflow with `runs-on: self-hosted`. The default approval policy (first-time contributors only) lets a returning contributor run unattended. Guards inside our own workflow files do not help because the attacker brings their own file.
- **Stolen token or session.** A push to an unprotected `main` (or any branch with an `on: push` self-hosted workflow) reaches the host.
- **Persistent runner.** A job can plant persistence or read other runners' credentials.
- **Lifecycle scripts.** `npm ci` during a deploy runs dependency scripts as the production user; reviewed lockfiles are the only mitigation.

## Controls in this repository

- `scripts/check-workflows.mjs` runs in GitHub-hosted PR CI (`npm run workflows:check`) and fails on any `pull_request_target` and on `self-hosted` or any non-literal, non-GitHub-hosted runner label in every workflow.
- No workflow uses a self-hosted runner and `deploy-prod.yml` is removed: a push or merge to `main` never reaches the host. Production deploys only through an owner-signed `prod-*` tag verified by the host-side poller ([Pull-based deploy](pull-deploy.md)).
- `pr-checks.yml` also runs on push to `main`, so the check runs the pull-based deploy requires exist on the exact commit. All its jobs use GitHub-hosted runners.

## Repository settings (owner, every repository with a runner on the host)

Repositories: `flowledger`, `flowledger_landing`, `job_scraper`, `orderkeeper`, `sezzle-calculator`, all under `RAZermenoSaracho`. Replace `<repo>` below.

| Setting | UI path | Verify |
|---|---|---|
| Fork PR approval for all external contributors | Settings > Actions > General > Approval for running fork pull request workflows from contributors > Require approval for all external contributors | `gh api repos/RAZermenoSaracho/<repo>/actions/permissions/fork-pr-contributor-approval -q .approval_policy` prints `all_external_contributors` |
| Workflow token read-only, cannot approve PRs | Settings > Actions > General > Workflow permissions > Read repository contents and packages permissions; leave "Allow GitHub Actions to create and approve pull requests" off | `gh api repos/RAZermenoSaracho/<repo>/actions/permissions/workflow` shows `read` and `false` |
| `main` ruleset | Settings > Rules > Rulesets > New branch ruleset: target the default branch, require a pull request with 0 approvals, block force pushes, restrict deletions, empty bypass list | `gh api repos/RAZermenoSaracho/<repo>/rulesets` lists it with `enforcement: active`; `git push origin HEAD:main` from a scratch clone is rejected |
| Single collaborator | Settings > Collaborators | `gh api repos/RAZermenoSaracho/<repo>/collaborators -q length` prints `1` |
| `prod-*` tag rulesets (`flowledger`) | Two tag rulesets on pattern `prod-*`: `prod-tags-create-owner-only` (restrict creations, bypass: Repository admin) and `prod-tags-immutable` (restrict updates, restrict deletions, block force pushes, no bypass) | `gh api repos/RAZermenoSaracho/flowledger/rulesets` lists both as `active` |
| `sezzle-calculator` `workflow_dispatch` | Limit it to `main` in that repository's workflow, or remove it | Review the workflow in that repository |

Zero required approvals is deliberate: a sole maintainer cannot approve their own pull request, so a required review would block every merge.

## Residual risks

- A runner that still exists executes GitHub-delivered jobs as the production user until it is unregistered; the settings above reduce but do not remove this.
- The poller runs as the production user, so its integrity depends on host access control and on installing a reviewed copy outside the repository.
- A lost signing key blocks deploys until a new key is added on the host.
- Actions are pinned to tags, not commit SHAs.

## Known limitations of the workflow policy check

`scripts/check-workflows.mjs` is a guardrail, not a boundary. It does not cover:

- External reusable workflows called through `uses:`; their jobs can set their own `runs-on`.
- Custom-label routing to a self-hosted runner; the runner allowlist (and removing the runner) mitigates it.
- Tampering: the check runs from the PR's own code, so a PR can edit it. Repository settings and removing the runner are the primary controls.
- `workflow_run` triggers, which are not blocked.
- Workflow triggers other than `pull_request_target`, which are not asserted by the check.
