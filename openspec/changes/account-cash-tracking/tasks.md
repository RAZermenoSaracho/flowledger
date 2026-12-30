## 1. Schema and shared contract
- [ ] 1.1 Migration: `Account.cashTrackingFrom DateTime?`; `migrate deploy` on an empty database and on 8.1's state, no drift.
- [ ] 1.2 Shared: `cashTrackingFrom` (date or null) in the account update schema; `openingQuantity` and `cashTrackingFrom` in the types; history reasons `cash_tracking`, `cash_edit`.

## 2. API
- [ ] 2.1 `valueAccountHoldings`: add the counted movements to the tracked holding (one user-scoped query).
- [ ] 2.2 Account update: turn on, change, clear (history, guards on currency and type), Serializable.
- [ ] 2.3 Holdings update: typed quantity to opening cash; refuse removing the tracked holding.
- [ ] 2.4 MCP `update_account`, `update_holdings` and list descriptions; `/v1` parity.

## 3. Web
- [ ] 3.1 Date control, preview, warning, breakdown, record link, history labels.

## 4. Tests with hand-written figures
- [ ] 4.1 Integration: 1000 opening; 500 before the start, +300, -20 gives 1280; edit to 200 gives 1180; delete gives 980; back-dated 50 before the start stays 980.
- [ ] 4.2 Typed 1250 stores 970; repeated write unchanged; start moved to 2026-12-01 gives 1780; off stores the shown figure.
- [ ] 4.3 Bank 5000 to tracked 1000, 300: 4700, 1300, net worth 6000 before and after; allocation cash 1300.
- [ ] 4.4 Untracked account: holdings and net worth identical with and without transfers into it.
- [ ] 4.5 Imported, settlement and corrected shared rows move the cash once; another user's rows never do.
- [ ] 4.6 Guards, ownership, `/v1` and MCP; web component tests; responsive inventory.

## 5. Docs and checks
- [ ] 5.1 Update holdings, data model, REST and MCP docs.
- [ ] 5.2 typecheck, lint, tests, docs:check, `openspec validate --all --strict`, independent review.
