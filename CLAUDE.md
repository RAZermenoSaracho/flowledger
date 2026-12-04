# FlowLedger — Claude Code Guide

FlowLedger is a web-first personal finance platform built as an npm workspaces monorepo. It lets users aggregate bank accounts via provider integrations (currently Syncfy), manage personal and shared transactions, track debts and group settlements, and view financial reports. The long-term goal is a provider-agnostic financial operating system for individuals and small groups.

---

## Monorepo layout

```
flowledger/
├── apps/
│   ├── api/          # Express + TypeScript REST API (port 4000)
│   └── web/          # React + Vite SPA (port 5173 dev / 5174 preview)
├── packages/
│   └── shared/       # Shared Zod schemas, TypeScript types, constants
├── database/
│   └── prisma/
│       └── schema.prisma   # Single source of truth for the data model
├── CLAUDE.md         # This file (read first every session)
├── README.md         # Human-facing setup and operations
└── docs/             # Deep-dive documentation
    ├── DATA_MODEL.md
    ├── AUTH_FLOW.md
    ├── PROVIDER_SYNC.md
    ├── DOMAIN_LOGIC.md
    └── TESTING.md
```

---

## How to run

Node `>=22.13` required (Node 22 LTS; the macOS 12 host cannot run Node 24 reliably) (see `.nvmrc` / `engines` in root `package.json`).

```bash
cp .env.example .env          # fill in secrets before running
npm run dev                   # builds shared, then runs API + notification worker + web in parallel
npm run build                 # production build of all workspaces
npm run start                 # build + run API + notification worker + Vite preview (port 5174)
npm run typecheck             # type-check all workspaces
npm run test                  # run all test suites
npm run test:coverage         # run all test suites with coverage reports
npm run lint                  # ESLint across monorepo
npm run prisma:generate       # regenerate Prisma client after schema changes
npm run prisma:migrate        # run pending migrations (dev)
npm run prisma:seed           # seed demo data
```

