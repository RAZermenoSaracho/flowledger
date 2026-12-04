## Context

Facts gathered read-only on 2026-12-04 (no secrets read):

- Repository owner type is `User` and the repo is public. Runner groups and per-workflow runner access require an organization, so they are NOT available.
- One repo runner, `flowledger-prod-runner`, online, labels `self-hosted`, `macOS`, `X64`; persistent (not ephemeral); runs as the owner account, the same account as pm2 and `~/production/flowledger`. Four more runners for other repositories run under the same account on the same host, as launchd services, plus a watchdog.
- Workflows on any branch: `deploy-prod.yml` (push to `main`, `runs-on: self-hosted`, no `permissions`, no guard, runs `~/scripts/deploy-flowledger-prod.sh`: git pull, `npm ci`, pg_dump, `prisma migrate deploy`, build, pm2 restart) and `pr-checks.yml` (`pull_request`, GitHub-hosted `ubuntu-24.04`, `contents: read`). Actions use major tags (`@v4`), not SHAs. No `pull_request_target`, `workflow_run`, or `issue_comment` triggers exist. `agent-skills-check.yml` appears only on branch `chore/209-skills-dedup`, not on `main`.
- Settings: Actions allowed for all actions, `sha_pinning_required: false`; default token `read`, cannot approve PRs (good); no environments; no rulesets; `main` has classic protection but not `enforce_admins`, and the PR requirement was not shown in the response; `razs_ai` unprotected; 1 collaborator. The fork-PR approval setting returns 422 on a public repo, so it must be checked in the UI.

## Findings

| # | Severity | Finding |
|---|---|---|
| F1 | Critical | A fork PR can add or edit a workflow with `pull_request` + `runs-on: self-hosted`; if run (approval is the only gate, current value unverified), it executes attacker code on the production host as the production user. |
| F2 | High | Runner runs as the account that owns production code, pm2, backups and database access; compromise equals production compromise. |
| F3 | High | Persistent runner and shared `_work` dir: a malicious job can plant persistence (launchd, shell profile, runner tampering) that survives the job. |
| F4 | High | Four other repository runners share the account and host, widening the blast radius. |
| F5 | Medium | Deploy runs `npm ci` from `main` on the host; a malicious dependency or lifecycle script runs as the production user. Needs reviewed lockfile changes. |
| F6 | Medium | `main` protection does not enforce admins and no CODEOWNERS covers `.github/`; a compromised owner or collaborator credential can push a workflow straight to `main`. |
| F7 | Low | `deploy-prod.yml` has no `permissions`, no repo/ref guard, generic label; actions pinned to tags. |
| F8 | Info | No `pull_request_target`/`workflow_run` use; default token is read-only. Good. |

## Decisions

Layered, smallest effective first. Guards inside the deploy workflow, a custom label, and a `production` environment do NOT stop F1: an attacker writes a new workflow in the fork, so they cannot be the primary control. They are cheap defense in depth only. What actually blocks F1 is (a) the approval gate, (b) not having a runner registered to a public repo, or (c) isolating what the runner can reach.

1. Layer 1, settings (owner, no code): require approval for all outside contributors; require PRs on `main` with enforce-admins; confirm only the owner is a collaborator; enable 2FA. Cheapest, closes the unattended path, but leaves "owner approves a malicious run" as residual risk.
2. Layer 2, repo workflow edits: guard deploy job with `if: github.event_name == 'push' && github.ref == 'refs/heads/main' && github.repository == 'RAZermenoSaracho/flowledger'`, `permissions: contents: read`, a `production` environment restricted to `main`, a custom runner label alongside `self-hosted`, SHA-pinned actions, CODEOWNERS for `.github/`.
3. Layer 3, isolation (owner decision, recommended end state): replace the runner with a pull-based deploy. A launchd job on the host fetches `main`, verifies the commit is signed or on a verified tag, and runs the existing deploy script; then remove the runner registration. This needs no inbound access, no secret, and removes F1-F4 for this repo. Fallback if a runner is kept: run it as a dedicated low-privilege account with sudo-less access limited to a deploy wrapper, one account per runner.

