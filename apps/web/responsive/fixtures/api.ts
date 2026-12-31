import { OTHER_USERS_CATEGORY_RECORDS_MESSAGE, OTHER_USERS_GROUP_RECORDS_MESSAGE } from "@flowledger/shared";
import type { Page } from "@playwright/test";
import {
  ACCOUNTS, ANA, BOB, CARD_BILLING, CATEGORIES, DEBTS, EMPTY_DEBTS, GROUPS, LONG_SENTENCE, ME, ME_PUBLIC, NOTIFICATIONS, SHARED_EXPENSES, TRANSACTIONS, UNBROKEN
} from "./data";

/** Origin the web build is compiled against (`VITE_API_URL`); every request to it is answered from fixtures. */
export const API_ORIGIN = "https://api.fixture.test";

/** `populated` fills every list; `empty` returns empty collections; `loading` never answers the listed endpoints. */
export type Variant = "populated" | "empty" | "loading";

type Reply = { status?: number; body?: unknown };
type Ctx = { method: string; path: string; params: URLSearchParams; variant: Variant; authed: boolean };

const meta = (total: number) => ({ total, page: 1, pageSize: 50, pageCount: 1, hasNext: false, hasPrevious: false, executionTime: 1 });
const J = (body: unknown): Reply => ({ body });

const model = {
  id: "nm-1", name: `Model ${UNBROKEN}`, description: LONG_SENTENCE, isActive: true, visibility: "private",
  publication: { published: false, latestVersion: null, publishedAt: null }, lastRunStatus: "completed",
  endpointPath: "/v1/notification-models/nm-1/notifications", createdAt: "2026-11-01T00:00:00.000Z", updatedAt: "2026-11-01T00:00:00.000Z",
  code: "def process(text, ctx):\n    return skip('x')\n", slots: [{ key: "card", kind: "account", label: "Card", required: true }],
  bindings: {}, settings: {}, sourceVersionId: null, notifyOnSuccess: false, notifyOnFailure: true, notifyOnSkip: false, queued: 1, processing: 0
};
const run = { id: "run-1", modelId: "nm-1", status: "queued", text: `Compraste $10.00 MXN en ${UNBROKEN}`, reason: "The current price of BTC is unavailable. Try again later.", transactionId: null, receivedAt: "2026-11-13T10:00:00.000Z", startedAt: null, finishedAt: null };
const libraryEntry = {
  modelId: "lib-1", versionId: "v-1", version: 1, name: `Library ${UNBROKEN}`, description: LONG_SENTENCE, slots: [], settings: {},
  publishedAt: "2026-11-01T00:00:00.000Z", author: { username: "someone" }, isOwn: false, installedModelId: null, code: "def process(text, ctx):\n    return skip('x')\n"
};

const none = (ctx: Ctx) => ctx.variant === "empty";

