## 1. Data

- [x] 1.1 Migration with the approved statement; test on empty and seeded databases: cash kept, history rows, stops; rollback rehearsed on a backup copy
- [x] 1.2 `cash_migration` history reason and label

## 2. API

- [x] 2.1 `valueAccountHoldings` adds cash; aggregate `cash`; goals use it; tests reconcile value = cash + holdings on list, detail, holdings, net worth, `/v1`, MCP
- [x] 2.2 Refuse own-currency cash holdings, including by account currency change
- [x] 2.3 Financial overview: retire the disclosure; allocation report counts cash, discloses negative cash
- [x] 2.4 MCP descriptions

## 3. Web

- [x] 3.1 Initial balance shown for holding accounts; header cash line; cash picker excludes the account currency
- [ ] 3.2 Component tests (done) and 320 px check (responsive suite in CI)

## 4. Close

- [x] 4.1 Domain and API docs
- [ ] 4.2 Verification and independent review; read-only count returns 0; staging acceptance
