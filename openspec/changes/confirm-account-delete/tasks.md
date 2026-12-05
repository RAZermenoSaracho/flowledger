## 1. Shared contract
- [ ] 1.1 Add `accountDeleteQuerySchema` and the confirmation-required message constant to `packages/shared`, with a schema test.

## 2. Backend
- [ ] 2.1 Guard `deleteAccount` (count plus delete in one Serializable transaction); update the controller to pass `confirm`; unit tests.
- [ ] 2.2 Validate `?confirm` on the REST and `/v1` routes; MCP `delete_account` takes `confirm: true`; integration tests (REST, `/v1`, MCP, read-only credential, cross-user).

## 3. Web
- [ ] 3.1 Extend `ConfirmDialog` minimally (rich body, secondary action) with tests.
- [ ] 3.2 Account detail delete flow uses the dialog with typed account name and archive alternative; msw tests.

## 4. Docs and verification
- [ ] 4.1 Update `docs/api/rest-v1.md`, `docs/api/mcp.md`, `docs/domains/accounts/README.md`.
- [ ] 4.2 `npm run typecheck`, `npm run lint`, affected tests, `npm run docs:check`, `openspec validate --all --strict`.
