# FlowLedger

FlowLedger is a web-first personal finance platform. It lets people aggregate bank accounts through provider integrations, manage personal and shared transactions, track debts and group settlements, and understand their finances in one place. It is provider-agnostic by design, with security and data ownership as its first priorities.

## Features

- Authentication with email and password or Google sign-in, with rotating sessions
- Manual and provider-linked accounts (Syncfy today), credit cards with billing periods, and investment and crypto holdings with market valuations
- Income, expense and transfer transactions in any currency, with personal and group categories and a review step for imported provider transactions
- Groups, shared expenses, per-person debts, settlement requests, approvals, reversals and direct settlement
- Reports and dashboards: summary, category, monthly cashflow, net worth and savings rate
- In-app notifications and opt-in browser push
- Notification models: sandboxed scripts that turn bank notification text into transaction proposals
- Personal API keys, a public `/v1` REST API and an MCP server (including OAuth for MCP clients)

## Architecture

An npm workspaces monorepo:

- `apps/api`: Express and TypeScript REST API on Prisma and PostgreSQL, plus a separate notification worker process built from the same code
- `apps/web`: React, Vite and Tailwind single-page app
- `packages/shared`: Zod schemas, types and constants shared by the API and the web app
- `database`: the Prisma schema, migrations and seed data

See the [architecture overview](docs/architecture/overview.md).

## Quick start

Requirements: Node 22 (see `.nvmrc`) and PostgreSQL.

```bash
cp .env.example .env        # fill in secrets; never commit .env
npm ci
createdb flowledger
npm run prisma:migrate
npm run dev                 # API on :4000, web on :5173, plus the notification worker
```

## Common commands

| Command | Purpose |
|---|---|
| `npm run dev` | Run the API, the notification worker and the web app |
| `npm run build` | Production build of every workspace |
| `npm run start` | Build, then run the API, worker and web preview (port 5174) |
| `npm run typecheck` | Type-check every workspace |
| `npm run lint` | ESLint across the monorepo |
| `npm run format` | Prettier, write mode |
| `npm run test` | Run every test suite |
| `npm run test:coverage` | Run every suite with coverage |
| `npm run test:responsive -w @flowledger/web` | Playwright responsive suite |
| `npm run docs:check` | Check documentation links and references |
| `npm run prisma:generate` / `prisma:migrate` / `prisma:seed` | Prisma client, migrations, demo data |

Environment variables and the full command reference: [development guide](docs/development/README.md).

## Documentation

All documentation is indexed in [`docs/README.md`](docs/README.md), which also states each folder's audience and sensitivity:

- [`docs/api/`](docs/api/README.md): the public REST and MCP reference
- [`docs/architecture/`](docs/architecture/overview.md): system layout, data model, background jobs, security
- [`docs/domains/`](docs/domains/transactions/README.md): product behavior and business rules
- [`docs/integrations/`](docs/integrations/README.md): provider adapter, Syncfy, market data
- [`docs/development/`](docs/development/README.md): setup, environment, testing
- [`docs/operations/`](docs/operations/deployment.md): deployment and worker operations

## Public API and MCP

Create a personal API key in the web app and call the `/v1` REST API, or connect an MCP client. See the [public API reference](docs/api/README.md), the [REST endpoints](docs/api/rest-v1.md) and the [MCP tools](docs/api/mcp.md).

## Contributing

Behavior changes start as an OpenSpec change under `openspec/changes/`. A change is done when its code, tests and documentation are updated together, and `npm run typecheck`, `npm run lint`, `npm run test` and `npm run docs:check` pass. The full process is in the [development workflow](docs/development/workflow.md), the comment standard and naming in [code style](docs/development/code-style.md), and agent-facing project rules in [`CLAUDE.md`](CLAUDE.md).
