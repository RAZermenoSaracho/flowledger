## 1. Implementation

- [x] 1.1 Reproduce both problems at 320 and 375 px
- [x] 1.2 `FilterBuilder` on `ModalDialog`, backdrop close, focus return
- [x] 1.3 `SearchBar` chip wrapping below `sm`

## 2. Verification

- [ ] 2.1 Tests: `cancel` event discards the draft and keeps chips; focus returns; inner-control Escape keeps the editor open
- [x] 2.2 Playwright scenario with long chips at 320, 375 and desktop; editor open at the same widths
- [ ] 2.3 typecheck, lint, web tests, `openspec validate --all --strict`, independent review
