## 1. Data

- [ ] 1.1 Migration with the approved statement; test on a seeded database: values unchanged, history rows, stop on a transaction or link, rollback
- [ ] 1.2 `cash_migration` history reason and label

## 2. API

- [ ] 2.1 `valueAccountHoldings` adds cash; aggregate `cash`; goals use it; tests reconcile value = cash + holdings on list, detail, holdings, net worth, `/v1`, MCP
- [ ] 2.2 Refuse own-currency cash holdings, including by account currency change
- [ ] 2.3 Financial overview: retire the disclosure; allocation report counts cash, discloses negative cash
- [ ] 2.4 MCP descriptions

## 3. Web

- [ ] 3.1 Initial balance shown for holding accounts; header cash line; cash picker excludes the account currency
- [ ] 3.2 Component tests and 320 px check

## 4. Close

- [ ] 4.1 Domain and API docs
- [ ] 4.2 Verification and independent review; read-only count returns 0; staging acceptance
