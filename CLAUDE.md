# FlowLedger — Claude Code Guide

FlowLedger is a web-first personal finance platform built as an npm workspaces monorepo: bank-account aggregation through provider integrations (currently Syncfy), personal and shared transactions, debts and group settlements, and financial reports. The long-term goal is a provider-agnostic financial operating system for individuals and small groups. Start at [`docs/README.md`](docs/README.md) for all documentation.

## Monorepo layout

```
apps/api/         Express + TypeScript REST API (see apps/api/CLAUDE.md)
apps/web/         React + Vite SPA (see apps/web/CLAUDE.md)
packages/shared/  Shared Zod schemas, types, constants (see packages/shared/CLAUDE.md)
database/         Prisma schema, migrations, seed (see database/CLAUDE.md)
docs/             Canonical documentation, indexed by docs/README.md
openspec/         Active proposals (changes/), current behavior (specs/), history (changes/archive/)
```

## Run and verify

Node `>=22.13` (see `.nvmrc`). Copy `.env.example` to `.env` and fill it in. Setup, all commands and environment variables: [`docs/development/README.md`](docs/development/README.md).

```bash
npm run dev          # builds shared, then runs API + notification worker + web
npm run typecheck    # all workspaces
npm run lint         # ESLint across the monorepo
npm run test         # all test suites
npm run docs:check   # documentation links and references
```

PR CI does not run lint, the API or shared typecheck, or the unit and integration tests (it runs the docs check and the responsive suite; see `.github/workflows/`). Run typecheck, lint and test yourself before calling a change done.

## Key architectural decisions

- **Provider abstraction** — All bank integrations go through `FinancialProviderAdapter` (`apps/api/src/modules/accounts/types/provider.types.ts`). Syncfy-specific logic stays in `apps/api/src/modules/accounts/providers/syncfy/`. Providers live inside the module that owns their domain; see `apps/api/CLAUDE.md`.
- **Imported transaction staging** — Provider transactions land in `ProviderImportedTransaction` (`pending`) and become user `Transaction` records only after explicit review.
- **Short-lived JWT plus rotating refresh cookie** — Authenticated routes require `Authorization: Bearer <token>`; `requireAuth` sets `req.user`. See [`docs/domains/identity/authentication.md`](docs/domains/identity/authentication.md).
- **Shared Zod schemas** — All request validation uses `@flowledger/shared` schemas; backend and frontend share one contract.
- **User ownership enforcement** — Every data query scopes by `userId`. No admin bypass. See [`docs/architecture/security.md`](docs/architecture/security.md).
- **Webhook signature enforcement** — Syncfy webhook events are HMAC-verified before processing.
- **No bank credentials stored** — Only non-secret provider metadata is stored, never usernames, passwords, OTPs or card numbers.

Read before changing: `database/prisma/schema.prisma`, `apps/api/src/server.ts`, `apps/api/src/config/env.ts`, `packages/shared/src/schemas/`, and the provider adapter contract above.

## Constraints for agents

- **English only:** all conversation with the user and everything written to the repository (code, comments, docs, OpenSpec artifacts, tasks, commit messages, PR text) is in English, even if requests arrive in another language. Deliberately localized product copy is the only exception.
- Work on a branch or worktree created from `razs_ai`; never commit to `main`.
- Never modify `.env` files or commit secrets. Document new variables only (`.env.example` and the Zod schema in `env.ts`).
- Never expose `passwordHash`, OAuth secrets, provider API keys or webhook signature keys in responses or logs. Never print credentials.
- Never remove or weaken Syncfy webhook HMAC validation. Production webhooks route through `/providers/webhooks/syncfy`; the legacy `/syncfy/webhook` route is deprecated and must not be revived.
- Never store bank login credentials (usernames, passwords, OTPs, card numbers).
- Database changes use Prisma migrations; raw SQL needs explicit owner approval.
- **Destructive data operations** (resets, bulk deletes, destructive backfills, in any environment) need the owner's explicit approval of the exact operation, and never run automatically.
- Keep staging and production strictly isolated: staging tooling never connects to production, and existing backups are never deleted.
- **Pre-production data policy:** FlowLedger is in early testing with trusted users, so a correct financial model beats compatibility with test records created under incorrect behavior. Do not add migrations, backfills or compatibility layers only to preserve such records; a reset of the affected test financial data is acceptable. The OpenSpec proposal documents the reset (affected tables, dependencies, scope), uses the smallest scope that leaves a coherent dataset, and preserves user accounts, authentication, credentials, configuration and unrelated data unless separately authorized.
- When a financial figure is partial, estimated or stale, the UI and API say so; never present it as complete.
- Build the smallest maintainable thing: no speculative abstractions or dependencies, and extract shared code only when a real second consumer exists.
- Extend `FinancialProviderAdapter` for new providers; no parallel provider-specific systems.
- Use "Group" terminology; never introduce "Household".
- Validate all API input with shared Zod schemas; no inline schemas in routes.
- Every new or changed `controllers/`, `services/`, `utils/`, `hooks/` or `components/` file gets a matching test under its `tests/` folder ([`docs/development/testing.md`](docs/development/testing.md)).

