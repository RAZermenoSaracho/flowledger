# Development workflow

How a change moves from idea to released, written for human contributors and coding agents alike. It is the canonical source for the rules summarized in the root [`AGENTS.md`](../../AGENTS.md). Setup and commands are in the [Development guide](README.md), test rules in [Testing](testing.md), comment and naming rules in [Code style](code-style.md), and release mechanics in [Deployment](../operations/deployment.md).

This page is generic on purpose: the repository is public. Tracker identifiers, host details and personal tooling preferences live in untracked local files, never here.

## Branch model

- `razs_ai` is the integration branch. All work lands there through pull requests.
- `main` is the release branch. A signed `prod-*` tag on `main` triggers a production deployment, so `main` only receives approved promotions of `razs_ai`.
- Work on a short-lived branch (or worktree) created from `razs_ai`. Never commit directly to `main`.

## Planning gate (OpenSpec first)

Every feature, bug fix or behavior-changing refactor starts with an exploration and an OpenSpec proposal under `openspec/changes/<name>/` (proposal, specs, design when needed, tasks).

1. `/opsx:explore` to investigate and clarify.
2. `/opsx:propose` to write the change artifacts.
3. **Explicit owner approval of the proposal.** No implementation code is written or pushed before it. A pull request, an agent's opinion or a stage move in the tracker is never approval.
4. `/opsx:apply` to implement the approved tasks.
5. `/opsx:archive` after the change is released.

One tracked task may map to several OpenSpec changes when each is independently reviewable; the task references all of them. Current behavior lives in `openspec/specs/`, active proposals in `openspec/changes/`, history in `openspec/changes/archive/`.

## Definition of Done

A behavior-changing pull request includes, **in the same PR**:

