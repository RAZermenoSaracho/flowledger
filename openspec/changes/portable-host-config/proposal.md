## Why

The repository is public but tracked files still default to the owner's production and staging hostnames, staging database name and username (Odoo #210). Another operator cloning it inherits private values, and the owner's infrastructure is disclosed.

## What Changes

- `apps/web/vite.config.ts`: replace the hardcoded `allowedHosts` with a list parsed from new env var `WEB_ALLOWED_HOSTS` (comma-separated). **BREAKING for production and staging serving**: until the var is set in their `.env`, `vite preview` rejects their hostnames (403 "Blocked request"). See design "Operator actions before deploy".
- `.env.example`: `REFRESH_TOKEN_COOKIE_DOMAIN` becomes a commented `.example.com` placeholder; add `WEB_ALLOWED_HOSTS` (commented, placeholder).
- `database/qa/debtsUiQa.ts`: base URL, allowed database name and viewer username come from `QA_BASE_URL`, `QA_DB_NAME`, `QA_VIEWER_USERNAME`; guard extracted to a tested helper and kept strict.
- `docs/development/manual-qa/debts-ui.md` and `docs/development/README.md` (env table): document the new variables, drop the private database name.
- `openspec/specs/mcp-oauth/spec.md`: replace the staging API host with a placeholder via delta.
- Out of scope: `.github/workflows/deploy-prod.yml` (#211), CLAUDE.md/AGENTS.md/docs workflow pages (#208), `.agents/**` (#209).

## Capabilities

### New Capabilities
- `portable-configuration`: no owner-specific hosts in tracked files; env-driven allowed hosts, cookie domain example and QA target.

### Modified Capabilities
- `mcp-oauth`: Client compatibility requirement names no private host.

## Impact

- Code: `apps/web/vite.config.ts` (+ small parsing helper and test), `database/qa/debtsUiQa.ts` (+ guard helper and test).
- Config/docs: `.env.example`, `docs/development/README.md`, `docs/development/manual-qa/debts-ui.md`.
- Deploy: production and staging `.env` must gain `WEB_ALLOWED_HOSTS` before the new web build/preview restarts. No data or schema changes; no new dependencies.
