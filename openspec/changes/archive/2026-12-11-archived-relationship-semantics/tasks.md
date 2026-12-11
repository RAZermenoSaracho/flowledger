## 0. Dependency
- [x] 0.1 Confirm #155 (PR #196, `confirm-account-delete`) is merged into `razs_ai`; rebase this branch on it. Do not redo the account logic in `updateTransaction` or the account selectors.

## 1. Backend: unchanged archived links (shared services reach REST, `/v1` and MCP)
- [x] 1.1 `updateTransaction` passes `undefined` for `categoryId` and `expenseOffsetCategoryId` equal to the stored value, so `assertOwnedRelations` does not re-validate them on the personal path (group path: membership and access still checked); unit tests, parameterized over category and expense-offset category, personal and group.
- [x] 1.2 `assertCategory` and `assertGroupRelations`: an unchanged group category, or one in an unchanged archived group, passes; a changed or new one is still rejected; unit tests.
- [x] 1.3 Imported rows: updating a staged row does not re-validate an unchanged archived category; importing (single and batch) still rejects an archived category; import and `assertUserAccount` provider-account linking reject an archived account (400); unit tests.
- [x] 1.4 Notification models: `assertBindingsValid` accepts a binding equal to the stored one for the same slot key and kind; changed or new bindings must be active; used by create, update and library update; unit tests.

## 2. Web selectors
- [x] 2.1 Debts settlement account selects (`ApprovalActions`, `PersonDebtDetail`) omit archived accounts; component tests.
- [x] 2.2 Imported transaction card and batch category selects omit archived categories except the row's current one, labelled "(archived)"; reuse `selectableCategories`; tests.
- [x] 2.3 Notification model binding selects keep the current archived binding selected and labelled, omit others (`useBindingOptions`, `ModelSlotsTable`); tests.

## 3. Regression tests (observable behavior)
- [x] 3.1 Parameterized web selector tests (account, category, group, binding): archived hidden, current archived kept and labelled, restored record offered again.
- [x] 3.2 Parameterized service tests: relationship field x {create, update unchanged, update changed, restored} for each row of the audit table.
- [x] 3.3 Integration tests over REST, `/v1` and MCP (Docker-backed): unrelated edit with an archived category, archived group category and archived-group transaction succeeds; new or changed archived link gives 400; reactivation allows it; the same result on all three surfaces.
- [x] 3.4 Tenant isolation tests: another user's archived record returns the same response as a missing one; ownership is enforced for new or changed values (an unchanged personal category is not re-validated; group membership is still checked); read-only credentials still cannot write.

## 4. Docs and verification
- [x] 4.1 Update `docs/domains/transactions/README.md`, `imports.md`, `docs/domains/notifications/notification-models.md`, `docs/api/rest-v1.md`, `docs/api/mcp.md`.
- [x] 4.2 Run typecheck, lint, the touched module tests, integration suites, `npm run docs:check`, `openspec validate --all --strict`; independent code-reviewer pass. Done: integration 18/18 and web 464/464 re-run by the orchestrator; code-reviewer no blockers; security-auditor no findings.
