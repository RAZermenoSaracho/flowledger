## Context

Facts gathered read-only on 2026-12-04 (no secrets read). The production host runs one self-hosted GitHub Actions runner per repository for five PUBLIC repositories owned by a user account (no organization, so no runner groups):

| Repo | Deploy trigger | Runner labels | `main` protection | Environment | Notes |
|---|---|---|---|---|---|
| flowledger | `push` to `main`, `runs-on: self-hosted`, runs a host script | self-hosted, macOS, X64 | classic, no PR rule, admins not enforced | none | `pr-checks.yml` is GitHub-hosted |
| flowledger_landing | `push` to `main`, `self-hosted`, runs a host script | generic | none | none | |
| job_scraper | `push` to `main`, `self-hosted`, runs a host script | generic | none | none | a host watchdog runs a script from this repo's production checkout every 5 minutes |
| orderkeeper | `workflow_run` after CI on a `main` push, `environment: production`, runs a repo script | + `orderkeeper-production` | none | `production`, no rules | |
| sezzle-calculator | `workflow_run` as above, plus `workflow_dispatch` on any ref, runs a repo script | generic | none | `production`, no rules | dispatch runs any branch's `deploy.sh` |

Common to all five: one collaborator; fork PR approval policy `first_time_contributors` (readable with `gh api repos/O/R/actions/permissions/fork-pr-contributor-approval`); default token `read`, cannot approve PRs; all actions allowed, SHA pinning not required; no repository secrets; no rulesets; no `pull_request_target` or `issue_comment` triggers; every runner is persistent, runs as the same OS user that owns every production checkout, pm2, `~/.ssh`, `~/.config/gh`, the agent credentials and `~/backups`; `sudo` needs a password.

## Findings

| # | Severity | Finding |
|---|---|---|
| F1 | Critical (latent) | A fork PR to any of the five public repos can add a workflow with `pull_request` + `runs-on: self-hosted`. With the `first_time_contributors` policy, only a first-time contributor's run waits for approval; a contributor with one merged PR runs unattended. The job then executes on the production host as the production user. Guards inside our own workflow files do not help: the attacker brings their own file. |
| F2 | High | Every runner runs as the user that owns all production data, credentials and processes of all projects on the host: one compromised job compromises everything. |
| F3 | High | Persistent runners and `_work` dirs: a job can plant persistence (launchd agents, shell profiles, runner binaries or `.credentials` of the other four runners). |
| F4 | High | `main` is unprotected in four repos and weakly protected in flowledger; a stolen token or session can push a workflow or deploy code straight to the production host. Any pushed branch carrying an `on: push` self-hosted workflow also reaches the host. |
| F5 | Medium | Deploys run `npm ci` with production access; dependency lifecycle scripts execute as the production user. Mitigated only by reviewed lockfiles. |
| F6 | Medium | sezzle-calculator `workflow_dispatch` deploys whatever ref is dispatched. |
| F7 | Medium | The runner watchdog executes a script from the job_scraper production checkout every 5 minutes with the owner's `gh` credentials: whatever lands on that repo's `main` runs on the host. |
| F8 | Low | Deploy workflows lack `permissions`, repository/ref guards and concurrency; actions are pinned to tags, not SHAs. |

## Goals / Non-goals

Goals: no GitHub-triggered job executes on the production host; the host deploys only an authenticated, immutable, owner-approved revision of `main` that passed GitHub-hosted CI; production credentials never leave the host; deploys keep their health checks and a rollback path; the current deploy keeps working until the replacement is proven.

Non-goals: changing the deploy script's build/migrate/restart behaviour; moving repos to an organization; making repos private; hardening the other four repositories inside this repository's PR (they get their own PRs).

## Decisions

### D1. Immediate protection: settings first (owner, all five repos)

Layered, because the approval gate alone is not sufficient (F1 shows a returning contributor bypasses it, and approval relies on spotting a malicious diff):

1. Fork PR approval: `all_external_contributors`.
2. A `main` ruleset: pull request required (0 approvals: a sole maintainer cannot approve their own PR, so a required review or CODEOWNERS review would block every merge), block force pushes and deletions, no bypass actors.
3. Workflow token stays `read`, cannot approve PRs.
4. A tag ruleset on `prod-*` (flowledger now, others when they migrate): only the owner may create; update and deletion blocked.
5. sezzle-calculator: restrict `workflow_dispatch` to `main` in its workflow (repo PR there) or remove it.

These reduce F1/F4/F6 immediately but leave F2/F3 (any job that does run has the whole host). Only D2 removes the runner exposure.

### D2. Target: pull-based deploy, no runner on the host

```
 developer -> PR -> main (ruleset) -> GitHub-hosted CI on the main commit
 owner     -> signed tag prod-YYYYMMDD-N on that commit (explicit promotion)
 host      -> launchd interval job (outbound HTTPS only)
                1 git ls-remote / fetch tags + main (anonymous, public repo)
                2 pick newest prod-* tag not yet deployed
                3 verify: tag signature by a host-held allowed signer key
                          commit reachable from origin/main
                          commit descends from the deployed commit (no silent rollback)
                          tag name never seen pointing elsewhere (no moved tags)
                          GitHub-hosted check runs on that SHA all succeeded
                4 lock, fast-forward the production checkout to exactly that SHA,
                  run the existing deploy script, health checks
                5 record state (tag, SHA, result) and log; never retry a failed SHA automatically
```

