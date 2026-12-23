## 1. Implementation

- [ ] 1.1 Data router wrapper in `main.tsx`; `renderWithProviders` and affected suites on `createMemoryRouter`
- [ ] 1.2 `LeaveGuard` in `FormView`; remove the back-arrow dialog state and `onBackClick`
- [ ] 1.3 `discard: true` on delete and leave redirects

## 2. Verify

- [ ] 2.1 Tests: every spec scenario, including a single dialog from the back arrow
- [ ] 2.2 All routes still resolve (OAuth callback and authorize, redirects, unknown path); push-click navigation
- [ ] 2.3 Docs, web tests, typecheck, lint, responsive suite, openspec; staging check on mobile and desktop
