## 1. Data and contract

- [ ] 1.1 Add the two `CategoryUser` columns and the `add_category_monthly_budget` migration
- [ ] 1.2 Add `monthlyBudget` to `updateCategorySchema` and the MCP `update_category` input, with schema tests

## 2. API

- [ ] 2.1 Extract the category total calculation from `getByCategoryReport`; existing report tests stay unchanged and green
- [ ] 2.2 Write the limit in `updateCategory` (personal expense categories only) with unit tests
- [ ] 2.3 Budget read service, `GET /categories/budgets`, `/v1` route, MCP `list_budgets`; tests for report equality, month bounds and time zone, offsets, missing rate, archived category, cross-user isolation

## 3. Web

- [ ] 3.1 Budget field in `CategoryForm` for personal expense categories; progress on `CategoryCard` and a total line on the Categories page, with over-budget and partial states, invalidated with `category-report`
- [ ] 3.2 Component tests and responsive fixtures (long name, large amount) at 320, 375 and desktop

## 4. Docs and verify

- [ ] 4.1 Update categories, reports, data-model, `rest-v1.md`, `mcp.md`
- [ ] 4.2 Touched tests, integration suite for categories and reports, typecheck, lint, `docs:check`, `openspec validate --all --strict`