/** Ordered `[method, path regex, handler]` table; the first match answers. */
const routes: [string, RegExp, (ctx: Ctx, m: RegExpMatchArray) => Reply][] = [
  ["POST", /^\/auth\/refresh$/, (c) => (c.authed ? J({ token: "fixture-token", user: ME }) : { status: 401, body: { error: "No session" } })],
  ["GET", /^\/auth\/me$/, () => J({ user: ME })],
  ["GET", /^\/auth\/google\/link$/, () => J({ connected: false })],
  ["GET", /^\/users\/me$/, () => J({ user: ME })],
  ["PUT", /^\/users\/me\/default-time-zone$/, () => J({ user: ME })],
  ["GET", /^\/users\/me\/api-keys$/, (c) => J({ apiKeys: none(c) ? [] : [{ id: "k-1", name: `Key ${UNBROKEN}`, hint: "fl_abcd", scopes: ["read", "write"], expiresAt: null, revokedAt: null, createdAt: "2026-11-01T00:00:00.000Z", lastUsedAt: null }] })],
  ["GET", /^\/users\/me\/oauth-grants$/, (c) => J({ grants: none(c) ? [] : [{ id: "g-1", clientName: `App ${UNBROKEN}`, redirectHost: "client.example.com", scopes: ["read"], createdAt: "2026-11-01T00:00:00.000Z", expiresAt: null, lastUsedAt: null }] })],
  ["GET", /^\/users\/blocks$/, (c) => J({ blocks: none(c) ? [] : [{ id: "b-1", createdAt: "2026-11-01T00:00:00.000Z", user: ANA }] })],
  ["GET", /^\/users\/search$/, () => J({ users: [ANA, BOB] })],
  ["GET", /^\/push\/config$/, () => J({ enabled: false, publicKey: null })],
  ["GET", /^\/notifications$/, (c) => J({ notifications: none(c) ? [] : NOTIFICATIONS })],
  ["GET", /^\/notifications\/unread-count$/, (c) => J({ count: none(c) ? 0 : 3 })],
  ["GET", /^\/currencies$/, () => {
    const fiat = [{ code: "MXN", name: "Mexican Peso", type: "fiat" }, { code: "USD", name: "US Dollar", type: "fiat" }];
    return J({ currencies: fiat, fiat, crypto: [] });
  }],
  ["GET", /^\/currencies\/rate$/, () => J({ from: "USD", to: "MXN", rate: 17.5 })],
  ["GET", /^\/currencies\/securities$/, () => J({ available: false, results: [] })],
  ["DELETE", /^\/categories\/[^/]+$/, () => ({ status: 409, body: { message: OTHER_USERS_CATEGORY_RECORDS_MESSAGE } })],
  ["DELETE", /^\/groups\/[^/]+$/, () => ({ status: 409, body: { message: OTHER_USERS_GROUP_RECORDS_MESSAGE } })],
  ["DELETE", /^\/transactions\/[^/]+$/, () => ({ status: 409, body: {
    message: "This change affects what others owe. Confirm it to continue.", code: "confirmation_required", confirm: "hash",
    consequences: Array.from({ length: 20 }, (_, index) => ({
      participantId: `p-${index}`, participantName: index % 2 ? UNBROKEN : LONG_SENTENCE, currency: "MXN",
      from: "987654321.99", to: "0", paid: "987654321.99", acceptance: "accepted", pendingRequestIds: ["sr-1"]
    }))
  } })],
  ["GET", /^\/categories$/, (c) => {
    // A Group's categories carry its id, which is what offers their budget's calculation.
    const groupId = c.params.get("groupId");
    return J({ categories: none(c) ? [] : CATEGORIES.map((category) => (groupId ? { ...category, groupId } : category)) });
  }],
  ["GET", /^\/categories\/budgets$/, (c) => c.params.get("groupId") ? J({
    month: "2026-11", currency: "MXN", timeZone: "America/Argentina/ComodRivadavia",
    budgets: [{ categoryId: "cat-food", name: "Hotels", color: null, currency: "MXN", limit: "1000", spent: "987654321.99", remaining: "-987653321.99", percent: 98765432.19, partial: true, note: "Partial figure: amounts without an exchange rate are not included." }],
    total: { currency: "MXN", limit: "1000", spent: "987654321.99", remaining: "-987653321.99", percent: 98765432.19, partial: true, note: "Incomplete: limits in another currency are not counted until they are set again." },
    unbudgeted: { currency: "MXN", spent: "987654321.99", partial: false },
    spending: { currency: "MXN", spent: "1975308643.98", partial: false },
    pending: [{ categoryId: "cat-offset", name: UNBROKEN, limit: "987654321.99", currency: "USD" }]
  }) : J({ month: "2026-11", currency: "MXN", budgets: none(c) ? [] : [{
    categoryId: "cat-food", name: CATEGORIES[0]?.name, color: "#e11d48", currency: "MXN", limit: "1000", spent: "987654321.99", remaining: "-987653321.99", percent: 98765432.19, partial: true, note: "Partial figure: amounts without an exchange rate are not included."
  }], total: none(c) ? null : { currency: "MXN", limit: "1000", spent: "987654321.99", remaining: "-987653321.99", partial: true, note: "Partial figure: amounts without an exchange rate are not included." }, undatedShares: ["987654321.99 MXN", "987654321.99 USD"] })],
  ["GET", /^\/groups$/, (c) => J({ groups: none(c) ? [] : GROUPS })],
  ["GET", /^\/groups\/([^/]+)$/, (_c, m) => J({ group: GROUPS.find((g) => g.id === m[1]) ?? GROUPS[0] })],
  ["GET", /^\/accounts$/, (c) => J({ accounts: none(c) ? [] : ACCOUNTS })],
  ["GET", /^\/accounts\/([^/]+)\/breakdown$/, () => J({ scope: "account", currency: "MXN", total: "98765432109.76", rounding: "0.01", cash: "987654321.99", cashRounding: "0.01", partial: true, uncounted: 123456, disclosures: ["rates_missing"], excluded: [], settlements: { count: 0, rows: [] }, lines: [
    { key: "opening", subtotal: "987654321.99", partial: false, rounding: "0", count: null, currencies: [], rows: [] },
    { key: "moneyOut", subtotal: "-123456789.75", partial: true, uncounted: 123456, rounding: "0", count: 1, currencies: [], rows: [{ id: "t", transactionId: "tx-long", name: "A very long dinner name that must wrap on a narrow phone screen without scrolling", date: "2026-11-12T00:00:00.000Z", amount: "123456789012.12", currency: "USD", from: "MXN", summed: "-987654321.99", counted: "-987654321.99", applied: true, rate: null, rateAsOf: null, outdated: false, note: "Fee of 123456789.12 USD recorded; the amount applied is not reduced again" }] }],
    holdings: [{ id: "h", label: "SupercalifragilisticexpialidociousHoldingName", quantity: "123456789012.123456789", unitPrice: "987654321.99", priceCurrency: "EUR", pricedAt: "2026-11-01T00:00:00.000Z", rate: "18.123456789", rateAsOf: "2026-11-01T00:00:00.000Z", outdated: true, value: null, missingReason: "rate_unavailable" }] })],
  ["GET", /^\/accounts\/([^/]+)\/holdings$/, (_c, m) => J({ accountId: m[1], holdings: [], valuation: { currency: "USD", cash: "0.00", value: "0.00", status: "empty", missingCount: 0, holdingCount: 0, outdatedAsOf: null } })],
  ["GET", /^\/accounts\/acc-card\/credit-card$/, () => J(CARD_BILLING)],
  ["GET", /^\/accounts\/([^/]+)\/credit-card$/, () => ({ status: 404, body: { error: "Not found" } })],
  ["GET", /^\/accounts\/([^/]+)$/, (_c, m) => J({ account: ACCOUNTS.find((a) => a.id === m[1]) ?? ACCOUNTS[0] })],
  ["GET", /^\/providers\/connectors$/, () => J({ connectors: [] })],
  ["GET", /^\/reports\/category-records$/, () => J({ categoryId: "c", scope: "group", currency: "MXN", total: "98765432109.76", rounding: "0.01", partial: true, settlements: { count: 1, rows: [{ transactionId: "tx-long", name: "A very long settlement record name that must wrap on a narrow phone screen without scrolling", date: "2026-12-01T12:00:00.000Z", amount: "123456789012.123456", currency: "USD" }] }, excluded: ["SHIB"], disclosures: ["rates_missing"], lines: [
    { key: "expenses", subtotal: "123456789.75", partial: true, rounding: "-0.01", count: 1, currencies: [{ currency: "USD", amount: "123456789012.123456", converted: null, rate: null, rateAsOf: null, outdated: false }], rows: [{ id: "t", name: "A very long dinner name that must wrap on a narrow phone screen without scrolling", date: null, amount: "123456789012.123456", currency: "USD", from: "USD", summed: "123456789012.123456", counted: null, applied: false, rate: null, rateAsOf: null, outdated: false, transactionId: "tx-long" }] },
    { key: "otherMembers", subtotal: "98641975320.01", partial: true, rounding: "0", count: null, currencies: [], rows: [] }] })],
  ["GET", /^\/transactions\/summary$/, (c) => J({ currency: "MXN", income: none(c) ? 0 : 45000, expenses: none(c) ? 0 : 987654321.99, balance: none(c) ? 0 : -987609321.99,
    byCurrency: none(c) ? [] : [{ currency: "MXN", income: 45000, expenses: 987654321.99 }, { currency: "USD", income: 123456789012.5, expenses: 98765432109.75 }],
    estimated: !none(c), partial: !none(c), excluded: none(c) ? [] : ["XMR", "DAI", "SHIB"], disclosures: none(c) ? [] : ["rates_missing"] })],
  ["GET", /^\/transactions\/imported\/pending-count$/, (c) => J({ count: none(c) ? 0 : 2 })],
  ["GET", /^\/transactions\/imported$/, (c) => J({ importedTransactions: none(c) ? [] : [{
    id: "imp-1", provider: "syncfy", providerAccountId: "p-1", providerTransactionId: "t-1", description: `${LONG_SENTENCE} ${UNBROKEN}`,
    amount: "-123456.78", currency: "MXN", transactionDate: "2026-11-09T00:00:00.000Z", status: "pending", createdAt: "2026-11-09T00:00:00.000Z", updatedAt: "2026-11-09T00:00:00.000Z"
  }], total: none(c) ? 0 : 1, pendingCount: none(c) ? 0 : 1 })],
  ["GET", /^\/transactions$/, (c) => J({ data: none(c) ? [] : TRANSACTIONS, meta: meta(none(c) ? 0 : TRANSACTIONS.length) })],
  ["GET", /^\/transactions\/([^/]+)$/, (_c, m) => J({ transaction: { ...(TRANSACTIONS.find((t) => t.id === m[1]) ?? TRANSACTIONS[0]) } })],
  ["GET", /^\/reports\/summary$/, (c) => J({ currency: "MXN", summary: {
    totalIncome: 45000, totalGrossIncome: 45000, totalNetIncome: 45000, totalExpenses: none(c) ? 0 : 987654321.99, totalGrossExpenses: 987654321.99,
    totalExpenseReimbursements: 0, totalNetExpenses: 987654321.99, currentBalance: 123456789.12, reportIncome: 45000, reportExpenses: 987654321.99, reportBalance: -987609321.99
  } })],
  ["GET", /^\/reports\/by-category$/, (c) => J({ currency: "MXN", incomeCategories: [], expenseCategories: none(c) ? [] : [{
    categoryId: "cat-food", categoryName: CATEGORIES[0]?.name, categoryType: "expense", categoryColor: "#e11d48", type: "expense", total: 1000, grossIncomeTotal: 0, incomeOffsetTotal: 0,
    netIncomeTotal: 0, grossExpenseTotal: 1000, reimbursementTotal: 0, netExpenseTotal: 1000, displayName: CATEGORIES[0]?.name, displayTotal: 1000, chartTotal: 1000, fill: "#e11d48"
  }] })],
  ["GET", /^\/reports\/monthly-cashflow$/, (c) => J({ currency: "MXN", cashflow: none(c) ? [] : ["2026-09", "2026-10", "2026-11"].map((month, i) => ({
    month, income: 45000, expenses: 30000 + i * 1000, grossExpenses: 30000, expenseReimbursements: 0, netExpenses: 30000, grossIncome: 45000, incomeOffsets: 0, netIncome: 45000, balance: 15000, reportIncome: 45000, reportExpenses: 30000
  })) })],
  ["GET", /^\/reports\/asset-allocation$/, (c) => J(none(c)
    ? { currency: "MXN", total: 0, partial: false, rows: [], excluded: [], stale: [], negativeCash: [], accountsWithoutHoldings: [], oldestPriceAt: null }
    : {
      currency: "MXN", total: 987654321.99, partial: true,
      rows: [{ kind: "crypto", value: 987000000, percent: 99.9 }, { kind: "etf", value: 654321.99, percent: 0.1 }],
      excluded: ["Averyveryveryverylonginvestmentaccountnamewithoutanyspaces · UNPRICEDSYMBOLWITHAVERYLONGCODE"],
      stale: [{ name: "International brokerage account · VWRA", asOf: "2025-01-05T10:00:00.000Z" }],
      negativeCash: ["Averyveryveryverylonginvestmentaccountwithnegativecashandnospaces"],
      accountsWithoutHoldings: ["An empty crypto wallet with a long descriptive name"],
      oldestPriceAt: "2025-01-05T10:00:00.000Z"
    })],
  ["GET", /^\/reports\/recurring-expenses$/, (c) => J(none(c)
    ? { currency: "MXN", monthlyEstimate: 0, partial: false, truncated: false, excluded: [], disclosures: [], items: [] }
    : {
      currency: "MXN", monthlyEstimate: 987654321.99, partial: true, truncated: true, excluded: ["XYZ"], disclosures: ["rates_missing", "stale_prices"], pricesAsOf: "2025-01-05T10:00:00.000Z",
      items: [
        { name: "Averyveryverylongsubscriptiondescriptionwithoutanyspacesreference0001234567890", category: "A category with a long descriptive name", currency: "MXN", amount: 987654321.99, occurrences: 12, lastDate: "2026-11-05", inEstimate: true },
        { name: "Hosting", category: null, currency: "XYZ", amount: 10, occurrences: 3, lastDate: "2026-11-01", inEstimate: false }
      ]
    })],
  ["GET", /^\/reports\/financial-overview$/, () => J({
    currency: "MXN",
    netWorth: { status: "ok", total: -987654321.99, accounts: 123456789.12, owedToMe: 45000, iOwe: 987654321.99, partial: true, excluded: [`Wallet ${UNBROKEN} · XYZ`], awaitingAcceptance: 3 },
    savingsRate: { status: "no_data", month: "2026-10" }, disclosures: ["rates_missing", "synced_balances", "negative_account_cash"]
  })],
  ["GET", /^\/debts$/, (c) => J(none(c) ? EMPTY_DEBTS : DEBTS)],
  ["POST", /^\/settlement-reversals\/([^/]+)\/(approve|reject|cancel)$/, (_c, m) =>
    m[1] === "rev-conflict"
      ? { status: 409, body: { message: "Reversal is no longer open" } }
      : { body: { reversal: { id: m[1], settlementRequestId: "sr-reversed-long" }, debt: {}, message: `Reversal ${m[2]} done. ${LONG_SENTENCE}` } }],
  ["GET", /^\/settlement-reversals$/, () => J({ reversals: [], total: 0, page: 1, pageSize: 20 })],
  ["GET", /^\/settlements\/([^/]+)\/approval-preview$/, (_c, m) => J({ preview: {
    settlementRequestId: m[1], amount: "400.00", currency: "MXN",
    own: { name: LONG_SENTENCE, amount: "400.00", currency: "MXN", account: { id: "acc-checking", name: ACCOUNTS[0]?.name, currency: "MXN" }, accountAmount: null, category: { id: "cat-settle-in", name: "Settlements received" }, expenseOffsetCategory: null },
    counterparty: { role: "debtor", user: BOB, amount: "400.00", currency: "MXN" }, debt: { outstandingBefore: "400.00", outstandingAfter: "0.00", statusAfter: "paid" }, blockers: []
  } })],
  ["GET", /^\/shared-expenses$/, (c) => J({ sharedExpenses: none(c) ? [] : SHARED_EXPENSES })],
  ["GET", /^\/shared-expenses\/([^/]+)$/, (_c, m) => J({ sharedExpense: SHARED_EXPENSES.find((s) => s.id === m[1]) ?? SHARED_EXPENSES[0] })],
  ["GET", /^\/notification-models$/, (c) => J({ data: none(c) ? [] : [model], meta: meta(none(c) ? 0 : 1) })],
  ["GET", /^\/notification-models\/([^/]+)\/(queue|logs)$/, (c) => J({ data: none(c) ? [] : [run], meta: meta(none(c) ? 0 : 1) })],
  ["GET", /^\/notification-models\/([^/]+)$/, () => J({ model })],
  ["GET", /^\/notification-library$/, (c) => J({ data: none(c) ? [] : [libraryEntry] })],
  ["GET", /^\/notification-library\/([^/]+)$/, () => J({ entry: libraryEntry })],
  ["GET", /^\/oauth\/authorize\/context$/, () => J({
    client: { name: `Client ${UNBROKEN}`, redirectHost: "client.example.com" }, scopes: { requested: ["read", "write"] }, user: { email: ME.email }
  })],
  ["POST", /^\/notification-models\/parse-rules$/, () => J({ unsupported: [{ line: 1, message: "Visual editor not available for this script" }] })]
];

