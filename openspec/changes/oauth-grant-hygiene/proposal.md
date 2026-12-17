## Why

Server metadata advertises `authorization_response_iss_parameter_supported: true` (RFC 9207), but the MCP SDK's `/authorize` error redirects (for example `invalid_target`) carry only `error`, `error_description`, `error_uri` and `state`. Only the consent decision adds `iss`, so clients that require `iss` reject those errors. Odoo #171.

## What Changes

- A small middleware on `/authorize`, ahead of the SDK router, appends `iss` to redirects whose query contains `error`. Other responses and redirect URI validation are untouched.
- Owner-approved cleanup of abandoned grants: an hourly in-process job deletes `OAuthGrant` rows whose code was never exchanged and that never received an access token (`codeUsedAt IS NULL AND accessTokenHash IS NULL AND codeExpiresAt < now() - 1 hour`). Exchanged grants, active grants and valid tokens are kept. Ticks never overlap.

## Capabilities

### Modified Capabilities
- `mcp-oauth`: authorization error redirects carry `iss`.

## Impact

`apps/api/src/modules/oauth/oauth.routes.ts`, `oauth/services/delete.service.ts`, `oauth/oauthGrantCleanupScheduler.ts` (started from `server.ts`), the OAuth integration test and `docs/domains/identity/api-keys-and-oauth.md`.
