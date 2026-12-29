# Architecture overview

FlowLedger is an npm workspaces monorepo: a web app, an API, a notification worker that shares the API codebase, and a shared contracts package over one PostgreSQL database.

## Workspaces

| Location | Technology | Responsibilities |
|---|---|---|
| `apps/api` | Node.js, Express, TypeScript, Prisma, PostgreSQL, JWT authentication, Zod validation | Authentication, user management, financial domain logic, provider integrations, transaction imports, reporting, notification workflows |
| `apps/web` | React, Vite, TypeScript, Tailwind CSS, TanStack Query, React Router, Recharts | User interface, account management, transaction management, provider connection flows, imported-transaction review, reports and dashboards |
| `packages/shared` | TypeScript, Zod | Shared types, constants, API contracts and Zod schemas; both backend and frontend consume the shared contracts whenever possible |
| `database` | PostgreSQL, Prisma ORM | The Prisma schema and migrations (single source of truth for the [data model](data-model.md)), seed data and QA scripts |

## Processes

| Process | Entry point | Role |
|---|---|---|
| API | `apps/api/src/server.ts` | HTTP API (default port 4000). Also starts the Syncfy auto-sync scheduler and the push dispatcher. See [background jobs](background-jobs.md). |
| Notification worker | `apps/api/src/worker.ts` | Claims queued notification-model runs and runs maintenance. No HTTP listener. See [Notification models](../domains/notifications/notification-models.md). |
| Web | `apps/web` (Vite) | Single-page app (dev port 5173, preview port 5174). |

`npm run dev` builds the shared package and runs all three; `npm run start` builds everything and runs the production-like set. Both are described in the [development guide](../development/README.md). The API exports a side-effect-free Express `app` from `src/app.ts`, so route tests can drive it directly; `src/server.ts` is the bootstrap.

## Request lifecycle

```
Request
  → helmet (security headers)
  → cors
  → express.json (body parse + rawBody capture for HMAC)
  → morgan (logging)
  → requireAuth  ← JWT validation, sets req.user (skipped for /auth and /providers/webhooks)
  → validate(schema, target?)  ← Zod validation of body/query/params (optional per route)
  → asyncHandler(controllerFn)  ← calls the controller
  → errorHandler  ← HttpError → JSON, ZodError → 400, body-parser errors → 400/413/415, unknown → 500
```

## Key decisions

- **Provider abstraction layer.** All bank integrations go through `FinancialProviderAdapter`; no provider-specific logic lives outside the provider's folder. See [Integrations](../integrations/README.md).
- **Imported-transaction staging.** Provider transactions land in `ProviderImportedTransaction` (status `pending`) and only become user `Transaction` records after explicit review. This prevents accidental imports and preserves provider metadata. See [Imported-transaction review](../domains/transactions/imports.md).
- **Short-lived JWT plus rotating refresh cookie.** Authenticated routes require `Authorization: Bearer <token>`, and `requireAuth` populates `req.user`. The access token lives only in memory; `/auth/*` renews it through an `HttpOnly` refresh cookie. See [Authentication and sessions](../domains/identity/authentication.md).
- **Shared Zod schemas.** All request validation uses schemas from `@flowledger/shared`, so backend and frontend share the same contracts.
- **User ownership enforcement.** Every data query scopes by `userId`, with no admin bypass. See [Security](security.md).
- **Webhook signature enforcement.** Provider webhook events are HMAC-verified before processing. See [Security](security.md).
- **Record navigation lives in router history state.** A record opened from a list carries that list's ids in displayed order, its window position and, for server-paginated lists, the query to fetch the neighbouring window. Previous/next therefore keep the list's filters, sorting, grouping and permissions with no extra endpoint; each list keeps its search and page window in its own history entry, so returning restores them. The snapshot holds at most 1,000 ids (about 40 KB; a longer unpaginated list keeps those around the opened record), a record opened by address has no controls, and an entry left by another user in the same tab is ignored. A step that cannot prove it followed on from the loaded records says so. Stepping past either end continues from the other one, fetching the first or last page with the same query; only a list of one disables both buttons.
- **Financial auditability.** A permanent product principle for new and changed work: every amount FlowLedger shows can be explained and reconciled by hand through one consistent mechanism, with transactions as the primary audit trail, complemented by existing financial records where necessary. Explanations respect privacy. This is the standard to build to, not a claim that every existing figure meets it.
- **Correctable mistakes.** Auditability never makes ordinary mistakes hard to correct: users can correct or cancel their own erroneous records without unnecessary action or approval from every participant. A correction never silently deletes another user's records, fabricates payments, erases real money movements or adds unexplained adjustments; it keeps enough history and relationships to explain and reconcile every affected total, and shows the financial consequences first when they matter. No blanket immutability, excessive approval workflows or parallel ledger.
- **Groups, not households.** The multi-user collaboration unit is a Group; the original "Household" model was replaced and the term is not used.
- **Priorities, in order:** security, data ownership, automation, simplicity and financial visibility.
- **Provider-agnostic direction.** FlowLedger is meant to work for individuals and for groups, reduce manual bookkeeping, and keep no single provider as a hard dependency.
