## Why

Odoo #185 (investment transactions) needs account and asset rules that the app cannot express today: every `investment` account accepts crypto, so "stock-only" does not exist; `crypto` accounts cannot hold cash, so nothing could later be bought or sold in them; and editing a manual price destroys the previous one. This is release 8.1 of the approved plan. Later releases (cash tracking, then Buy, Sell, Asset Transfer, Swap, performance) are context only and are not part of this change.

## What Changes

- New account setting `acceptsCrypto` (boolean) on web, REST, `/v1` and MCP. It applies to `investment` accounts only: new ones default to `false`; existing ones get `true` only if they hold crypto today.
- Turning it off while the account holds crypto is refused.
- `crypto` accounts accept cash (`fiat`) holdings as well as crypto. Stablecoins stay `crypto`.
- One shared function answers "which holding kinds may this account hold" and replaces the constant and the two hand-written type checks.
- Every manual price set from now on is also stored in a price history. Nothing reads it yet.
- No holding, value, balance or net worth figure changes.

## Decisions

| Account | fiat | stock | etf | crypto | other |
|---|---|---|---|---|---|
| `investment` | yes | yes | yes | only with `acceptsCrypto` | yes |
| `crypto` | yes (new) | no | no | yes | no |
| any other type | no holdings |||||

- **Shared function.** `allowedHoldingKinds({ type, acceptsCrypto })` in `packages/shared` replaces `HOLDING_KINDS_BY_ACCOUNT_TYPE`. Its users: the holdings write service (which today hard-codes `type === "crypto" && kind !== "crypto"`), the account update service (which hard-codes its own crypto check) and the web pickers.
- **Account changes.** A change of `type` or `acceptsCrypto` is refused (400, field error on the field the request changed) when the account holds a kind that is allowed now and would not be allowed after. A change to a type without holdings stays refused while any holding exists, as today.
- **Stored value outside `investment`.** `acceptsCrypto: true` is rejected with a 400 unless the resulting type is `investment`, and leaving `investment` resets it to `false`. For `crypto` accounts the field is `false` and irrelevant: the type itself accepts crypto.
- **`crypto` to `investment`.** `acceptsCrypto` becomes `true` unless the request says `false`, so the change stays allowed and nothing held becomes incompatible. The web form ticks the box when the draft type changes this way.
- **Incompatible stored holdings** (possible in legacy `crypto` accounts, or after a rollback) keep today's treatment: valued, counted, removable, not editable.
- **Concurrency.** A body with `acceptsCrypto` joins the Serializable path that type changes already use, so it cannot interleave with a holdings edit.
- **Price history.** New table `ManualPricePoint(id, holdingId, price Decimal(38,18), currency, pricedAt, createdAt)`, cascade delete with its holding. A row is written, in the same transaction, whenever a create or update writes a manual price, currency or date. Clearing a price writes nothing. No `userId`: future reads go through the holding's. No API, export or UI in this release.
- **Web.** One checkbox, "Accepts crypto", in a new `investment` entry of the existing `ACCOUNT_TYPE_SECTIONS`, on new and existing accounts. The Holdings pickers follow the saved account, as they follow the saved type today. `crypto` accounts now show the kind selector (Crypto, Cash).

## Migration

One Prisma migration, additive, with two hand-written data statements (approving this proposal approves them):

1. `Account.acceptsCrypto boolean NOT NULL DEFAULT false`; `UPDATE` it to `true` for `investment` accounts (archived included) with at least one `crypto` holding.
2. Create `ManualPricePoint`; `INSERT ... SELECT` one row per holding that has a manual price now, copying its price, currency and date, so the value in place today survives its next edit.

No existing column is changed or removed. No `CHECK` constraint: older code must be able to change account types.

## Rollback

Revert the code and leave the schema: older code ignores the column and table. While reverted, `investment` accounts accept crypto again, manual prices set then are not recorded, and cash added to `crypto` accounts stays valued but can only be removed. After redeploying, an account that gained crypto meanwhile has `acceptsCrypto=false`: its crypto stays valued, and editing it needs the box ticked. Dropping the column and table by a later migration loses only the setting and the history.

## Compatibility and Dependencies

- **Behavior change for API and MCP clients:** adding crypto to a new `investment` account now needs `acceptsCrypto: true` first. Reads only gain a field.
- **#150 (PR 269)** rewrites `updateAccount` and also edits `schema.prisma`, the shared account schema and `useAccountForm`. Implement after it merges. `acceptsCrypto` must enter its Serializable condition and its `write` helper, and `useAccountForm`, which builds the `PUT` body key by key and would otherwise drop the field.
- **#147 (PR 263)** groups holdings by kind, so cash in `crypto` accounts counts as cash with no change. It and PR 293 touch `HoldingsTab.tsx`; **#276 (PR 287)** only touches net-worth disclosures. None of them changes these rules.

## Capabilities

### New Capabilities

### Modified Capabilities

- `account-holdings`: which kinds an account accepts, the `acceptsCrypto` setting, manual price history.
- `account-form-view`: the checkbox and the Holdings tab selector.

## Impact

`database/`; `packages/shared` (account schema, constants, types); API `accounts` create, update and holdings-update services and the MCP `update_holdings` description; web account form and Holdings tab; `docs/domains/accounts/holdings.md`, `docs/architecture/data-model.md`, `docs/api/rest-v1.md`, `docs/api/mcp.md`. Size: small to medium.

## Staging Acceptance

1. An existing investment account with crypto has "Accepts crypto" ticked; one without has it clear. Totals and net worth equal the figures noted before deploy.
2. In a stock-only account, Crypto is not offered. Tick the box, save: BTC can be added.
3. With that BTC still held, untick and save: refused with a clear message. Remove the BTC, save, untick: accepted.
4. In a crypto account, add USD cash: accepted and counted. Stock is not offered.
5. Change a crypto account's manual price and save: the value follows. (The history row is checked by the agent in the staging database.)
6. At phone width, the new checkbox and selector show no horizontal scroll.
