## 1. Shared card

- [x] 1.1 `RecordCard`: `to`/`linkState`/`onOpen`, stretched target, stacking, focus ring, TSDoc

## 2. Lists

- [x] 2.1 Transactions: use `to`, remove Edit and `onEdit`
- [x] 2.2 My notification models and Awaiting acceptance: use `to`
- [x] 2.3 Categories (personal and group): use `onOpen`, remove Edit

- [x] 2.4 Whole-card hover from `RecordCard`, no title underline; Balances and Shared expenses use `to`

## 3. Verification

- [x] 3.1 Component tests: link/button rendered once, no interactive element inside another, menu actions do not navigate, Enter opens, read-only category card inert
- [x] 3.2 Playwright at 320, 375 and desktop: click card body opens the record; click menu does not; open menu is not covered by the next card
- [x] 3.3 typecheck, lint, web tests, `openspec validate --all --strict`, independent review