Rejected: making the repo private (changes the project posture; revisit only if the owner wants it); GitHub-hosted runner calling a webhook on the host (needs a secret and an exposed endpoint); ephemeral JIT runners (needs an orchestrator, over-built for one host); organization runner groups (needs moving the repo to an organization).

## Manual owner steps (GitHub UI) with verification

1. Settings, Actions, General, "Approval for running fork pull request workflows from contributors": choose "Require approval for all external contributors". Verify: UI shows the choice; the API returns 422 for this setting on public repos, so confirm via a test fork PR from a second account that its checks wait for approval.
2. Same page, Workflow permissions: keep "Read repository contents and packages permissions" and keep "Allow GitHub Actions to create and approve pull requests" unchecked. Verify: `gh api repos/RAZermenoSaracho/flowledger/actions/permissions/workflow` returns `read` / `false`.
3. Settings, Actions, General, Actions permissions: optionally "Allow owner, and select non-owner, actions" and enable "Require actions to be pinned to a full-length commit SHA". Verify: `gh api repos/RAZermenoSaracho/flowledger/actions/permissions` shows `sha_pinning_required: true`. Enable only after the SHA-pinning repo task merges.
4. Settings, Rules, Rulesets (or Branches): `main` requires a pull request, blocks force pushes and deletions, applies to administrators, requires CODEOWNERS review. Verify: `gh api repos/RAZermenoSaracho/flowledger/rulesets` lists it with enforcement `active`, or `.../branches/main/protection` shows `enforce_admins.enabled: true`.
5. Settings, Collaborators: confirm only the owner. Verify: `gh api repos/RAZermenoSaracho/flowledger/collaborators -q length` returns 1.
6. Settings, Environments: create `production`, deployment branches limited to `main`. Verify: `gh api repos/RAZermenoSaracho/flowledger/environments`.
7. Host (layer 3): either create the dedicated runner account and re-register the runner, or install the pull-based deploy job and remove the runner under Settings, Actions, Runners. Verify: `gh api repos/RAZermenoSaracho/flowledger/actions/runners` shows the expected runner or `total_count: 0`; `ps -o user= -p <Runner.Listener pid>` shows the dedicated account.

## Repo changes after approval

- `deploy-prod.yml`: job guard, `permissions: contents: read`, `environment: production`, `runs-on: [self-hosted, flowledger-prod]`, `concurrency` group to prevent overlapping deploys, `workflow_dispatch` only if the owner wants dry runs (default: no).
- `pr-checks.yml`: SHA-pin actions; add a lint that fails if any workflow other than the deploy workflow contains `self-hosted` (script in `scripts/`, run in `pr-checks.yml` docs job).
- `.github/CODEOWNERS` covering `.github/` and the deploy script reference.
- Short CI-security note in `docs/`.

## Risks and rollback

- A wrong label or environment rule would leave the deploy job queued, so production would not update. The runner label is added at registration before the workflow edit lands (additive: keep `self-hosted` in `runs-on`). Rollback: revert the workflow commit; the host script is unchanged, and the manual fallback is running `~/scripts/deploy-flowledger-prod.sh` by hand on the host.
- Branch rules can block the owner's own merge flow; test on a docs-only promotion first.
- Pull-based deploy adds a new component; keep the runner until one pull-based deploy succeeds, then remove it.
- Test plan: apply each step separately, then promote a docs-only change to `main` and confirm the deploy run succeeds and `pm2` services stay online. Do not restart or alter production outside that normal deploy.

## Open questions

- Are the other four repositories public (they share the runner account)?
- Is the owner willing to go pull-based, or must a runner stay?
- Should `main` protection require status checks from `pr-checks`?
