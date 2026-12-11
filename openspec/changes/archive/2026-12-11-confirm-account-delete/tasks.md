## 1. Shared contract
- [x] 1.1 Add `accountDeleteQuerySchema` and the confirmation-required message constant to `packages/shared`, with a schema test.

## 2. Backend
- [x] 2.1 Guard `deleteAccount` (count plus delete in one Serializable transaction); update the controller to pass `confirm`; unit tests.
- [x] 2.2 Validate `?confirm` on the REST and `/v1` routes; MCP `delete_account` takes `confirm: true`; integration tests (REST, `/v1`, MCP, read-only credential, cross-user).

## 3. Web
- [x] 3.1 Extend `ConfirmDialog` minimally (rich body, secondary action) with tests.
- [x] 3.2 Account detail delete flow uses the dialog with typed account name and archive alternative; msw tests.

- [x] 3.3 Always show the dialog before any delete request; counts come from `transactionCount` on `GET /accounts` and `holdingsValuation.holdingCount`; msw tests.

## 4. Docs and verification
- [x] 4.1 Update `docs/api/rest-v1.md`, `docs/api/mcp.md`, `docs/domains/accounts/README.md`.
- [x] 4.2 `npm run typecheck`, `npm run lint`, affected tests, `npm run docs:check`, `openspec validate --all --strict`.

## 5. Archived account on transaction edit
- [x] 5.1 `updateTransaction` skips re-validating an unchanged `accountId`/`transferToAccountId` (shared by REST, `/v1`, MCP); unit test plus integration test (REST, `/v1`, MCP) that fail before the fix.
- [x] 5.2 Transaction form account selectors omit archived accounts except the selected one (labelled "(archived)"); component test.
- [x] 5.3 Update `docs/domains/transactions/README.md`; typecheck, lint, docs:check, `openspec validate --all --strict`.

