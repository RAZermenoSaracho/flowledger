## 0. Precondition

- [ ] 0.1 #295 merged into `razs_ai`; rebase and keep its share netting out of the group scope

## 1. Data and calculation

- [ ] 1.1 `GroupCategoryBudget` model and migration; `groupId` in `categoryBudgetsQuerySchema`, with schema tests
- [ ] 1.2 `ReportScope` in `reportFilters.ts` and `getCategoryTotals`; personal report and budget tests unchanged and green

## 2. API

- [ ] 2.1 Group branch in `updateCategory`; tests for role, archived group or category, income, currency reuse, precision
- [ ] 2.2 Group branch in `listCategoryBudgets`, controller, `total.percent`, `list_budgets` and `update_category` descriptions; integration tests for the spec scenarios, month bounds, offsets, missing rate, non-member and former-member isolation, equality with members' reports

## 3. Web

- [ ] 3.1 Group Categories tab: summary, card progress, budget field; component tests
- [ ] 3.2 Responsive fixtures (long name, large amount, over budget, partial) at 320, 375 and desktop, light and dark

## 4. Docs and verify

- [ ] 4.1 Update categories, reports, data-model, `rest-v1.md`, `mcp.md`
- [ ] 4.2 Touched tests, categories and reports integration suites, typecheck, lint, `docs:check`, `openspec validate --all --strict`
