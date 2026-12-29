## Why

List queries should accept only the fields each list documents.

## What Changes

- Every list declares the field paths its `where` and `sort` accept; any other path returns `400`.
- A list cannot be created without that declaration, and its `include` is fixed by the server.
- `docs/api/README.md` lists the accepted fields.

## Impact

API list services, `packages/shared` constants, API docs. No database change. A client naming an undocumented field now gets `400`.