/**
 * Installs the deterministic API for one page: answers every request to {@link API_ORIGIN} from fixtures and
 * returns the list of requests no fixture matched (the spec fails on a non-empty list so fixtures cannot rot).
 * `authed` false makes `/auth/refresh` answer 401, as for a signed-out visitor.
 */
export async function installApi(page: Page, opts: { variant: Variant; authed: boolean }) {
  const unmatched: string[] = [];
  await page.route(`${API_ORIGIN}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const cors = {
      "access-control-allow-origin": request.headers().origin ?? "*",
      "access-control-allow-credentials": "true",
      "access-control-allow-headers": "authorization, content-type",
      "access-control-allow-methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS"
    };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const ctx: Ctx = { method: request.method(), path: url.pathname, params: url.searchParams, variant: opts.variant, authed: opts.authed };
    if (opts.variant === "loading" && /^\/(debts|transactions|accounts|groups|shared-expenses|notification-models|reports)/.test(url.pathname)) return; // left pending on purpose
    for (const [method, pattern, handler] of routes) {
      const match = url.pathname.match(pattern);
      if (method === ctx.method && match) {
        const reply = handler(ctx, match);
        return route.fulfill({ status: reply.status ?? 200, headers: cors, contentType: "application/json", body: JSON.stringify(reply.body ?? {}) });
      }
    }
    unmatched.push(`${ctx.method} ${url.pathname}`);
    return route.fulfill({ status: 404, headers: cors, contentType: "application/json", body: JSON.stringify({ error: "No fixture" }) });
  });
  return unmatched;
}

export { ME_PUBLIC };
