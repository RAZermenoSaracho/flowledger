## Current state (inventory, 2026-12-12)

| Workflow / job | Trigger | Content | Measured runtime |
|---|---|---|---|
| `PR checks` / `docs` | PR to `razs_ai`/`main`, push `main` | docs links, workflow policy, script tests, pull-deploy fixture test, `openspec validate --all` | 12 s (run 49015419500) |
| `PR checks` / `responsive` | same | `npm ci`, shared build, **web typecheck only**, route inventory test, Playwright install, responsive suite | 14 m 13 s |
| `Agent skills check` / `check` | PR only (not push) | `check-agent-skills.mjs` | 11-21 s |

Run level: PR checks takes 13-14 min wall, dominated by `responsive`. Concurrency `pr-checks-${{ github.ref }}` with `cancel-in-progress: true` applies to `main` pushes too.

Repository rules: ruleset `protect-main` (pull request required, no force push or deletion, no bypass) with **no required status checks**; classic protection on `main` shows no required checks either; `razs_ai` has no protection or ruleset. Tag rulesets `prod-tags-create-owner-only` and `prod-tags-immutable` are active. So today nothing in GitHub forces any check to pass before merge; only the host poller enforces checks, at deploy time.

Production gate (poller, `ops/pull-deploy/flowledger-pull-deploy.sh`, `docs/operations/pull-deploy.md`): a commit is deployable only when its check-runs `total_count > 0`, the page holds all runs, every run is `completed` with `success`, `skipped` or `neutral`, and each name in `REQUIRED_CHECKS` (default `docs`) is `success`. Therefore `cancelled`, `failure`, `timed_out`, `action_required` and `stale` block. A job skipped because a dependency failed is acceptable to the poller, but the failed dependency itself blocks. A commit with only skipped runs would pass, which is why the `gate` job below is also listed in `REQUIRED_CHECKS`. The poller only reads check runs on the exact commit, so jobs must run on `push` to `main`, not only on PRs (the merge commit has its own runs).

Local tooling reality: root `npm test` runs shared, API, web and `test:qa` (`vitest run --root database`). API vitest `maxWorkers: 2`, unit tests use `mockDeep<PrismaClient>`; 40 integration and 2 e2e files plus module route tests start one `postgres:16-alpine` testcontainer each via `startTestDatabase()` (`apps/api/src/tests/helpers/testDatabase.ts`), which also runs `prisma migrate deploy`. GitHub-hosted `ubuntu-24.04` has Docker preinstalled, so testcontainers works with no `services:` block and no code change. 22 migrations exist.

## Gaps

1. No lint in CI (`npm run lint`, `--max-warnings 0`).
2. No API or shared typecheck, and no API build (only web typecheck).
3. No shared, API or web unit tests (only the route inventory test), and no database QA tests.
4. No Postgres-backed integration or e2e tests (auth, financial isolation, settlements, `/v1`, MCP, time zone, imports).
5. No migration validation: no clean `migrate deploy`, no schema-vs-migrations drift check, no upgrade path.
6. No full build (`npm run build`) of the three workspaces.
7. No dependency advisory or secret scanning (no Dependabot or code scanning config in `.github`).
8. No required status checks on `main` or `razs_ai`; merges are not gated by GitHub.
9. `cancel-in-progress` can cancel a `main` run, leaving a commit with a cancelled check and no deploy until another push.
10. Agent skills check does not run on `main` push (harmless: it is not a deploy gate today; kept as is).

## Target job graph

One new workflow `ci.yml` (same triggers as `pr-checks.yml`: PR to `razs_ai`/`main`, push `main`), `permissions: contents: read`, GitHub-hosted `ubuntu-24.04`, Node 22, `actions/setup-node` with `cache: npm` (keyed on `package-lock.json`, restore-only semantics; no cache of build outputs or `node_modules`), `npm ci` per job. Concurrency `ci-${{ github.ref }}` with `cancel-in-progress: ${{ github.event_name == 'pull_request' }}`; `pr-checks.yml` gets the same expression.

