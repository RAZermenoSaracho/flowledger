## Why

`User.email` is unique only case-sensitively, and registration and email change check for duplicates in application code, so two concurrent requests for `Test@Example.com` and `test@example.com` can create two accounts (Odoo #162).

## What Changes

- One shared `emailSchema` (trim, lowercase, email, max 255) used by register, login, profile and email change, so REST, `/v1` and MCP normalize identically.
- A Prisma migration with owner-approved raw SQL: `CREATE UNIQUE INDEX "User_email_lower_key" ON "User" (lower(email))`. No data update: read-only checks found no duplicates and no non-normalized emails in staging or production.
- Registration, Google account creation and email change map a database unique violation to 409.

## Capabilities

### New Capabilities

### Modified Capabilities
- `account-identity`: email normalization and database-enforced case-insensitive uniqueness.

## Impact

- `packages/shared/src/schemas/auth.ts`, auth and Google `create.service.ts`, one migration, docs (`authentication.md`, `data-model.md`).
- Contract: emails sent in any casing are accepted and stored lowercase; no new endpoint or field.
