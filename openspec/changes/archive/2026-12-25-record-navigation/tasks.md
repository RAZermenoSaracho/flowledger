## 1. Shared pieces

- [x] 1.1 `useRecordPager` (position, neighbours, boundary window, dedupe) with unit tests
- [x] 1.2 `FormView`: pager control, dirty confirmation, disabled states, keep `location.state` on tab switch, wrapping header
- [x] 1.4 `useListView`, `usePagination` initial offset, `SearchBar` initial group-by; test that restore does not reset the offset, including before account/category fields load

## 2. Record types

- [x] 2.1 Transactions (main list, grouped, account and group tabs)
- [x] 2.2 My notification models
- [x] 2.3 Accounts, Groups, Shared expenses, Balances

## 3. Verification

- [x] 3.1 Tests per spec scenario (msw): boundary both directions, deep link, filter-leaving edit, revoked neighbour, dirty dialog, new-record creation still works
- [x] 3.2 Playwright at 320, 375 and desktop: record header with pager, clean and dirty (CI responsive suite)
- [x] 3.3 typecheck, lint, web tests, docs under `docs/`, `openspec validate --all --strict`, independent review

## 4. Owner adjustments after acceptance

- [x] 4.1 Wrap around both ends, tests first
- [x] 4.2 Previous and Next share the options menu trigger's style; responsive box assertions (CI)
- [x] 4.3 Web tests, typecheck, lint, docs check, `openspec validate --all --strict`
