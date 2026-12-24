## 1. Implementation

- [x] 1.1 Reproduce both problems at 320 and 375 px
- [x] 1.2 `FilterBuilder` on `ModalDialog`, backdrop close, focus return
- [x] 1.3 `SearchBar` single-row, horizontally scrolling chips at every width

## 2. Verification

- [ ] 2.1 Tests: `cancel` event discards the draft and keeps chips; focus returns; inner-control Escape keeps the editor open — Checked 2026-12-23 in Chrome 150 (headless, macOS, browser-level key presses, not a physical keyboard): with the date picker open, the first Escape closes only the picker and the second closes the editor. Native select: NOT verified, its macOS popup menu does not open headless and OS-level key presses were not permitted on this machine. Safari was not checked.
- [x] 2.2 Playwright scenario: 0, 1, 3 and 8 long chips keep the bar height at 320, 375, 390, 430 and desktop; editor open
- [x] 2.3 typecheck, lint, web tests, `openspec validate --all --strict`, independent review
