# Code style

Canonical comment standard, file-role structure and naming conventions for every file in the monorepo. The condensed always-loaded checklist is [`.claude/rules/code-style.md`](../../.claude/rules/code-style.md); the per-app layering these roles map to is in [`apps/api/CLAUDE.md`](../../apps/api/CLAUDE.md) and [`apps/web/CLAUDE.md`](../../apps/web/CLAUDE.md). Testing placement rules are in [Testing](testing.md). The overall workflow is in [Workflow](workflow.md).

## Comment standard

Every exported function, class, type, interface, component, and hook gets a `/** ... */` TSDoc block immediately above it, explaining:
- what it does (one sentence, if not already obvious from the name)
- parameters and return value, when their meaning isn't obvious from names/types alone
- any non-obvious behavior, edge case, or invariant a caller needs to know

An inline `//` comment is acceptable only when it explains a genuinely non-obvious **why** — a hidden constraint, a workaround for a specific limitation, a subtle invariant — that cannot be inferred from reading the code and its names. Prefer fixing the naming/structure so the comment becomes unnecessary over adding one. Private/unexported helpers don't need TSDoc, but a `//` on one still has to clear this same "non-obvious why" bar.

**Never write:**
- A comment narrating a fix, a session, or a past state of the code (`// fixed this bug`, `// this now correctly handles...`, `// regression test for #123`, `// removed the old approach`). That belongs in a commit message or PR description — it rots the moment the code changes again.
- A comment that just restates the next line (`// increment count` above `count++`).
- A `no-op: ...` explanation on an empty callback. If a caller has nothing to do because other code already handles it, document that once, at the definition of the thing that handles it — not at every call site relying on it.
- A comment re-explaining something already documented at a higher level (e.g. re-stating a mutation's invalidation behavior at every call site instead of once on the mutation).

**Before / after:**

```ts
// Before
onCreated={async () => {
  // no-op: mutation inside the form already invalidates queries
}}

// After — documented once, at the mutation that owns the behavior:
/** Called after `saveTransaction` already invalidates transactions/accounts/etc. — only needed for behavior beyond that; a no-op is valid. */
onCreated: () => Promise<void>;
...
onCreated={async () => {}}
```

```ts
// Before
// This function now correctly handles the case where accountId is null
function resolveAccount(accountId: string | null) { ... }

// After
/** Resolves an account by id, or `null` for an unlinked/manual record. */
function resolveAccount(accountId: string | null) { ... }
```

## File-role structure

A file's role is fixed by its location: types only in a module's `types.ts` file (or `types/` folder), services only in `services/` files, API clients only in `<module>.client.ts` files, controllers only in `controllers/` files, tests only in a `tests/` folder. Never define a type, a service function, a client call, a controller handler, or a test inline in a file of a different role — relocate it, even if it's small. See `apps/api/CLAUDE.md` and `apps/web/CLAUDE.md` for the exact per-app layering these roles map to, including the full accepted folder structure for each app; see [Testing](testing.md) for the testing-specific placement rules.

---

## Naming conventions

| Thing | Convention | Example |
|---|---|---|
| Files | `camelCase.ts` | `transactions.routes.ts` |
| Routes file | `<module>.routes.ts` | `accounts.routes.ts` |
| Service file | `<role>.service.ts` under a module's `services/` folder | `read.service.ts` |
| Test file | `<subject>.test.ts`, in that subject's `tests/` folder | `services/tests/create.service.test.ts` |
| Prisma models | `PascalCase` | `TransactionRelation` |
| DB columns | `camelCase` (Prisma convention) | `createdAt`, `providerCredentialId` |
| Env vars | `SCREAMING_SNAKE_CASE` | `SYNCFY_AUTO_SYNC_ENABLED` |
| API routes | `kebab-case` | `/shared-expenses`, `/monthly-cashflow` |
| React components | `PascalCase.tsx` | `AppLayout.tsx` |
| Custom hooks | `useCamelCase.ts` | `useAuth.ts` |
| Vite env vars | `VITE_*` prefix | `VITE_API_URL` |
