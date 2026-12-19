# Security principles

FlowLedger prioritizes security over convenience. This page is the canonical list of cross-cutting security rules; the mechanisms behind them are documented where they live.

## Requirements

- Passwords are hashed (bcrypt). See [Authentication and sessions](../domains/identity/authentication.md#security-notes).
- Secrets are never committed. Environment variables are documented, never their values; real `.env` files are not committed.
- Bank login credentials are not stored by FlowLedger. The provider's widget handles credential entry. FlowLedger stores only non-secret provider metadata: the Syncfy `id_credential`, connection status, account metadata and sanitized refresh-endpoint paths. It never stores bank usernames, passwords, OTPs, security answers, card numbers, account login identifiers or other login credential material. See [Syncfy integration](../integrations/syncfy.md#sanitized-refresh-metadata).
- Webhook signatures are verified before any event is processed (HMAC, constant-time comparison); verification must never be removed or weakened. An unverified request is refused and nothing is stored. See [Signature verification](../integrations/syncfy.md#signature-verification).
- User ownership is enforced on all user data: every query scopes by `userId` in the database `where` clause, there is no admin bypass, and a missing or foreign record returns the same not-found response so existence does not leak.
- `passwordHash` and OAuth secrets are never included in any response.

## Never expose

In API responses, logs or documentation:

- `passwordHash`
- OAuth secrets
- Provider API keys
- Webhook secrets and signature keys
- Syncfy tokens
- Bank usernames, passwords, OTPs, security answers, card numbers or account login identifiers

Caught errors are never logged as raw objects: Prisma and HTTP-client messages embed request values (emails, arguments, bodies). Server code logs `describeError(error)` (`apps/api/src/utils/describeError.ts`), which keeps only the error name, string `code`, `HttpError` status, a route template and stack frames, never the message, Prisma `meta`, `cause` or request data.

The same rule applies to persisted failures: a Syncfy webhook event that fails during processing stores only a sanitized summary in `ProviderWebhookEvent.errorMessage` (error name plus code, e.g. `PrismaClientKnownRequestError P2002`), never the raw message. That column is also returned as `latestWebhookEvent.errorMessage` on provider connections. Events rejected for an invalid payload keep the schema-validation message (field paths and reasons) next to the raw body, which is stored by design. Rows written before this rule are not rewritten.

## Dependency advisories

Assessment of 2026-12-09 from `npm audit --omit=dev` on the `razs_ai` lockfile, re-run on 2026-12-19: 30 advisories (3 critical, 16 high, 10 moderate, 1 low). A lockfile-only refresh of in-range packages clears the critical advisories and brings the high count to 12; the remaining high advisories belong to the follow-ups below. Overall risk is medium: no high or critical advisory is exploitable in the API beyond a bounded denial of service, and the Syncfy widget is the only client-side exposure. Re-run the audit before relying on these counts.

| Chain | Severity | Runtime reachability | Rationale | Follow-up |
|---|---|---|---|---|
| `zod` 3.25.x (`packages/shared`, `apps/api`) | High | Reachable in principle through request validation | Memory exhaustion when validating oversized constrained collections. Bounded by the 1 MB `express.json` limit, and most routes are authenticated. The advisory range is `<4.6.6`, so there is no 3.x fix; the remedy is the 4.x migration. | zod 4 migration, upgrade in progress |
| `prisma`, `@prisma/config`, `deepmerge-ts`, `effect` | High | Not reachable | CLI and config chain only: `prisma.config.ts` is loaded by `prisma generate` and `prisma migrate` on trusted input during build and deploy. The runtime uses `@prisma/client` 6.19.3, which is not affected. No 6.x fix exists. | Prisma 7 upgrade, upgrade in progress |
| `@syncfy/authentication-widget` (`apps/web`) and its transitive packages (`cypress`, `extract-zip`, `firebase`, `@grpc/grpc-js`, `websocket-driver`, `ws`, `vue-i18n`, `cross-spawn`) | Critical and high | Not reachable server-side; limited browser exposure | Only the widget UMD bundle is imported in the browser (`apps/web/src/pages/Accounts/utils/syncfyWidget.ts`). `cypress`, `extract-zip` and the gRPC server code are install-time only and never run in production. Browser exposure is the bundled `firebase` and `vue-i18n` code on a Syncfy-controlled flow. The `cross-spawn` 7.0.x advisories (critical) apply to the installed 7.0.6 but are Windows-only command and argument injection, and the deployment host is not Windows, so they are not exploitable here; a patched 7.1.x is available in range. | Widget isolation, upgrade in progress |
| `vite` 6.4.x (`apps/web`) | Critical | Not reachable | The advisory covers the network-exposed development server. Deployments serve the built app with `vite preview`, not the dev server; a patched 6.4.x is available in range. | In-range lockfile refresh |
| `ws` via `pyodide` (`apps/api`) | High | Limited; traced only partly | `pyodide.mjs` references `ws` through a dynamic `import("ws")`. Pyodide runs only inside the notification-model sandbox child process, started with the Node permission model, with `WebSocket` removed. Whether the `ws` import is executed on that path, and whether it can receive attacker-controlled frames, was not traced. The advisory is a denial of service from unbounded pong replies. A patched 8.x is available in range. | In-range lockfile refresh |
| `express` 4 / `qs` | Moderate | Reachable (query-string parsing denial of service) | Fixed by a `qs` lockfile refresh once a patched release lands, or by Express 5. | `qs`/Express refresh, upgrade in progress |

Advisories marked not reachable are not exploitable in the way FlowLedger uses them today, but they are not accepted as permanent: upgrades that remove them are in progress. Remediation is not part of this assessment.

## Related controls

- Sessions: short-lived in-memory access token, rotating `HttpOnly` refresh cookie. [Authentication and sessions](../domains/identity/authentication.md).
- Personal API keys (stored only as a SHA-256 hash), the MCP OAuth server and SSRF-safe client metadata fetching. [API keys and OAuth](../domains/identity/api-keys-and-oauth.md).
- Public API deny-by-default routing, scopes, rate limit and audit log. [Public API](../api/README.md#errors-and-limits).
- Notification-model scripts run in an isolated sandbox. [Sandbox](../domains/notifications/notification-models.md#sandbox).
- Push payloads are generic and carry no amounts or names. [Browser push](../domains/notifications/push.md#delivery).
- Financial figures that are partial, estimated or stale are labeled as such in the UI and API, never presented as complete.