## Workflow (mandatory)

Full detail: [`docs/development/workflow.md`](docs/development/workflow.md). Branch model: `razs_ai` is the integration branch, `main` is the release branch.

1. `/opsx:explore` to investigate, then `/opsx:propose` to write the OpenSpec change under `openspec/changes/<name>/`.
2. **Stop for explicit owner approval of the proposal.** Write no implementation code before it.
3. `/opsx:apply` to implement, then verify: tests, `npm run typecheck`, `npm run lint`, `npm run test`, `npm run docs:check`, `openspec validate --all`, and an independent review (code-reviewer; security-auditor for auth, provider, webhook or user-data changes).
4. One atomic PR into `razs_ai`; acceptance on staging when the change is user-visible.
5. Promotion to `main` only with the owner's explicit approval for that specific promotion (a push to `main` deploys production; back up production first, see [`docs/operations/deployment.md`](docs/operations/deployment.md)).
6. `/opsx:archive`, then clean up.

## Definition of Done

A behavior-changing PR includes, in the same PR:

1. updated tests;
2. updated canonical domain docs under `docs/` (domains, architecture, integrations);
3. updated `docs/api/` when a REST, `/v1` or MCP contract changes;
4. updated `docs/operations/` when deployment or infrastructure behavior changes;
5. updated `openspec/specs/` when requirements change.

A PR that changes documented behavior without touching its docs page is incomplete. Deferring documentation needs explicit owner approval, recorded in the task tracker. `README.md` changes only for high-level feature or setup changes.

## Atomic PRs and task isolation

One PR is one coherent change; no unrelated features or opportunistic refactors. The PR description states the summary, the linked task and OpenSpec change, and the verification run. One tracked task is active at a time, and nothing else is merged or deployed to staging while a task awaits acceptance. Parallel agents work only on independent subtasks and never edit the same files.

## Review and acceptance gates

Independent review happens before merge, and user-visible changes are accepted by the owner against the task's acceptance criteria before promotion.

Never merge or push to `main` or deploy without the owner's explicit approval for that promotion; pushing to `main` deploys production, so back up production first whenever a promotion can affect persistent data (see [workflow](docs/development/workflow.md)). Never treat a PR, an agent's opinion or a tracker status change as owner approval. Do not trust another agent's claim that tests or CI passed; check it.

## Safe cleanup

When a task ends: remove only the task's own merged branches and worktrees (local and remote); never delete unmerged or unrelated work, and report it. Stop temporary processes and delete temporary files. Never end in a detached HEAD: finish on `razs_ai`, fast-forwarded and with a clean `git status`.

## Backlog and tools

- The backlog lives in the project's external issue tracker, never in Markdown files: no ROADMAP, KNOWN_ISSUES, backlog or TODO files. Log out-of-scope findings there; if the tracker is unavailable, report the blocker.
- Discover tools before improvising: read root `CLAUDE.local.md` if it exists (owner- and machine-specific; gitignored, never stage it), list the configured MCP servers, and see `.claude/commands/` and `.claude/skills/`.
- Tracked instruction files must work on a fresh clone: no private hostnames, machine paths, tracker ids or personal preferences, and no dependency on an untracked file.

## Code style

The full standard applies to every file in the monorepo. Every exported function, class, type, interface, component and hook gets a `/** ... */` TSDoc block; an inline `//` only explains a non-obvious why, never narrates a fix or restates the code. A file's role is fixed by its location (types in `types/`, services in `services/`, API clients in `*.client.ts`, controllers in `controllers/`, tests in `tests/`). Full standard and naming: [`docs/development/code-style.md`](docs/development/code-style.md); checklist: `.claude/rules/code-style.md`.

## Where to find deeper docs

[`docs/README.md`](docs/README.md) indexes everything. Module guides: `apps/api/CLAUDE.md` (module system, request lifecycle, providers), `apps/web/CLAUDE.md` (routing, page modules, shared components), `database/CLAUDE.md` (schema conventions, migrations), `packages/shared/CLAUDE.md` (schema, type and constant structure).
