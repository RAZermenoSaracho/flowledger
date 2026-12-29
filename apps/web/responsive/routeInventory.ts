/** One concrete URL to audit for a router path, with the fixture variants to audit it under. */
export type InventoryUrl = { url: string; variants?: ("populated" | "empty" | "loading")[] };

/** Audit entry for one router path. `auth: false` audits it as a signed-out visitor. */
export type InventoryEntry = { pattern: string; auth: boolean; urls: InventoryUrl[] };

const both = ["populated", "empty"] as const;

/**
 * Every path declared in `src/main.tsx`, with the URLs audited for it. Parametrized paths use the fixture ids from
 * `fixtures/data.ts`. The route-inventory unit test fails when a router path is missing here, so a new route cannot skip coverage.
 */
export const routeInventory: InventoryEntry[] = [
  { pattern: "/login", auth: false, urls: [{ url: "/login" }] },
  { pattern: "/register", auth: false, urls: [{ url: "/register" }] },
  { pattern: "/auth/oauth/callback", auth: false, urls: [{ url: "/auth/oauth/callback?error=access_denied" }] },
  { pattern: "/oauth/authorize", auth: true, urls: [{ url: "/oauth/authorize?req=fixture-request" }] },
  { pattern: "/", auth: true, urls: [{ url: "/", variants: [...both] }] },
  { pattern: "/transactions", auth: true, urls: [{ url: "/transactions", variants: [...both] }] },
  { pattern: "/transactions/new", auth: true, urls: [{ url: "/transactions/new" }] },
  { pattern: "/transactions/:id", auth: true, urls: [{ url: "/transactions/tx-long" }, { url: "/transactions/tx-transfer" }, { url: "/transactions/tx-usd" }] },
  { pattern: "/transactions/:id/edit", auth: true, urls: [{ url: "/transactions/tx-long/edit" }] },
  { pattern: "/accounts", auth: true, urls: [{ url: "/accounts", variants: [...both] }] },
  { pattern: "/accounts/new", auth: true, urls: [{ url: "/accounts/new" }] },
  { pattern: "/accounts/:id", auth: true, urls: [{ url: "/accounts/acc-checking" }, { url: "/accounts/acc-card" }, { url: "/accounts/acc-card?tab=credit-card" }, { url: "/accounts/acc-invest" }] },
  { pattern: "/notification-models", auth: true, urls: [{ url: "/notification-models", variants: [...both] }, { url: "/notification-models?tab=public" }] },
  { pattern: "/notification-library", auth: true, urls: [{ url: "/notification-library" }] },
  { pattern: "/notification-models/new", auth: true, urls: [{ url: "/notification-models/new" }] },
  { pattern: "/notification-models/:id", auth: true, urls: [{ url: "/notification-models/nm-1" }, { url: "/notification-models/nm-1?tab=queue" }, { url: "/notification-models/nm-1?tab=logs" }, { url: "/notification-models/nm-1?tab=logs&run=run-1" }] },
  { pattern: "/notifications", auth: true, urls: [{ url: "/notifications", variants: [...both] }, { url: "/notifications?notificationId=n-1" }, { url: "/notifications?notificationId=n-12" }, { url: "/notifications?notificationId=gone" }] },
  { pattern: "/categories", auth: true, urls: [{ url: "/categories", variants: [...both] }] },
  { pattern: "/groups", auth: true, urls: [{ url: "/groups", variants: [...both] }] },
  { pattern: "/groups/:id", auth: true, urls: [{ url: "/groups/grp-1" }, { url: "/groups/grp-2" }] },
  { pattern: "/reports", auth: true, urls: [{ url: "/reports", variants: [...both] }] },
  { pattern: "/shared-expenses", auth: true, urls: [{ url: "/shared-expenses" }] },
  {
    pattern: "/debts",
    auth: true,
    urls: [
      { url: "/debts", variants: [...both, "loading"] },
      { url: "/debts?tab=awaiting", variants: [...both] },
      { url: "/debts?tab=balances", variants: [...both] },
      { url: "/debts?tab=settlementRequests&settlementSub=byMe", variants: [...both] },
      { url: "/debts?tab=settlementRequests&settlementSub=forMe", variants: [...both] },
      { url: "/debts?tab=reversalRequests&reversalSub=byMe", variants: [...both] },
      { url: "/debts?tab=reversalRequests&reversalSub=forMe", variants: [...both] },
      { url: "/debts?tab=pending&pending=forMe" },
      { url: "/debts?tab=settled", variants: [...both] },
      { url: "/debts?tab=settled&settlementId=sr-reversed-long" },
      { url: "/debts?tab=sharedExpenses", variants: [...both] }
    ]
  },
  { pattern: "/debts/balances/:personKey", auth: true, urls: [{ url: "/debts/balances/user%3Auser-ana" }, { url: "/debts/balances/user%3Auser-bob" }] },
  { pattern: "/debts/shared-expenses/:id", auth: true, urls: [{ url: "/debts/shared-expenses/se-1" }, { url: "/debts/shared-expenses/se-2" }] },
  { pattern: "/profile", auth: true, urls: [{ url: "/profile" }, { url: "/profile?tab=security" }] },
  { pattern: "/profile/developer", auth: true, urls: [{ url: "/profile/developer" }] },
  { pattern: "/profile/edit", auth: true, urls: [{ url: "/profile/edit" }] },
  { pattern: "*", auth: true, urls: [{ url: "/no-such-page" }] }
];
