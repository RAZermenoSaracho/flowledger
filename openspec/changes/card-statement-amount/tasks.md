# Tasks

## 1. Data and shared contract

- [ ] 1.1 Add `statementAmount Decimal? @db.Decimal(38, 18)` to `CreditCardPeriodOverride` and generate the migration with `prisma migrate dev`
- [ ] 1.2 Add `statementAmount` (non-negative decimal string, nullable, optional) to `updateBillingPeriodSchema` and the new fields to `BillingPeriod` and `CreditCardBilling`
- [ ] 1.3 Schema tests: negative, non-decimal, number type, empty body, `null`, `"0"`

## 2. Calculation and writes

- [ ] 2.1 Carry the amount through `loadCardOverrides` and apply `required = statementAmount ?? closingDebt` in `buildCardBilling` (closed periods only); add `carriedForward` and `currentPeriodAmount`
- [ ] 2.2 Unit tests in `creditCardBilling.test.ts`: every row of the design's worked-examples table, two consecutive periods (paid and unpaid), payment in the overlap of two windows, `paid_late` and `overdue` against a confirmed amount, open period ignored, closing-day and date-override changes, `current.remaining + currentPeriodAmount` = negated balance, credit balance, JPY and 18-decimal exactness, and unchanged metrics with and without an amount
- [ ] 2.3 Extend `updateBillingPeriodOverride`: currency precision, 400 on the open period, keep the row while any of the three values is set
- [ ] 2.4 Service tests: replace not accumulate, reset deletes the row, reset keeps date overrides and the reverse, foreign or non-card account 404, out-of-range 400
- [ ] 2.5 Reject a currency change in `updateAccount` while an amount is stored; test it, and that leaving `credit_card` deletes the row
- [ ] 2.6 Integration tests: ledger, balances, net worth and report responses identical before and after set and reset; concurrent sets leave one row; web, `/v1` and MCP return identical figures

## 3. Reminders, `/v1`, MCP

- [ ] 3.1 Use the required amount in `evaluateCardReminders`; tests for both reminder scenarios and unchanged dedupe keys
- [ ] 3.2 Mount the PATCH on `/v1` (`write`, audited); tests for read-key 403, foreign 404, audit
- [ ] 3.3 Register MCP `update_credit_card_period`; update tool counts and parity tests

## 4. Web

- [ ] 4.1 Amount entry, badge, difference and reset in the "Debt at closing" cell (new component with test, pattern of `BillingPeriodDateCell`)
- [ ] 4.2 Credit card tab: confirmed mark and "Current period" figure; Pay prefills the effective remaining (test)
- [ ] 4.3 Add a configured card to the responsive fixtures (the credit-card route returns 404 there today) and check 320 px, 375 px and desktop

## 5. Documentation and verification

- [ ] 5.1 Update `docs/domains/accounts/credit-cards.md`, `docs/architecture/data-model.md`, `docs/api/rest-v1.md`, `docs/api/mcp.md`, `docs/domains/notifications/README.md`
- [ ] 5.2 Typecheck, lint, touched and integration tests, `docs:check`, `openspec validate --all --strict`
- [ ] 5.3 Code review and security audit
