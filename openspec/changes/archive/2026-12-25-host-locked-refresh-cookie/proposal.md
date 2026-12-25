## Why

FlowLedger shares `razs.dev` with other applications. A sibling subdomain can set a `Domain=razs.dev` cookie with the refresh cookie's name, shadowing it or signing a browser into another session (Odoo #187, cookie part only).

## What Changes

- On HTTPS the refresh cookie becomes `__Host-flowledger_refresh_token` (`__Host-flowledger_dev_refresh_token` outside production) with `Path=/`, `Secure`, no `Domain`, still `HttpOnly; SameSite=Strict`.
- Plain-HTTP development keeps the current name and `Path=/auth`, as the Google state cookie already does.
- Nobody is signed out: the old name is still read when the new one is absent, and each refresh writes the new cookie and expires the old one.

## Decisions

- `__Host-` requires `Path=/`, so it cannot keep `Path=/auth`. `__Secure-` allows the path but still lets a sibling set the cookie, so it gives no protection. The cost of `Path=/` is that the API host receives the cookie on every request; only `/auth` handlers read it, and request logs do not include headers.
- The presence cookie holds no credential and needs a parent `Domain` for the landing gateway, so it is unchanged.
- The fallback read keeps the old weakness for browsers without the new cookie, so it is temporary: remove it in a follow-up task 30 days (the default `REFRESH_TOKEN_EXPIRES_IN_DAYS`; confirm the deployed values) after production release. Sessions idle past then have expired anyway.
- A session accepted through the old name during those 30 days is rotated into the new cookie, so removing the fallback does not end it.
- Rolling the release back signs out users who had already refreshed.

## Non-goals

Domain move, presence cookie, Google link cookie.

## Capabilities

### New Capabilities

### Modified Capabilities

- `session-persistence`: the refresh cookie is host-locked on HTTPS.

## Impact

`apps/api/src/modules/auth/utils/refreshTokenCookie.ts` and its tests, one new integration test, `docs/domains/identity/authentication.md`. No web, gateway, env or database change.
