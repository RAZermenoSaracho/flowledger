## Why

The consent page says write access lets an app "create and update transactions", and read access covers "accounts, categories and transactions". In fact `write` unlocks every MCP write tool (including deleting accounts and transactions, approving settlements, managing groups and publishing notification models) and read covers debts, groups, holdings, notifications, profile and more (`docs/api/mcp.md`). It also points to "Developer settings", which is named "Security & API" (Odoo #178).

## What Changes

Text only, on `OAuthAuthorizePage`:

- Read: "Read your FlowLedger data: profile, accounts and holdings, transactions, reports, debts, groups, shared expenses and notifications"
- Write: "Also make changes, including permanent deletions: edit or delete your records and accounts, approve or reverse settlements, manage groups and blocked users, and publish notification models"
- "Developer settings" becomes "Profile › Security & API".

## Non-goals

Scopes, tokens, session binding, single use and step-up authentication are unchanged.

## Capabilities

### Modified Capabilities

- `mcp-oauth`: consent page permission wording.

## Impact

`apps/web/src/pages/OAuthAuthorize/OAuthAuthorizePage.tsx` and its test. No API change.
