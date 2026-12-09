## Why

An account type change counts holdings outside any transaction, and a holdings edit checks the account type inside a default-isolation transaction. Interleaved, the type change commits between the holdings edit's type check and its insert, leaving holdings on an account type that cannot hold them (or non-crypto holdings on a crypto account). Odoo #169.

## What Changes

- The account type change runs its holdings check and its write in one Serializable transaction via `runSerializable`; a serialization failure answers 409.
- `applyHoldingChanges` runs in `runSerializable` with its retry, so a lost race re-reads the new account type and fails the normal 400 validation.
- No migration, raw SQL or API contract change; REST, `/v1` and MCP share these services.

## Capabilities

### Modified Capabilities
- `account-holdings`: the type-change guard and holdings edits are serialized against each other.

## Impact

`apps/api/src/modules/accounts/services/update.service.ts` and `holdings.update.service.ts`, their unit tests, an integration regression test in `holdingUniqueness.integration.test.ts`, and `docs/domains/accounts/holdings.md`.
