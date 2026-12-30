## 0. Precondition

- [x] 0.1 #295 branch merged into this one (part 1 did not wait); this PR merges after it

## 1. Data and group currency

- [x] 1.1 `Group.currency` and `GroupCategoryBudget`, one migration; `groupSchema.currency` and `categoryBudgetsQuerySchema.groupId`, with schema tests
- [x] 1.2 Save currency in `createGroup`/`updateGroup`; group summary and `resolveReportCurrency` defaults; MCP descriptions; tests for admin-only on REST, `/v1` and MCP, one/several groups, explicit currency, non-member group

## 2. Group budgets

- [x] 2.1 Group branch in `updateCategory`; tests for role, archived group or category, income, unset currency, precision
- [x] 2.2 `getGroupCategoryTotals`, group branch in `listCategoryBudgets`, `total.percent`; integration tests for every spec scenario, month bounds, offsets, missing rate, outsider and former member, no transaction details in the response; personal tests unchanged and green

## 3. Web

- [x] 3.1 General tab currency field with the change warning; Categories tab summary, progress, pending limits, unset prompt and budget field
- [x] 3.2 Visibility notice on transaction forms and budget card; Reports page and Group summary currency defaults; component tests
- [x] 3.3 Responsive fixtures (long name, large amount, over budget, partial, pending) at 320, 375 and desktop, light and dark (both screens viewed in headless Chrome on a local build; layout audit passed 12/12)

## 4. Docs and verify

- [x] 4.1 Update categories, reports, sharing, data-model, `rest-v1.md`, `mcp.md`
- [x] 4.2 Touched tests, groups, categories and reports integration suites, typecheck, lint, `docs:check`, `openspec validate --all --strict`
