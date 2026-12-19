# Development guide

Prerequisites, setup, commands and environment variables for working on FlowLedger locally. The test architecture is in [Testing](testing.md); the system layout is in the [architecture overview](../architecture/overview.md).

## Prerequisites

- Node `>=22.13` (Node 22 LTS; see `.nvmrc` and `engines` in the root `package.json`).
- PostgreSQL.
- Docker, only for the Docker-backed API test suites (see [Testing](testing.md#running-docker-backed-api-tests)).

## Setup

```bash
cp .env.example .env          # fill in secrets; never commit real .env files
npm ci                        # uses the committed package-lock.json; run npm install only when intentionally changing dependencies
createdb flowledger           # or any database named in DATABASE_URL
npm run prisma:generate       # regenerate the Prisma client after schema changes
npm run prisma:migrate        # run pending migrations (dev)
npm run prisma:seed           # optional: seed demo data
npm run dev                   # builds shared, then runs API + notification worker + web
```

The API listens on port 4000 and the web dev server on 5173. Database changes must go through Prisma migrations (see `database/CLAUDE.md`).

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Builds the shared package, then runs the API, the notification worker and the web app in parallel |
| `npm run dev:api` / `dev:worker` / `dev:web` | Runs one of them alone |
| `npm run build` | Production build of all workspaces |
| `npm run start` | Builds, then runs the API, the notification worker and the Vite preview server on port 5174, the closest local mode to staging |
| `npm run start:api` / `start:worker` / `start:web` | Runs one built process |
| `npm run typecheck` | Type-checks all workspaces |
| `npm run lint` | ESLint across the monorepo (zero warnings allowed) |
| `npm run format` | Prettier, write mode |
| `npm run test` | Runs every workspace's test suite once |
| `npm run test:coverage` | Runs every suite with coverage (an HTML and lcov report per workspace) |
| `npm run test:responsive -w @flowledger/web` | Playwright responsive regression suite |
| `npm run docs:check` | Checks documentation links and `docs/...` references |
| `npm run prisma:generate` / `prisma:migrate` / `prisma:seed` | Prisma client, migrations (dev) and demo data |
| `npm run qa:debts:seed` / `qa:debts:status` / `qa:debts:cleanup` | Debts UI QA data, see [Debts UI QA](manual-qa/debts-ui.md) |

There is no CI job that runs lint, typecheck and the full test suite on pull requests; run `npm run typecheck`, `npm run lint` and `npm run test` yourself before considering a change done. The pull-request checks run `docs:check`, the OpenSpec validation and the responsive suite.

## Environment variables

Defined and validated in `apps/api/src/config/env.ts` (startup fails on a missing or malformed required value) and mirrored in `.env.example`. Read them only through that module, never `process.env` directly.

### Core

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | none (required) | PostgreSQL connection string |
| `JWT_SECRET` | none (required) | Secret for signing tokens: at least 16 characters, at least 32 in production |
| `JWT_EXPIRES_IN` | `15m` | Access-token lifetime |
| `REFRESH_TOKEN_EXPIRES_IN_DAYS` | `30` | Persistent session lifetime |
| `REFRESH_TOKEN_COOKIE_DOMAIN` | unset | Parent domain for the session presence cookie; the refresh cookie itself is host-only |
| `API_PORT` | `4000` | API listen port |
| `WEB_PORT` | `5173` | Web dev-server port (read by `apps/web/vite.config.ts`, not by the API) |
| `WEB_ALLOWED_HOSTS` | unset | Comma-separated extra hostnames the web dev and preview server accept (read by `apps/web/vite.config.ts`). Unset or empty accepts only localhost and IPs; leading-dot suffixes require at least two labels (for example, `.example.com`); wildcards, single-label suffixes such as `.com`, and entries with a scheme, port or path abort startup |
| `QA_BASE_URL` | none (required by `npm run qa:debts:*`) | Web origin used for the direct URLs the Debts UI QA script prints |
| `QA_DB_NAME` | none (required by `npm run qa:debts:*`) | The only database the QA script may touch; `DATABASE_URL` must be local and name it, and names containing `prod` are refused |
| `QA_VIEWER_USERNAME` | none (required by `npm run qa:debts:*`) | Username of the existing primary viewer account the QA scenarios attach to |
| `WEB_APP_URL` | none (required) | Frontend origin, for example `http://localhost:5173` |
| `PUBLIC_API_URL` | `http://localhost:$API_PORT` | Public base URL of the API (used by the `/v1` and MCP OAuth resource URLs) |
| `VITE_API_URL` | `http://localhost:4000` | API base URL consumed by the web app |
| `NODE_ENV` | `development` | `development`, `test` or `production` |

### Google OAuth

| Variable | Purpose |
|---|---|
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Google OAuth client (required) |
| `GOOGLE_CALLBACK_URL` | OAuth callback URL (required) |

### Syncfy

| Variable | Default | Purpose |
|---|---|---|
| `SYNCFY_API_KEY` | unset | Syncfy API key; Syncfy is disabled when absent |
| `SYNCFY_WEBHOOK_SIGNATURE_KEY` | unset | HMAC key for webhook signature verification; required when `SYNCFY_API_KEY` is set |
| `SYNCFY_API_BASE_URL` | `https://api.syncfy.com` | Syncfy API |
| `SYNCFY_DATA_BASE_URL` | `https://sync.paybook.com` | Syncfy data API (sanitized endpoint paths must be under it) |
| `SYNCFY_WIDGET_SCRIPT_URL` / `SYNCFY_WIDGET_STYLE_URL` | widget URLs the API returns in the session response | Not used by the web app, which bundles the widget package |
| `PROVIDER_WEBHOOK_PUBLIC_BASE_URL` | unset | Public base URL for provider webhooks |
| `SYNCFY_AUTO_SYNC_ENABLED` | `false` | Global Syncfy availability switch (connect, resync, webhooks and scheduler): `true`/`1` enable; `false`/`0`/empty disable; any other value fails startup |
| `SYNCFY_AUTO_SYNC_INTERVAL_MINUTES` | `60` | Scheduler interval |
| `SYNCFY_AUTO_SYNC_JOB_TIMEOUT_MS` | `120000` | Per-job timeout |
| `SYNCFY_AUTO_SYNC_CONCURRENCY` | `1` | Jobs processed in parallel |
| `SYNCFY_TRANSACTION_LOOKBACK_DAYS` | `60` | Transaction refresh window |

Behavior: [Syncfy integration](../integrations/syncfy.md).

### Stock and ETF quotes (Twelve Data, optional)

| Variable | Default | Purpose |
|---|---|---|
| `TWELVE_DATA_API_KEY` | unset | Without it, security search is unavailable and quotes are never refreshed |
| `SECURITIES_QUOTE_REFRESH_MINUTES` | `60` | Recheck interval while the market is open |
| `SECURITIES_QUOTE_CLOSED_RECHECK_MINUTES` | `240` | Recheck interval while the market is closed |
| `TWELVE_DATA_CREDITS_PER_MINUTE` | `6` | Shared credit budget per minute, kept below the plan limit |
| `TWELVE_DATA_CREDITS_PER_DAY` | `600` | Shared credit budget per UTC day, kept below the plan limit |

Behavior: [Market data](../integrations/market-data.md).

### Browser push (optional)

| Variable | Purpose |
|---|---|
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | Web Push identity; push is disabled unless all three are set |

Behavior: [Browser push](../domains/notifications/push.md).

### Notification processor

| Variable | Default | Purpose |
|---|---|---|
| `NOTIFICATION_PROCESSOR_MAX_CONCURRENT_GLOBAL` | `4` | Run concurrency across workers, integer 1-64 |
| `NOTIFICATION_PROCESSOR_MAX_CONCURRENT_PER_USER` | `2` | Per-user concurrency, integer 1-64, must not exceed the global value; invalid limits prevent API and worker startup |

Behavior: [Queue and concurrency](../domains/notifications/notification-models.md#queue-and-concurrency).