Required env vars (see `.env.example` and `apps/api/src/config/env.ts` for full list):

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string |
| `JWT_SECRET` | Secret for signing tokens: ≥16 chars, ≥32 in production |
| `JWT_EXPIRES_IN` | Access token lifetime (default `15m`) |
| `REFRESH_TOKEN_EXPIRES_IN_DAYS` | Persistent session lifetime (default `30`) |
| `REFRESH_TOKEN_COOKIE_DOMAIN` | Parent domain for the session presence cookie (optional); the refresh cookie is host-only |
| `API_PORT` | API listen port (default `4000`) |
| `WEB_APP_URL` | Frontend origin (e.g. `http://localhost:5173`) |
| `VITE_API_URL` | API base URL consumed by the web app |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` / `GOOGLE_CALLBACK_URL` | Google OAuth |
| `SYNCFY_API_KEY` | Syncfy API key (optional; disables Syncfy if absent) |
| `SYNCFY_WEBHOOK_SIGNATURE_KEY` | HMAC key for webhook signature verification; required when `SYNCFY_API_KEY` is set |
| `SYNCFY_AUTO_SYNC_ENABLED` | Global Syncfy availability switch: when false, all Syncfy operations (connect, resync, webhook processing, scheduler) are disabled; see `docs/integrations/syncfy.md` |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | Web Push (VAPID) identity for browser notifications (optional; push is disabled unless all three are set) |
| `NOTIFICATION_PROCESSOR_MAX_CONCURRENT_GLOBAL` | Notification run concurrency across workers (default `4`, integer `1–64`) |
| `NOTIFICATION_PROCESSOR_MAX_CONCURRENT_PER_USER` | Per-user notification concurrency (default `2`, integer `1–64`, must be ≤ global); invalid limits prevent API/worker startup |
| `SYNCFY_AUTO_SYNC_INTERVAL_MINUTES` | Scheduler interval (default `60`) |
| `TWELVE_DATA_API_KEY` | Twelve Data key for stock/ETF search and quotes (optional; without it search is unavailable and quotes are not refreshed) |
| `SECURITIES_QUOTE_REFRESH_MINUTES` / `SECURITIES_QUOTE_CLOSED_RECHECK_MINUTES` | Quote recheck interval while the market is open (default `60`) or closed (default `240`) |
| `TWELVE_DATA_CREDITS_PER_MINUTE` / `TWELVE_DATA_CREDITS_PER_DAY` | Shared credit budget, kept below the plan limits (defaults `6` / `600`) |

---

## Key architectural decisions

- **Provider abstraction layer** — All bank integrations go through `FinancialProviderAdapter` (`apps/api/src/modules/accounts/types/provider.types.ts`). Never hardcode Syncfy-specific logic outside `apps/api/src/modules/accounts/providers/syncfy/`. Providers live inside the module that owns their domain (e.g. Google OAuth under `auth/providers/google/`, Binance/Frankfurter under `currencies/providers/`) — see `apps/api/CLAUDE.md` for the full pattern.
- **Imported transaction staging** — Provider transactions land in `ProviderImportedTransaction` (status `pending`) and only become user `Transaction` records after explicit review. This prevents accidental imports and preserves provider metadata.
- **Short-lived JWT plus rotating refresh cookie** — Authenticated routes require `Authorization: Bearer <token>`, and `requireAuth` populates `req.user`. The access token lives only in memory; `/auth/*` renews it through an `HttpOnly` refresh cookie. See `docs/domains/identity/authentication.md`.
- **Shared Zod schemas** — All request validation uses schemas from `@flowledger/shared`. Backend and frontend share the same contracts.
- **User ownership enforcement** — Every data query scopes by `userId`. There are no admin bypass patterns.
- **Webhook signature enforcement** — Syncfy webhook events are HMAC-verified before processing. Never remove this check.
- **No bank credentials stored** — FlowLedger stores only non-secret Syncfy metadata (`id_credential`, sanitized endpoint paths). Bank usernames, passwords, OTPs, and card numbers are never stored.

---

## Critical files to read before making changes

| File | Why |
|---|---|
| `database/prisma/schema.prisma` | Data model — all relationships, enums, indices |
| `apps/api/src/server.ts` | Route mounting, middleware order, scheduler startup |
| `apps/api/src/config/env.ts` | All environment variables and their defaults |
| `apps/api/src/modules/accounts/types/provider.types.ts` | Provider adapter contract |
| `apps/api/src/modules/accounts/providers/syncfy/services/create.service.ts` | Core Syncfy import logic |
| `apps/api/src/modules/accounts/providers/syncfy/syncfyAutoSyncScheduler.ts` | Background sync scheduler |
| `packages/shared/src/schemas/` | Shared Zod schemas — always prefer these over ad-hoc validation |

---

## Testing

Vitest runs in every workspace (`apps/api`, `apps/web`, `packages/shared`) with an identical config shape. Tests live in a `tests/` folder next to the code they cover — one test file per source file, same base name (`services/create.service.ts` → `services/tests/create.service.test.ts`). Module-level and cross-module tests have their own placement rules. Coverage thresholds are highest on `utils/` (pure business logic), moderate on `services/`/`hooks/`, and unenforced on thin wiring (`controllers/`, routes files). Full architecture, stack, and how-to-write-a-test examples: **`docs/development/testing.md`** — read it before adding or modifying any test.

**Known gap:** there is no CI workflow that runs lint/typecheck/test on pull requests — `.github/workflows/deploy-prod.yml` only deploys on push to `main`. Don't assume a PR has been machine-checked; run `npm run typecheck`, `npm run lint`, and `npm run test` yourself before considering a change done.

---

## Constraints for agents

- **English only:** all conversation with the user (summaries, explanations, questions, reports) and everything written to the repository (code, comments, docs, OpenSpec artifacts, tasks, commit messages, PR text) must be in English, even if earlier messages or requests were in another language. User-facing product copy that is deliberately localized is the only exception.
- Work on branch `razs_ai`, not `main`.
- Never modify `.env` files or commit secrets. Document new variables only.
- Never expose `passwordHash`, OAuth secrets, provider API keys, or webhook signature keys in responses or logs.
- Never remove or weaken Syncfy webhook HMAC validation.
- Never store bank login credentials (usernames, passwords, OTPs, card numbers).
- Database changes must use Prisma migrations — no raw SQL without approval.
- **Destructive data operations need the product owner's explicit approval of the exact operation before execution, and never run automatically.** This covers resets, bulk deletes, and destructive backfills in any environment.
- **Backup policy:**
  - Production must be backed up (database dump, previous commit, rollback notes) before any deploy, migration, or operation that could affect persistent data.
  - Staging is disposable, so it needs no backups. Don't take staging backups before deployments, migrations, QA seeding or cleanup, and don't list them as a prerequisite in plans, scripts or deployment workflows.
  - Keep staging and production strictly isolated: staging tooling never connects to production.
  - Don't delete existing backups to enforce this policy.
- **Pre-production data policy:** FlowLedger is in early testing with trusted users, so a correct financial model beats compatibility with test records created under incorrect behavior. Don't add migrations, backfills, or compatibility layers only to preserve such records; a reset of the affected test financial data is acceptable. The OpenSpec proposal documents the reset (affected tables, dependencies, scope), uses the smallest scope that leaves a coherent dataset, and preserves user accounts, authentication, credentials, configuration, and unrelated data unless separately authorized.
- Build the smallest maintainable thing that meets the requirement: no speculative abstractions or dependencies, and extract shared code only when a real second consumer exists.
- When a financial figure is partial, estimated, or stale, the UI and API say so — never present it as complete.
- **Backlog lives in Odoo only.** Every new intent, issue, regression, enhancement, and technical-debt item goes in Odoo project "Flowledger" (`project.project` id 56, model `project.task`). This includes findings deliberately left out of the current task's scope.
  - **Never** create ROADMAP, KNOWN_ISSUES, backlog, or TODO Markdown files.
  - If Odoo is unavailable, report the blocker instead of keeping a shadow backlog.
  - **No duplicates:**
    - Before creating a task, search project 56, including archived tasks, by keywords from both the title and the description.
    - If an existing task's intent already covers the work, update or extend that task instead.
  - **Title:** exactly one prefix, then a concise, descriptive English title.
    - `[ISSUE] ` is for a defect or regression.
    - `[INTENT] ` is for a feature, enhancement, or technical debt.
  - **Task color:** the integer field `color` on `project.task`. Use `1` (red) for `[ISSUE]` and `10` (green) for `[INTENT]`. These are Odoo 19 color indices.
  - **Tags (`tag_ids`, model `project.tags`):**
    - Tag color is separate from task color.
    - Add tags with the command `[[4, <tag id>]]`, so existing tags are kept.
    - Each task gets exactly one type tag matching its prefix: `issue` (id 2) or `intent` (id 3).
    - Each task also gets at least one category tag. Look categories up by name and reuse them, never creating near-duplicates. They are:
      - `identity`: users, auth, sessions, OAuth, profile, plans;
      - `security`: cross-cutting hardening, privacy, dependency advisories;
      - `transactions`: ledger, imports review, categories, dates;
      - `integrations`: external providers such as Syncfy, Binance, chains and Twelve Data;
      - `holdings`: investments, crypto, valuation;
      - `groups-sharing`: groups, shared expenses, debts, settlements;
      - `reporting`: reports, dashboards, insights;
      - `planning`: budgets, goals;
      - `notifications`: in-app notifications, notification models and worker;
      - `api-mcp`: `/v1` and MCP;
      - `web-ux`: frontend UI and UX;
      - `data-integrity`: atomicity, constraints, races, orphaning;
      - `infrastructure`: CI, dependencies, deploy, hosting, test tooling;
      - `documentation`: docs content and the docs portal.
    - A new category needs a real gap that no existing tag covers.
  - **Quality:** each task is one complete, atomic, independently implementable feature or fix. The description (HTML) states:
    - the scope and the evidence (file paths, or reproduction steps);
    - the expected behavior;
    - objectively verifiable acceptance criteria that can be checked on staging.
    - Open owner decisions go under a "Discovery" or "Owner decision" heading.
  - **Lifecycle:** stages are Backlog → Ready → Plan → Development → In Review → Cleanup → Done, plus Canceled.
    - Create new tasks in Backlog (stage id 8).
    - Active `base.automation` rules fire on stage and field changes (task entered Ready, plan approved, changes requested, terminal request). Move a task's stage only when the user or the workflow asks.
    - Never skip stages to bypass these rules.
    - Never set Done or Canceled without the required verification.
    - Stage is the lifecycle:
      - Plan covers investigation, design, and waiting for implementation approval.
      - Development means the task is actively being implemented.
      - In Review is reserved for a staging deployment awaiting the owner's acceptance.
    - The `state` field shows whether the owner must act.
      - Set it to `02_changes_requested` whenever the owner's decision, authorization, review or acceptance is needed, at any stage.
      - Set `01_in_progress` while work continues without the owner, and back to `01_in_progress` once the owner has responded.
      - `03_approved` records plan approval.
      - Never confuse `state` with `stage_id`.
    - When `state` becomes `02_changes_requested`, post chatter that says exactly what the owner must do: the options, a recommendation, the risks, and links to the PR or staging. Never leave a task blocked on owner input without that request being visible in Odoo.
    - Record every owner decision or acceptance in chatter before acting on it. Never advance past an explicit approval requirement.
    - The description holds durable scope and acceptance criteria. Chatter holds plans, progress, decisions, approval requests and acceptance evidence.
    - Stage and state moves are made through the Odoo MCP. If a move is refused, quote the exact error and report it. Never claim an Odoo restriction without trying the operation or inspecting the rules.
  - **Updating tasks:**
    - Change only what the request needs.
    - Keep the prefix, color, tags, stage, assignees, priority, and the existing description content and history.
    - Extend descriptions instead of rewriting them.
- OpenSpec holds active implementation specifications (`openspec/changes/`), current behavior (`openspec/specs/`), and implementation history (`openspec/changes/archive/`). Technical and architecture Markdown in `docs/` stays as documentation, not as a backlog.
- Agent orchestration: Opus orchestrates and makes the decisions, Sonnet subagents investigate, and bounded mechanical work goes to Codex through `/codex:rescue` when that saves effort.
- Production Syncfy webhooks route through `/providers/webhooks/syncfy`. The legacy `/syncfy/webhook` route is deprecated and must not be revived for event processing.
- Extend `FinancialProviderAdapter` for new providers — do not create parallel provider-specific systems.
- Use "Group" terminology throughout — never introduce "Household".
- All API input must be validated with shared Zod schemas.
- Every new/changed `controllers/`, `services/`, `utils/`, `hooks/`, or `components/` file gets a matching test file under that folder's `tests/` — see `docs/development/testing.md`.
- See "Comment standard" and "File-role structure" below — both are required reading before writing or editing any code in this repo.

---

## Comment standard

Every exported function, class, type, interface, component, and hook gets a `/** ... */` TSDoc block immediately above it, explaining:
- what it does (one sentence, if not already obvious from the name)
- parameters and return value, when their meaning isn't obvious from names/types alone
- any non-obvious behavior, edge case, or invariant a caller needs to know

An inline `//` comment is acceptable only when it explains a genuinely non-obvious **why** — a hidden constraint, a workaround for a specific limitation, a subtle invariant — that cannot be inferred from reading the code and its names. Prefer fixing the naming/structure so the comment becomes unnecessary over adding one. Private/unexported helpers don't need TSDoc, but a `//` on one still has to clear this same "non-obvious why" bar.