```
docs ─────────────────────────────┐   (existing, unchanged)
responsive ───────────────────────┤   (existing, unchanged)
static  (lint, typecheck x3)      ├──► gate (if: always(), needs all)
build   (shared→api→web)          │
unit    (shared, api, web, db QA) │
integration (API src/tests/integration, e2e, module route tests; 2 shards)
migrations (empty deploy, diff, upgrade path)
security (npm audit, secret scan) ┘
```

All jobs are independent and run in parallel (no `needs` between them, so a lint failure does not hide an integration failure). Only `gate` has `needs`. `gate` steps: `if: always()`, then fail unless `needs.*.result` are all `success` (a shell loop over `toJSON(needs)`); it never treats `skipped` or `cancelled` as success.

Job details and estimates (estimates, to be replaced by measurement in task 1.1; public repo, so 4 vCPU / 16 GB):

| Job | Commands | Est. |
|---|---|---|
| `static` | `npm ci`, shared build, `npm run lint`, `npm run typecheck` | 3-4 min |
| `build` | `npm run build` | 3-4 min |
| `unit` | shared build, `npm run test -w @flowledger/shared`, API unit tests excluding Docker suites, web, `npm run test:qa` | 5-7 min |
| `integration` (2 shards) | `npx vitest run --shard=N/2` over the Docker-backed files with `maxWorkers: 2` | 8-12 min per shard (container start per file ~10-20 s plus tests) |
| `migrations` | `services: postgres:16-alpine`; `prisma migrate deploy` on empty DB; `prisma migrate diff --from-migrations database/prisma/migrations --to-schema-datamodel database/prisma/schema.prisma --shadow-database-url <db> --exit-code`; upgrade path: checkout base ref's `database/prisma/migrations`, `migrate deploy`, then checkout head migrations, `migrate deploy` | 2-3 min |
| `security` | `npm audit --omit=dev --audit-level=<owner>`, secret scan | 1-2 min |

Wall time on PRs is the slowest job: about 14 min (`responsive`, unchanged) versus 14 min today, so the added checks fit inside the existing wall time if estimates hold. Billed minutes roughly triple (about 45-60 min per run); free for a public repository. The unit/integration split relies on directory (`src/tests/integration`, `src/tests/e2e`, `*.routes.test.ts`), so the API test script gets two npm scripts (`test:unit`, `test:docker`) rather than new tooling. If `routes.test.ts` files are Docker-backed they go to `integration`; the task verifies this by reading the files.

Caching: only the npm download cache through `setup-node`; Playwright browsers are not cached (existing behavior). Prisma engines come with `npm ci`. Docker image `postgres:16-alpine` is pulled per shard (about 10 s).

## Coverage matrix

| Area | Covered by |
|---|---|
| Shared Zod schemas and contract | `unit` (shared), `static` (typecheck) |
| API auth, ownership, financial isolation | `integration` (`financialIsolation`, `authHardening`, `settlementIsolation`, `oauth`, `publicIdentity`) |
| Financial correctness (settlements, shared expenses, multi-currency, credit cards) | `integration`, `e2e` journeys, `unit` services |
| Time zone and datetime | `unit` utils, `integration` (`unifiedTransactionDatetime*`) |
| Imports (Syncfy staging, batch import, fixtures) | `unit`, `integration` (`batchImport`) |
| `/v1` REST | `integration` (`v1.*`) |
| MCP | `integration` (`mcp.*`) |
| Notifications and queue | `integration`, `unit` |
| Prisma migrations and schema drift | `migrations` |
| Web components, hooks, routes | `unit` (web), `static`, `build` |
| Responsive and overflow | `responsive` (unchanged) |
| Documentation, OpenSpec, workflow policy, deploy script | `docs` (unchanged) |
| Agent skills layout | `Agent skills check` (PR only) |
| Dependencies and secrets | `security` |

## Deliberate exclusions

