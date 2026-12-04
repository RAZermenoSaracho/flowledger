## Context

Inventory of owner-specific values in tracked files (outside the change archive):

| Location | Value | Reader / effect |
|---|---|---|
| `.env.example:6` | `REFRESH_TOKEN_COOKIE_DOMAIN=".razs.dev"` | Read by `apps/api/src/config/env.ts` (`z.string().min(1).optional()`); only an example, but copying it enables a domain cookie for a domain the operator does not own |
| `apps/web/vite.config.ts:81` | `server.allowedHosts` = prod + staging hostnames | Vite 6.4 `vite preview` falls back to `server.allowedHosts` when `preview.allowedHosts` is unset, so this list gates production and staging (`npm run start:web` is `vite preview`). Vite always accepts localhost and IP hosts; any other Host header gets a 403 |
| `database/qa/debtsUiQa.ts:16,22,42-43` | staging URL, `flowledger_staging`, username `razs` (also lines using `username: "razs"`) | Dev-only QA seed/cleanup; guard refuses non-local or non-staging DB |
| `docs/development/manual-qa/debts-ui.md:7` | `flowledger_staging` | Docs |
| `openspec/specs/mcp-oauth/spec.md:233` | staging API host | Spec prose only |

Verified: `REFRESH_TOKEN_COOKIE_DOMAIN` is optional, so a placeholder cannot break startup. No `WEB_ALLOWED_HOSTS`/`VITE_ALLOWED_HOSTS` exists today. The gateway proxies to 127.0.0.1 with the public Host header, so the allowed-hosts check does see the public hostname; moving the list to env with the var missing would block production.

## Goals / Non-Goals

**Goals:** no private defaults in tracked files; production and staging keep working after one explicit operator step.
**Non-Goals:** `allowedHosts: true` (disables DNS-rebinding protection); a deploy-workflow change (#211); changing the cookie behavior.

## Decisions

1. **`WEB_ALLOWED_HOSTS`, not `VITE_ALLOWED_HOSTS`.** It is read in `vite.config.ts` via the existing `loadEnv` (like `WEB_PORT`), never needed in the client bundle, and `VITE_` signals client exposure. Alternative `VITE_ALLOWED_HOSTS` rejected for that reason; the owner may override.
2. **Parsing helper** `parseAllowedHosts(raw?: string): string[]` in `apps/web/src/utils/allowedHosts.ts` (imported by `vite.config.ts`; unit test in `apps/web/src/utils/tests/allowedHosts.test.ts`, so the existing vitest include applies). Entries are trimmed, lowercased, deduplicated, empties dropped; plain hostnames and the leading-dot form are accepted. It throws naming the entry on wildcards (`*`, `true`, `all`), schemes, paths, ports, userinfo, inner whitespace and invalid hostname labels, so misconfiguration fails at startup. It never returns `true`; empty yields `[]`, which keeps Vite's localhost/IP defaults. The result is set explicitly on both `server.allowedHosts` and `preview.allowedHosts` (production uses `vite preview`, staging the dev server).
3. **Fail-safe is explicit, not silent.** Unset means blocked public hosts; the operator step precedes deploy. No fallback to the old hostnames.
4. **QA script:** all three values required, no defaults. Guard extracted to `database/qa/qaTarget.ts` (`assertQaTarget(databaseUrl, config)` and `readQaConfig(env)`) so it is testable. Rules: host in {localhost, 127.0.0.1}; database name equals `QA_DB_NAME`; `QA_DB_NAME` non-empty and not containing `prod` (case-insensitive). This keeps the current exact-match guard and adds a production-name deny. Hardcoded `razs` username replaced by `QA_VIEWER_USERNAME`.
5. **Spec:** MODIFIED `mcp-oauth` Client compatibility, host replaced by "the deployment's public API host (`PUBLIC_API_URL`)".

## Risks / Trade-offs

- Forgetting the env var takes production/staging web offline (403) after restart. Mitigation: operator actions below, performed before deploy; rollback is setting the var and restarting the web service.
- Local developers with a custom hostname must set `WEB_ALLOWED_HOSTS`; documented. A malformed value stops the web server at startup by design.

## Operator actions before deploy

1. In production `.env` add `WEB_ALLOWED_HOSTS=<production web hostname>`; in staging `.env` add `WEB_ALLOWED_HOSTS=<staging web hostname>` (hostnames only, no scheme or port; comma-separate if several).
2. Verify the name is set without printing values: `grep -c '^WEB_ALLOWED_HOSTS=' <env file>` returns `1` on each host.
3. Deploy; after the web service restarts, verify `curl -sI -H 'Host: <hostname>' http://127.0.0.1:<web port>/` returns 200, and `-H 'Host: evil.invalid'` returns 403.
4. Optional: `REFRESH_TOKEN_COOKIE_DOMAIN` is unchanged in real env files; only the example changes.
5. For local QA, export `QA_BASE_URL`, `QA_DB_NAME`, `QA_VIEWER_USERNAME` (or add to the local `.env`).

## Open Questions

- Variable name: `WEB_ALLOWED_HOSTS` vs `VITE_ALLOWED_HOSTS`?
- Resolved: QA tests run through the already-installed vitest with `vitest run --root database` (root script `test:qa`, part of `npm run test`).
- Is rewriting git history needed to drop old values? Assumed no (out of scope).
