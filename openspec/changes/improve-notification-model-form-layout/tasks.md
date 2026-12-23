## 1. Layout

- [x] 1.1 `ModelFormTab`: General block in the order Name, Active, Library, Description; description `rows={4}` with `[field-sizing:content]` and `min-h-24` (browsers without it keep a scrollable, resizable box)
- [x] 1.2 `CopyRow`: stack below `sm`, value full width, `whitespace-pre-wrap`

## 2. Verify

- [x] 2.1 Component tests for the block order and `CopyRow`; existing copy tests pass
- [ ] 2.2 Responsive suite for `/notification-models/:id`, `/notification-models/new` and `/profile` at 320, 375 and desktop; check by eye that the button sits under the value
- [x] 2.3 Web tests, `npm run typecheck`, `npm run lint`, `openspec validate --all --strict`
