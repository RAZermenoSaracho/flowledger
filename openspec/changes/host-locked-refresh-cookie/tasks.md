## 1. Implementation

- [ ] 1.1 Name and path by `secureAttribute()`; read new then old; expire the old names on set and clear
- [ ] 1.2 Unit tests per spec scenario; update integration tests; login, refresh, logout, password and email change keep the current device

## 2. Verify

- [ ] 2.1 Docs; API tests, typecheck, lint, docs:check, openspec, security review
- [ ] 2.2 Staging: a session opened before the deploy survives it; DevTools shows the new cookie; landing gateway still routes
- [ ] 2.3 Create the follow-up task that removes the old-name fallback
