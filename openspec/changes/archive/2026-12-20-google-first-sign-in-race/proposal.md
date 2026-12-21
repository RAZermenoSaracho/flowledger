## Why

Two concurrent first Google sign-ins for one identity (a double click, two tabs) can leave one caller with no session: it is redirected to login with "An account with this email already exists". In `createOrFindGoogleUser` the identity lookup and the email-owner lookup are separate reads under READ COMMITTED. If the other callback commits between them, the email read finds the winner's new user and throws a 409 that is never retried. Reproduced at about 2 in 600 concurrent pairs. Odoo #232.

## What Changes

- Before refusing with 409 because an account owns the email, the transaction looks the Google identity up once more and, if linked, enters that user. An email owned by an account without that identity is still refused and never linked.
- The integration test asserts that no response redirects with `oauthError`, replacing the check for status 409, which a redirect never carries.

## Capabilities

### Modified Capabilities
- `account-identity`: concurrent first Google sign-ins for one identity all get a session.

## Impact

`apps/api/src/modules/auth/providers/google/services/create.service.ts`, its unit test, `authHardening.integration.test.ts`, `docs/domains/identity/authentication.md`.
