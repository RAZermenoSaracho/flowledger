## 1. Implementation

- [x] 1.1 Data router wrapper in `main.tsx`; `renderWithProviders` and affected suites on `createMemoryRouter`
- [x] 1.2 `LeaveGuard` in `FormView`; remove the back-arrow dialog state and `onBackClick`
- [x] 1.3 `discard` state on create, delete and leave redirects
- [x] 1.4 Personal category create form and group category create and edit forms

## 2. Verify

- [x] 2.1 Tests: every spec scenario, including a single dialog from the back arrow
- [x] 2.2 All routes still resolve (OAuth callback and authorize, redirects, unknown path); push-click navigation
- [x] 2.3 Docs, web tests, typecheck, lint, responsive suite, openspec; staging check on mobile and desktop (owner accepted on staging 2026-12-30, 6/6)
