## Why

Malformed JSON request bodies return 500 and log "Unhandled error" because the error handler does not recognize body-parser errors.

## What Changes

- `errorHandler` maps body-parser errors by `type`: `entity.parse.failed` to 400, `entity.too.large` to 413, `encoding.unsupported` and `charset.unsupported` to 415, with `{ message }` and no unhandled-error log. The single `express.json` parser serves REST, `/v1` and MCP, so all three are covered.

## Capabilities

### Modified Capabilities
- `public-rest-api`: body-parser failures return client errors.

## Impact

- Code: `apps/api/src/middleware/errorHandler.ts` (+ test). Docs: `docs/api/README.md`, `docs/architecture/overview.md`. No schema or dependency changes.