- Coverage thresholds (`test:coverage`) are not enforced in CI: they are tier-based, noisy, and the rules say not to chase them. Revisit if the owner wants a floor.
- Real Syncfy, Google OAuth, Twelve Data and web-push calls: external, non-deterministic; contract fixtures cover them.
- Production or staging data and any data-restore test: no production access from CI; the upgrade path uses an empty-data database only. A data-bearing upgrade test needs owner-approved synthetic fixtures and is a follow-up.
- Full browser E2E against a running API+web stack: not present today; the responsive suite covers layout only. Proposed as a later Odoo task only if a gap shows.
- Windows or macOS runners, multiple Node versions: Node 22 only (`.nvmrc`).
- Agent skills check on `main` push: no deploy impact.
- Container or image scanning, SAST (CodeQL): no deploy artifact in CI; CodeQL optional (decision 6).

## How failures and cancellations block

- Merge: `gate` is a required status check in rulesets for `main` and `razs_ai` (owner action). Until then merges are not blocked by GitHub, which is the current state.
- Deploy: the poller already rejects any non-success/skipped/neutral run on the SHA, so a failed or cancelled job on the `main` push blocks that SHA, and `gate` in `REQUIRED_CHECKS` guarantees the new jobs actually ran (a missing `gate` makes the poller `WAIT`). After the first release containing these jobs, the host `REQUIRED_CHECKS` is changed to `docs gate`; before it, a commit with older runs would not be blocked on `gate`.
- Cancellation: concurrency cancels only PR runs; `gate` fails on any `cancelled` dependency; a cancelled `main` run is recovered by re-running the workflow (same SHA), not by a new tag.
- Transitional note: `REQUIRED_CHECKS=docs gate` makes commits created before this change undeployable if they are not re-run. Release the first CI-gated commit before changing the host setting.

## Proving detection

On a throwaway branch `razs/229-ci-proof` (never merged, deleted after), open a draft PR into `razs_ai` with these commits, one per proof, and record each run URL:
1. a failing API integration assertion (expect `integration` and `gate` red);
2. a migration with invalid SQL (expect `migrations` red; the clean-database check);
3. `schema.prisma` edit without migration (expect the drift check red);
4. a lint error and a type error (expect `static` red);
5. manual `gh run cancel` on a running `main`-style job (on the branch, using a `workflow_dispatch`-free path: cancel during the draft PR run, check `gate` red);
6. a poller fixture run (`CI_JSON_FILE`) with the recorded check-runs JSON of a red run, expecting rejection (extends `ops/pull-deploy/tests/pull-deploy.test.sh` by one case).
The same commits are not pushed to `main` or `razs_ai`; the draft PR proves PR-level detection and the `CI_JSON_FILE` case proves the deploy rule.

## Owner decisions

1. **Branch rules.** Add `gate` as a required status check to the `main` ruleset and create/extend a ruleset for `razs_ai` requiring `gate`, `docs`, `responsive` (strict up-to-date off). Recommend yes, applied after the first green run so the check name exists. Agents cannot change settings.
2. **Host `REQUIRED_CHECKS`.** Change to `docs gate` after the first CI-gated release. Recommend yes.
3. **Integration tests on every PR or only on `main`/release PRs.** Recommend every PR to `razs_ai` and `main`: free minutes, parallel to `responsive`, no added wall time, and failures surface before merge rather than at release. Fallback: path-filtered PR runs with a mandatory run on `main`; rejected because a `skipped` job reads as green.
4. **`npm audit` threshold.** Recommend `--omit=dev --audit-level=high` (production deps only, fail on high and critical); moderate stays informational.
5. **Secret scanner.** Recommend GitHub-native secret scanning with push protection (repository setting, free for public repos) plus a small `gitleaks` CLI step in `security` only if the owner wants a CI-visible check; no paid or third-party service. Default in this proposal: native only, no new action.
6. **CodeQL.** Recommend not now (noise, minutes); optional later.
7. **CI time budget.** Recommend a wall-clock target of 15 min per PR run and job `timeout-minutes` of 30 (integration 25).
8. **Dependabot.** Recommend security updates only (repository setting), no version-update PR noise.