**Never write:**
- A comment narrating a fix, a session, or a past state of the code (`// fixed this bug`, `// this now correctly handles...`, `// regression test for #123`, `// removed the old approach`). That belongs in a commit message or PR description — it rots the moment the code changes again.
- A comment that just restates the next line (`// increment count` above `count++`).
- A `no-op: ...` explanation on an empty callback. If a caller has nothing to do because other code already handles it, document that once, at the definition of the thing that handles it — not at every call site relying on it.
- A comment re-explaining something already documented at a higher level (e.g. re-stating a mutation's invalidation behavior at every call site instead of once on the mutation).

**Before / after:**

```ts
// Before
onCreated={async () => {
  // no-op: mutation inside the form already invalidates queries
}}

// After — documented once, at the mutation that owns the behavior:
/** Called after `saveTransaction` already invalidates transactions/accounts/etc. — only needed for behavior beyond that; a no-op is valid. */
onCreated: () => Promise<void>;
...
onCreated={async () => {}}
```

```ts
// Before
// This function now correctly handles the case where accountId is null
function resolveAccount(accountId: string | null) { ... }

// After
/** Resolves an account by id, or `null` for an unlinked/manual record. */
function resolveAccount(accountId: string | null) { ... }
```

## File-role structure

A file's role is fixed by its location: types only in a module's `types.ts` file (or `types/` folder), services only in `services/` files, API clients only in `<module>.client.ts` files, controllers only in `controllers/` files, tests only in a `tests/` folder. Never define a type, a service function, a client call, a controller handler, or a test inline in a file of a different role — relocate it, even if it's small. See `apps/api/CLAUDE.md` and `apps/web/CLAUDE.md` for the exact per-app layering these roles map to, including the full accepted folder structure for each app; see `docs/development/testing.md` for the testing-specific placement rules.

---

## Naming conventions

| Thing | Convention | Example |
|---|---|---|
| Files | `camelCase.ts` | `transactions.routes.ts` |
| Routes file | `<module>.routes.ts` | `accounts.routes.ts` |
| Service file | `<role>.service.ts` under a module's `services/` folder | `read.service.ts` |
| Test file | `<subject>.test.ts`, in that subject's `tests/` folder | `services/tests/create.service.test.ts` |
| Prisma models | `PascalCase` | `TransactionRelation` |
| DB columns | `camelCase` (Prisma convention) | `createdAt`, `providerCredentialId` |
| Env vars | `SCREAMING_SNAKE_CASE` | `SYNCFY_AUTO_SYNC_ENABLED` |
| API routes | `kebab-case` | `/shared-expenses`, `/monthly-cashflow` |
| React components | `PascalCase.tsx` | `AppLayout.tsx` |
| Custom hooks | `useCamelCase.ts` | `useAuth.ts` |
| Vite env vars | `VITE_*` prefix | `VITE_API_URL` |

---

## Where to find deeper docs

| Doc | Contents |
|---|---|
| `docs/domains/notifications/notification-models.md` | Notification scripts, sandbox, queue, ingestion and worker deployment |
| `docs/architecture/data-model.md` | All Prisma models, relationships, enum values |
| `docs/domains/identity/authentication.md` | JWT, Google OAuth, middleware, token storage |
| `docs/integrations/syncfy.md` | Syncfy integration, webhook security, auto-sync scheduler |
| `docs/domains/sharing/README.md` | Groups, shared expenses, debts, settlements |
| `docs/development/testing.md` | Test architecture, stack, coverage thresholds, how to write and run tests |
| `apps/api/CLAUDE.md` | Backend module system, request lifecycle, provider pattern |
| `apps/web/CLAUDE.md` | Frontend routing, page-module structure, shared components |
| `database/CLAUDE.md` | Schema conventions, migration workflow |
| `packages/shared/CLAUDE.md` | Schema/type/constant package structure |
