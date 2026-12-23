## Why

The consent page says write access lets an app "create and update transactions", and read access covers "accounts, categories and transactions". In fact `write` unlocks every MCP write tool (including deleting accounts and transactions, approving settlements, managing groups and publishing notification models) and read covers debts, groups, holdings, notifications, profile and more (`docs/api/mcp.md`). It also points to "Developer settings", which is named "Security & API" (Odoo #178).

## What Changes

Text only, on `OAuthAuthorizePage`:

- Read: "Read your FlowLedger data: profile, accounts, holdings, categories and transactions; reports; bank imports; debts, settlements, groups and shared expenses; blocked users; notifications; and notification models, including the message text they captured. It can also search for other users by username."
- Write: "Also make changes. It can create, edit and permanently delete your records and accounts, import or ignore bank transactions, and change your preferences. It can share expenses and request, approve or reverse settlements, which can affect other people's balances. It can manage groups and blocked users, and create, install, publish and delete notification models."
- "Developer settings" becomes "Profile › Security & API".

## Non-goals

Scopes, tokens, session binding, single use and step-up authentication are unchanged.

## Capabilities

### Modified Capabilities

- `mcp-oauth`: consent page permission wording.

## Impact

`apps/web/src/pages/OAuthAuthorize/OAuthAuthorizePage.tsx` and its test. No API change.
