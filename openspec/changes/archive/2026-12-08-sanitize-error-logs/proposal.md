## Why

Unexpected errors are logged as raw objects (`console.error(error)`). Prisma and HTTP-client errors embed request values (emails, query arguments, `meta`, response bodies) in `message`, so personal and financial data reaches process logs.

## What Changes

- New `describeError` helper returning a log-safe summary: error name, string `code`, Prisma known-request code, HTTP status, optional caller context, and stack frames only. Never message, meta, cause or bodies.
- Every site that logged a raw error object uses it; existing log labels are kept.
- Logging rule added to `docs/architecture/security.md`. HTTP responses are unchanged.

## Capabilities

### Modified Capabilities
- `deployment-security`: error logging never includes error messages or request data.

## Impact

`apps/api/src/utils/describeError.ts` and the log sites in `middleware/errorHandler.ts`, `modules/mcp/utils/toolResult.ts`, the Google link and refresh-token services, the Frankfurter and Binance read services and the Syncfy webhook failure marker.
