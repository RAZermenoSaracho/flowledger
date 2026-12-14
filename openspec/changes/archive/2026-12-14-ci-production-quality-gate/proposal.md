## Why

Odoo #229: production is gated only by the `docs` and `responsive` jobs. PR CI and the `main` push run no lint, no shared or API typecheck, no API typecheck/build, no unit tests, no Postgres-backed integration or e2e tests, no Prisma migration check and no dependency or secret scan (`AGENTS.md` says this explicitly and tells agents to run them locally). A regression in money, auth, settlement, `/v1`, MCP, time zone or import logic, or a broken migration, can therefore reach a signed `prod-*` tag with green checks. The deploy poller already refuses any commit with a failed, pending or cancelled check run, so every job added to the `main` workflow becomes a production gate automatically; the missing piece is the jobs themselves, a stable required-check set, and branch rules that enforce it before merge.

## What Changes

- Add GitHub-hosted jobs, in one workflow with a final aggregate `gate` job: static (lint, typecheck all workspaces), build, unit tests (shared, API, web, database QA), Docker-backed API integration and e2e tests (existing testcontainers setup, no service container), a Prisma migration check on ephemeral Postgres (clean `migrate deploy`, `migrate diff` drift check, upgrade path from the base branch's migrations), and a lightweight security job (production-dependency `npm audit` at a threshold; secret scanning stays a repository setting).
- Keep `docs` (the poller's `REQUIRED_CHECKS`), `responsive`, `Agent skills check`, OpenSpec validation, workflow policy, script tests and the pull-deploy fixture test unchanged.
- Make `main` pushes run the same jobs as PRs, and stop `cancel-in-progress` from cancelling runs on `main` (a cancelled run blocks that commit's deploy).
- Document a coverage matrix with deliberate exclusions, runtimes measured from real runs, and how each failure and cancellation blocks merge and deploy.
- Prove detection with a throwaway, never-merged branch that injects a failing test, a failing migration and a failing lint rule.

Out of scope: staging or production deploy automation, self-hosted runners, new test frameworks, coverage-threshold enforcement in CI, paid scanners, changes to the poller's trust rules.

## Capabilities

### New Capabilities
- `ci-quality-gate`: required CI jobs and their gating of merges and production deploys.

## Impact

- `.github/workflows/` (new `ci.yml` or extension of `pr-checks.yml`), `scripts/check-workflows.mjs` (policy keeps passing), `docs/development/testing.md`, `docs/development/workflow.md`, `docs/operations/ci-security.md`, `docs/operations/pull-deploy.md` (required-check list), `AGENTS.md` sentence about CI coverage.
- Repository settings (owner decision): rulesets for `main` and `razs_ai`; host `REQUIRED_CHECKS`.
- No application code, schema or data changes.
