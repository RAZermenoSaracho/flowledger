## 1. Shared pieces

- [ ] 1.1 `useRecordPager` (position, neighbours, boundary window, dedupe) with unit tests
- [ ] 1.2 `FormView`: pager control, dirty confirmation, disabled states, keep `location.state` on tab switch, wrapping header
- [ ] 1.3 Remount detail routes per record id; regression test that an edit never reaches another cached record
- [ ] 1.4 `useListRestore`, `usePagination` initial offset, `SearchBar` initial group-by; test that restore does not reset the offset, including before account/category fields load

## 2. Record types

- [ ] 2.1 Transactions (main list, grouped, account and group tabs)
- [ ] 2.2 My notification models
- [ ] 2.3 Accounts, Groups, Shared expenses, Balances

## 3. Verification

- [ ] 3.1 Tests per spec scenario (msw): boundary both directions, deep link, filter-leaving edit, revoked neighbour, dirty dialog, new-record creation still works
- [ ] 3.2 Playwright at 320, 375 and desktop: record header with pager, clean and dirty
- [ ] 3.3 typecheck, lint, web tests, docs under `docs/`, `openspec validate --all --strict`, independent review