1. Updated automated tests for every changed `controllers/`, `services/`, `utils/`, `hooks/` or `components/` file (see [Testing](testing.md)), including a regression test for every bug fix that fails before the fix whenever feasible ([policy](testing.md#regression-tests-for-bug-fixes)). Frontend changes include responsive and overflow verification at appropriate viewports.
2. Updated canonical domain documentation under `docs/domains/`, `docs/architecture/` or `docs/integrations/` for the behavior that changed.
3. Updated `docs/api/` when a REST, `/v1` or MCP contract changes (endpoint, field, error, tool).
4. Updated `docs/operations/` when deployment, infrastructure, workers or environment variables change.
5. Updated `openspec/specs/` when requirements change (normally through the archived change).

`README.md` changes only when high-level features or setup change. Deferring documentation to a later task requires explicit owner approval, recorded in the task tracker. A PR that changes the observable behavior of a documented domain without touching its page is incomplete.

Before a change is considered done, also run `npm run typecheck`, `npm run lint`, `npm run test` and `npm run docs:check`, and validate OpenSpec with `openspec validate --all`.

### What CI covers

Every PR into `razs_ai` or `main`, and every push to `main`, runs two workflows on GitHub-hosted runners:

- `.github/workflows/pr-checks.yml`: `docs` (docs links, workflow policy, script tests, deploy-script fixture test, OpenSpec validation) and `responsive` (web typecheck, route inventory, Playwright suite).
- `.github/workflows/ci.yml`: `static` (lint, typecheck of all workspaces), `build`, `unit`, `integration` (Docker-backed API suites, 2 shards), `migrations` (clean `migrate deploy`, drift check against `schema.prisma`, upgrade from the base revision's migrations), `security` (advisory `npm audit`), and `gate`.

`gate` runs `if: always()` and fails unless every other `ci.yml` job is `success`, so a failed, cancelled or skipped job never reads as green. `ci.yml` cancels superseded runs only on pull requests; a cancelled run on `main` would block that commit's production deploy. Coverage matrix and exclusions: [testing](testing.md#ci-coverage-matrix). Locally, still run the checks for what you touched; the full Docker-backed suite is optional because CI runs it.

The `required-checks` repository ruleset, maintained by the owner, requires `gate`, `docs` and `responsive` (from GitHub Actions) on `razs_ai` and `main`; branches need not be up to date, and there are no bypass actors. It also rejects a direct push of a commit that has not passed them, so changes reach both branches through pull requests. The production poller separately lists its required checks in `REQUIRED_CHECKS` ([pull-deploy](../operations/pull-deploy.md)).

#### When a required check never reports

A PR stays at "Expected" and cannot be merged when a workflow did not run for its head commit. Fix the cause:

- **`[skip ci]` (or another skip marker) in the head commit message:** push a new commit without it. Never put the marker on a commit that will head a PR.
- **Merge conflicts:** GitHub runs no `pull_request` workflows on a conflicted PR; resolve the conflicts.
- **Cancelled or failed run, or a GitHub Actions outage:** re-run the workflow, or push a new commit.
- **A job or workflow was renamed or removed:** the ruleset still expects the old name; the owner updates the ruleset together with that change.

As a last resort, and only with the owner's explicit approval, the owner sets the `required-checks` ruleset to Disabled (repository Settings > Rules > Rulesets), merges, and sets it back to Active.

## Atomic pull requests and task isolation

- A PR contains one coherent change. Do not bundle unrelated features or opportunistic refactors; log findings outside the current scope in the tracker instead.
- Only one tracked task is in active implementation or staging acceptance at a time. While a task awaits acceptance, no other task's changes are merged to `razs_ai` or deployed to staging.
- Parallel agents work only on independent subtasks of the active task, read-only investigation, or separately approved tasks in separate worktrees and PRs. Two agents never edit the same files concurrently.

## Review and acceptance gates

1. **Verification:** tests, lint, typecheck, `docs:check` and OpenSpec validation pass locally.
2. **Independent review:** a reviewer that did not write the change checks conventions (code-reviewer) and, for auth, provider, webhook or user-data changes, security (security-auditor). Resolve findings before merge.
3. **Merge to `razs_ai`** by pull request.
4. **Acceptance:** when the change is user-visible, it is deployed to the staging environment and the owner accepts it against the task's acceptance criteria.
5. Documentation, tests and specs are verified as part of review, not afterwards.

## Release promotion

Promoting `razs_ai` to `main` is a separate, explicit step.

- It needs the owner's explicit approval for that specific promotion; an earlier approval does not carry forward.
- Back up production first (see [Deployment](../operations/deployment.md#backups)). Staging is disposable and needs no backup.
- Promotions run CI by default. Skipping CI with `[skip ci]` is allowed only for documentation-only promotions and only with explicit owner approval for that promotion. The marker goes only in the merge commit message: in the PR's head commit it leaves the required checks unreported and the PR unmergeable.
- After the deploy, verify health, then close the task, archive the OpenSpec change and clean up.

## Cleanup and checkout hygiene

When a task is finished, leave the repository tidy:

- Look before deleting. Remove only the branches and worktrees created for the task whose commits are merged into `razs_ai`, locally and on the remote. Keep unmerged or unrelated branches, worktrees and user changes, and report them.
- Stop temporary processes and delete temporary files and clones.
- Never end in a detached HEAD: finish with `git switch razs_ai`, fast-forward from the remote, and a clean `git status`.
- Never print or commit secrets, and never stage untracked local instruction files.

## Backlog

Pending work (defects, enhancements, technical debt, out-of-scope findings) is tracked in the project's external issue tracker. Never create roadmap, known-issues, backlog or TODO Markdown files. If the tracker is unavailable, report the blocker instead of keeping a shadow list.

Newly found correctness issues are investigated and fixed alongside planned work, not left in the backlog.

## Agent instruction files

- `AGENTS.md` is the single canonical, tool-neutral rule set. Root `CLAUDE.md` only imports it (`@AGENTS.md`) and adds Claude Code specifics; no rule is copied into it. Codex and other agents read `AGENTS.md` directly.
- Tracked instruction files (`AGENTS.md`, `CLAUDE.md`, the workspace `CLAUDE.md` files, `.claude/**`) must work on a fresh clone: no secrets, private hostnames, absolute machine paths, process-manager names, private tracker identifiers or personal orchestration preferences, and no dependency on an untracked file. Each rule is stated once and linked to its canonical page.
- Owner- and machine-specific instructions go in an untracked root `CLAUDE.local.md`, which is gitignored and must never be staged. It may or may not exist on a given clone.