- Authentication and authorization: the signed tag is the owner's approval of one specific commit. The allowed-signers file lives on the host outside any checkout (`~/.config/flowledger-deploy/allowed_signers`), so repository content cannot add a trusted key. `git verify-tag` with `gpg.format=ssh` uses the system OpenSSH; no new dependency.
- Integrity and immutability: git object IDs bind the tag to the exact tree; the host checks out that SHA, not a branch tip, and verifies `HEAD` equals it after the deploy script's git steps.
- Replay protection: state file records every deployed tag and SHA; a seen tag is never redeployed; a tag that reappears with a different target is rejected and reported; the target must descend from the currently deployed commit. Rolling back is a deliberate local command run by the owner on the host (`--rollback <tag>`), never triggered remotely.
- Trigger security: no inbound port, no webhook, no secret. The trigger is the poll (every 2 minutes); the only remote input is git data and the public check-runs API response, both verified.
- Credential scope: none added. Fetching and the check-runs API are anonymous on public repos (rate limit 60/h is enough because the API is called only when a new candidate tag appears). Production `.env` files stay where they are.
- OS privileges: the job runs as the user that owns production today (no change in privilege for the deploy itself), but no third-party code runs on the host any more except the reviewed `main` commit being deployed. Optional later step: a dedicated deploy user.
- Failure recovery: a failed verification logs and skips; a failed deploy leaves state `failed` for that SHA (no retry loop), keeps the previous processes where the deploy script stopped, and the database backup the deploy script already takes is the restore point. Health check failure is reported, not auto-rolled-back (automatic migration rollback is unsafe).
- Minimal complexity: one bash script plus one launchd plist; the existing deploy script is reused with one small, approved change: accept `DEPLOY_SHA` and fast-forward to it instead of `git pull`.
- Reference implementation and tests live in the repo (`ops/pull-deploy/`), but the host runs a reviewed copy installed into `~/scripts/` by the owner, so a later malicious commit cannot change the verifier that guards it.

Rejected: webhook from GitHub-hosted CI to the host (needs an exposed endpoint and a secret); GitHub "verified" status via API as the only check (trusts a token-bearing API call instead of local verification); deploying the `main` tip automatically (no explicit approval, a stolen token deploys); ephemeral or JIT runners (need an orchestrator, still execute GitHub-delivered jobs on the host); a dedicated runner user as the end state (still runs GitHub-scheduled jobs on the production host; kept only as fallback).

### D3. Interim hardening while the runner still exists (this repo)

Additive and behaviour-preserving for `push` to `main`: job guard (`github.event_name == 'push' && github.ref == 'refs/heads/main' && github.repository == 'RAZermenoSaracho/flowledger'`), `permissions: contents: read`, `concurrency` without cancel. Not yet: a custom label or `environment` (a label that the runner lacks queues the deploy forever; referencing a missing environment creates it, which is a settings change). A workflow policy check in PR CI fails if any workflow other than the deploy uses `self-hosted` or if any workflow uses `pull_request_target`. GitHub-hosted CI also runs on `push` to `main` so the host can require checks on the exact commit.

### D4. Other repositories

Each repository gets its own plan and PR in its own repository after owner approval; nothing is changed there from this change. Per repo: settings D1; then migrate to the same pull-based pattern (one launchd job per project, each with its own state and allowed signers) or, for repos whose deploy scripts live in the repo (orderkeeper, sezzle-calculator), first move the deploy script to a host-held copy. The watchdog (F7) is retired once the job_scraper runner is removed; until then it should run a host-held copy instead of the production checkout's script.

## Migration plan (each step needs explicit owner approval where marked)

1. Owner, now: D1 settings on all five repos (approval-gated). Verify with the commands in tasks 1.x.
2. Merge this repo's PR (D3 + reference implementation + tests + docs) to `razs_ai`; promotion to `main` later with a normal release; the current runner deploy keeps working (verify with a docs-only promotion).
3. Owner (approval): create the signing key on the owner's machine, put its public key in the host allowed-signers file, add the `prod-*` tag ruleset.
4. Owner (approval): install `~/scripts/flowledger-pull-deploy.sh` and the launchd job in `--dry-run` mode; for the next releases it logs the decision it would take while the runner still deploys. Compare decisions with actual deploys.
5. Owner (approval): change `~/scripts/deploy-flowledger-prod.sh` to honour `DEPLOY_SHA`; switch the launchd job to live mode; remove `deploy-prod.yml` in the same release so only one mechanism deploys (avoid double deploys). First live release: tag, watch the log, health checks, data fingerprint.
6. Owner (approval): after one successful pull deploy, unregister and uninstall the flowledger runner; verify `actions/runners` total_count is 0.
7. Repeat 3-6 per other repository through their own changes.

Rollback at any step: steps 1-4 are reversible in settings or by unloading the launchd job; in step 5 restore the backed-up deploy script and the workflow (the runner is still registered until step 6), or run the deploy script by hand on the host.

## Risks / Trade-offs

- Forgetting to tag after merging to `main` means nothing deploys: that is the intended explicit promotion; the runbook makes tagging the release step.
- A lost signing key blocks deploys until a new key is added on the host (local, owner-only operation).
- The poller runs as the production user, so its own integrity depends on host access control; it is installed from a reviewed copy and is small enough to audit.
- During step 4 both mechanisms exist; the dry-run never executes the deploy script.

## Open questions

- Signing key location (recommendation: owner's laptop or hardware key, not the production host).
- Whether to retire the runner watchdog before the job_scraper migration (recommendation: point it at a host-held copy now).
