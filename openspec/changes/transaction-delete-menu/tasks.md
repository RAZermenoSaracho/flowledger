## 1. Implementation

- [ ] 1.1 `TransactionRow`: pass `actionsDisplay="menu"`
- [ ] 1.2 `TransactionsPage`: show `deleteTransaction.error` as an alert

## 2. Verification

- [ ] 2.1 Tests: no inline Delete at a wide card width; menu Delete opens the dialog; rejected delete shows the alert (fails before the change)
- [ ] 2.2 Responsive: existing suite passes; check 320, 375 and desktop with the menu open on the last row
- [ ] 2.3 typecheck, lint, web tests, `openspec validate --all --strict`, independent review
