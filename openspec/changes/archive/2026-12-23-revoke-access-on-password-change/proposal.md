## Why

Changing the password revokes other refresh tokens only. API keys and OAuth grants (connected apps) keep working, so a user recovering from a compromise must know to revoke them one by one (Odoo #176).

## What Changes

- The change-password dialog offers "Also revoke all API keys and connected apps (N keys, M apps)", unchecked by default. The text notes that integrations using them, including notification ingest keys, stop working.
- `PATCH /auth/password` accepts optional `revokeAccess: boolean`. When true, the same database transaction also revokes every active `ApiKey` and `OAuthGrant` of the user.
- After a change with revocation, the confirmation says API keys and connected apps were revoked.
- Omitted or false keeps today's behavior.

## Owner decision

Decided: opt-in. An optional checkbox, unchecked by default, revokes API keys and connected apps in the same database transaction as the password change. Automatic revocation on every password change was rejected because it silently breaks legitimate connectors and ingest keys on a routine rotation.

## Non-goals

Google unlink, push subscriptions of other devices, and the up-to-15-minute lifetime of already issued access JWTs (until it expires, a holder of one can still create a new key or approve a new connected app).

## Capabilities

### Modified Capabilities

- `session-persistence`: password change can also revoke API keys and connected apps.

## Impact

`packages/shared/src/schemas/auth.ts`; `users/services/update.service.ts` and its controller; web `ChangePasswordDialog`, `usePasswordChange`, `users.client`; `docs/domains/identity/authentication.md`, `api-keys-and-oauth.md`. No migration.
