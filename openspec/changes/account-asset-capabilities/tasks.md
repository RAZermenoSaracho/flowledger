Start after PR 269 (#150) is merged into `razs_ai`.

## 1. Database and shared

- [ ] 1.1 Migration: `Account.acceptsCrypto` with its `UPDATE`, `ManualPricePoint` with its `INSERT ... SELECT`; integration test that the two statements flag only crypto-holding `investment` accounts and copy only holdings with a manual price
- [ ] 1.2 `allowedHoldingKinds` replaces `HOLDING_KINDS_BY_ACCOUNT_TYPE`, with a test for every type and both flag values; `acceptsCrypto` in the account create/update schemas and types, rejected when `true` outside `investment`

## 2. API

- [ ] 2.1 Holdings write service uses the shared function and records price points in its transaction; unit tests for BTC refused in a stock-only account, stock refused and cash accepted in a crypto account, a point on create and on price change, none on quantity-only edits or clearing
- [ ] 2.2 Account create/update: the refusal rule, reset on leaving `investment`, default on `crypto` to `investment`, Serializable path; unit and integration tests, including a concurrent untick and crypto add
- [ ] 2.3 Parity tests for web, `/v1` and MCP (`create_account`, `update_account`, `update_holdings`, `list_accounts`); ownership unchanged; update the `update_holdings` description

## 3. Web

- [ ] 3.1 `investment` section with the checkbox, sent by `useAccountForm`; pickers, new-row default and incompatible note follow the shared function; component tests
- [ ] 3.2 Responsive suite covers an investment account with the checkbox and a crypto account with the selector at 320 px, 375 px and desktop

## 4. Docs and verification

- [ ] 4.1 `docs/domains/accounts/holdings.md`, `docs/architecture/data-model.md`, `docs/api/rest-v1.md`, `docs/api/mcp.md`
- [ ] 4.2 Regression test that holdings values and net worth are identical before and after the migration on a fixture
- [ ] 4.3 Tests, typecheck, lint, docs:check, `openspec validate --all --strict`; code review and security review (user data)
