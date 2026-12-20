## Why

zod 3.25.x is flagged by GHSA-mrhx-c7xc-m3w5 (high): validating an oversized array against a constrained schema (`array().max(n)`) builds one issue per element. Measured: a 1M-element invalid array yields 1,000,001 issues and 285-837 MB of heap on 3.25.76. Only the zod 4 API is patched (4.6.6+, 4.6.7 checked): it rejects an oversized collection with one issue before parsing elements. The `zod/v3` compat path stays vulnerable even in 4.6.7, so only a full move to v4 imports removes the code. The owner wants it fixed, with no exception. Odoo #223.

## What Changes

- `zod` becomes `^4.6.7` in `packages/shared` and `apps/api`, imported from `"zod"` (v4) everywhere. The lockfile must resolve exactly one zod copy: the MCP SDK, `zod-to-json-schema` and `eslint-plugin-react-hooks` accept `^4`, but a plain bump leaves them on a hoisted 3.25.76, so their lock entries are regenerated. `npm audit` must report no zod advisory.
- Update schemas stop applying defaults. v4 keeps `.default()` through `.partial()`, so `PATCH /accounts/:id {}` would write `currency: "USD"` and `initialBalance: "0"`. `updateAccountSchema`, `updateSharedExpenseSchema` and the `list_settlement_reversals` tool schema are rebuilt from default-free bases; create schemas keep their defaults. The same rule applies to the MCP `update_*` tool shapes.
- MCP fixes: `registerUserWriteTools` uses `.shape` instead of the removed `.innerType()`; `holdingUpsertSchema.manualPricedAt` no longer uses `z.coerce.date()` (it throws "Date cannot be represented in JSON Schema" and breaks `tools/list` for every tool), taking a string or epoch-millisecond number and producing a `Date`; `create_notification_model` takes `code` without a default so `rules` alone is accepted.
- Compile-level changes: `errorMap` becomes `error`; `optionalArraySchema` typing so report filter types stay optional; one test moves from `zodToJsonSchema` to `z.toJSONSchema`.
- Regression tests: update schemas return `{}` for `{}`; `create_notification_model` with `rules` only succeeds; `tools/list` through an in-memory SDK client succeeds and its tool JSON schemas are snapshotted; `errorHandler` and MCP `fail` keep the `flatten()` shape (`formErrors`, `fieldErrors`); datetime and integer boundaries; an oversized `array().max(n)` input fails fast with one issue.

## Approved contract changes (owner-approved; each documented in `docs/api` and covered by a test)

1. **Default message wording.** Built-in texts change, for example "Required" becomes "Invalid input: expected string, received undefined", "String must contain at least 8 character(s)" becomes "Too small: expected string to have >=8 characters", and `dateStringSchema` failures read "Invalid input". Custom messages are unchanged. Codes and paths are unchanged in 28k+ probed cases; missing enum fields change from `invalid_type` to `invalid_value`. Reaches REST and `/v1` `issues.fieldErrors`, MCP error text and web forms. Alternative: pin the old wording with per-field messages.
2. **Stricter input.** `datetime({ offset: true })` rejects `+0200` and times without seconds (`T10:00Z`); `.int()` rejects values above 2^53 (the only ints are page, offset, page size and `paymentDueValue`). The web client only emits `toISOString()` (`apps/web/src/utils/dateTime.ts:103,109,125`, `transactionValidation.ts:69`), docs only show `...00.000Z`, and no `+hhmm` literal exists in docs or source; third-party `/v1` or MCP clients sending `+0200` would now get a 400.
3. **MCP tool JSON schema form.** Advertised schemas change in all 46 probed tools: `additionalProperties: false` disappears, discriminated unions use `oneOf` instead of `anyOf`, datetime `pattern` and `propertyNames` appear. Runtime acceptance is unchanged: the SDK builds a non-strict object from the tool shape (`zod-compat.js` `objectFromShape`) and strips unknown keys before the handler in both versions.

## Capabilities

### New Capabilities
- `schema-validation`: update schemas apply no defaults; the validation library has no known high advisory.

### Modified Capabilities
- `mcp-server`: `tools/list` succeeds for every registered tool.

## Impact

`package.json` files and `package-lock.json`; `packages/shared/src/schemas/{accounts,sharedExpenses,debts,mcp,mcpNotificationModels,notificationModels,common}.ts`; `apps/api/src/modules/mcp/controllers/tools.user.controller.ts`; tests in shared, `apps/api/src/modules/mcp`, `reports` and `apps/web` (`IdentityFields.test.tsx` wording); `docs/api/` (error text examples, datetime and integer limits) and `docs/architecture/security.md`. About 12 files, one PR.
