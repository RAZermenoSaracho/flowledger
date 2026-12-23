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

Assessment of 2026-12-22 from `npm audit` on the `razs_ai` lockfile: 11 advisories (7 high, 4 moderate), identical with `--omit=dev`. All of them come from one direct dependency, `@syncfy/authentication-widget` (`apps/web`). The earlier `zod` 3, Prisma config chain (`effect`, `deepmerge-ts`), Express/`qs`, `vite`, `ws`, `cross-spawn`, development tooling and `postcss-selector-parser` advisories were fixed by upgrades; none is accepted through an exception or allowlist.

| Chain | Severity | Runtime reachability | Rationale | Follow-up |
|---|---|---|---|---|
| `@syncfy/authentication-widget` and its transitive packages (`firebase`, `@firebase/firestore`, `@grpc/grpc-js`, `cypress`, `extract-zip`, `@cypress/request`, `qs`, `node-jose`, `uuid`) | High and moderate | Not reachable server-side; limited browser exposure | Only the widget's browser build JavaScript is imported, on demand (`apps/web/src/pages/Accounts/utils/syncfyWidget.ts`), plus its stylesheet on the accounts pages. `cypress`, `extract-zip` and the gRPC server code are install-time only and never run in production. Browser exposure is the bundled `firebase` code on a Syncfy-controlled flow, and the Syncfy integration is currently disabled in staging and production. | Widget dependency isolation, on hold while Syncfy stays disabled |

These advisories are not exploitable in the way FlowLedger uses the widget today, but they are not accepted as permanent. The CI dependency audit stays advisory until they are removed; it becomes blocking once the audit is clean, with no allowlist.

## Related controls

- Sessions: short-lived in-memory access token, rotating `HttpOnly` refresh cookie. [Authentication and sessions](../domains/identity/authentication.md).
- Personal API keys (stored only as a SHA-256 hash), the MCP OAuth server and SSRF-safe client metadata fetching. [API keys and OAuth](../domains/identity/api-keys-and-oauth.md).
- Public API deny-by-default routing, scopes, rate limit and audit log. [Public API](../api/README.md#errors-and-limits).
- Notification-model scripts run in an isolated sandbox. [Sandbox](../domains/notifications/notification-models.md#sandbox).
- Push payloads are generic and carry no amounts or names. [Browser push](../domains/notifications/push.md#delivery).
- Financial figures that are partial, estimated or stale are labeled as such in the UI and API, never presented as complete.
