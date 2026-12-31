import { getCategoryRecords } from "../../reports/services/categoryRecords.service.js";
import { getAccountBreakdown } from "../../accounts/services/breakdown.service.js";
import { badRequest } from "../../../utils/httpError.js";
import {
  GROUP_TOTALS_NOTICE,
  categoryBudgetsQuerySchema,
  exchangeRateToolSchema,
  getCreditCardToolSchema,
  getReportToolSchema,
  listImportedToolSchema,
  securitySearchQuerySchema,
  transactionIdToolSchema
} from "@flowledger/shared";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getAccountHoldings } from "../../accounts/services/holdings.read.service.js";
import { getCreditCardBilling } from "../../accounts/services/creditCard.read.service.js";
import { listCategoryBudgets } from "../../categories/services/budget.read.service.js";
import { listDebts } from "../../debts/services/read.service.js";
import { capDebtLists } from "../../debts/utils/capDebtLists.js";
import { searchSecurities } from "../../currencies/providers/twelveData/services/search.service.js";
import { getExchangeRate, listCurrencies } from "../../currencies/services/read.service.js";
import { countUnreadNotifications, listNotifications } from "../../notifications/services/read.service.js";
import { getAssetAllocationReport } from "../../reports/services/assetAllocation.service.js";
import {
  getByCategoryReport,
  getMonthlyCashflowReport,
  getSummaryReport
} from "../../reports/services/read.service.js";
import { getRecurringExpensesReport } from "../../reports/services/recurringExpenses.service.js";
import { getTransactionById } from "../../transactions/services/read.service.js";
import { listImportedTransactions } from "../../transactions/services/importedTransactionRead.service.js";
import { getCurrentUser } from "../../users/services/read.service.js";
import { publicUser, serialize } from "../../../utils/serialize.js";
import { capList } from "../../../utils/listCap.js";
import type { McpAuth } from "../types/mcp.types.js";
import { runRead } from "../utils/runTool.js";

const READ_ONLY = { readOnlyHint: true } as const;
const IMPORTED_LIST_CAP = 100;

/** Registers the personal-finance read tools (debts, reports, exchange rate, notifications, import queue) for the credential's user. */
export function registerPersonalReadTools(server: McpServer, auth: McpAuth) {
  const userId = auth.extra.userId;

  server.registerTool(
    "list_debts",
    {
      description:
        "List the user's debts (owed to the user, owed by the user, settled) and settlement requests. Each list is capped at 100 rows; `totals` gives the full counts. `outstandingAmountInPreferredCurrency` is null when there is no rate, and person balances then say `partial` with the `excluded` currencies.",
      annotations: READ_ONLY
    },
    () => runRead(async () => capDebtLists(await listDebts(userId)))
  );

  server.registerTool(
    "get_report",
    {
      description:
        "Run a report: `summary` (income/expense/balance), `by_category` (per-category breakdown), `monthly_cashflow`, `category_records` (the records behind the net expense of `categoryId`, omitted for Uncategorized: expenses, refunds, others' and your accepted shares, whose signed subtotals add up to the total; `limit` rows per line, default 20), `account_balance` (how the balance of `accountId` is reached: opening balance, money in and out, transfers, settlements and, for investment and crypto accounts, cash plus each holding; `limit` rows per line), `recurring_expenses` (estimate of expenses that look monthly, from the last 12 months; only `currency` and `timeZone` apply; items with `inEstimate: false` have no rate) or `asset_allocation` (current investment and crypto value per asset kind, their cash under fiat; only `currency` applies; `negativeCash` names accounts whose negative cash is left out; `excluded` names what a partial total leaves out, `stale` names outdated prices and `oldestPriceAt` dates the oldest price used). Optional date range, group/category and currency filters. When `partial` is true, amounts in the `excluded` currencies (no rate) are not in the totals; `disclosures` `stale_prices` means a total uses an outdated price. A YYYY-MM-DD date is a whole local day in `timeZone` (default: the profile time zone, else UTC); a datetime dateTo is exclusive. `timeZone` also sets the local month used by monthly_cashflow.",
      inputSchema: getReportToolSchema.shape,
      annotations: READ_ONLY
    },
    (args) =>
      runRead(async () => {
        const { type, accountId, ...filters } = args;
        if (type === "account_balance") {
          if (!accountId) throw badRequest("accountId is required");
          return { ...(await getAccountBreakdown(userId, accountId, filters.limit)) };
        }
        if (type === "summary") return { ...(await getSummaryReport(userId, filters)) };
        if (type === "category_records") return { ...(await getCategoryRecords(userId, filters)) };
        if (type === "by_category") return { ...(await getByCategoryReport(userId, filters)) };
        if (type === "recurring_expenses") return { ...(await getRecurringExpensesReport(userId, filters)) };
        if (type === "asset_allocation") return { ...(await getAssetAllocationReport(userId, filters)) };
        const cashflow = await getMonthlyCashflowReport(userId, filters);
        return cashflow.partial && !cashflow.excluded.length
          ? {
              ...cashflow,
              note: "Partial figure: more transactions matched than one report reads, so only the oldest are included."
            }
          : { ...cashflow };
      })
  );

  server.registerTool(
    "list_budgets",
    {
      description:
        "List the user's monthly category budgets with this month's spent, remaining and percent. `spent` equals the category report's net expense for the month. Amounts are decimal strings. `partial` means an amount had no exchange rate and is missing from the figure, and `note` says so (it also says when an outdated price was used); `spent` is `null`, with `remaining` and `percent`, when nothing could be converted (unknown, not zero); `disclosures` has `deleted_account_currency_unknown` when a figure converted a record of an account deleted before its currency was kept; `total` is null when budgets use different currencies. With `groupId` (members only) it returns that group's shared budgets: every member's spending filed in the group, once in full, minus expense offsets and without settlement transactions, in the group currency; `unbudgeted` is the spending outside counted limits, `spending` all of it and `pending` lists limits in another currency, which are not counted until set again. The month follows one time zone for the whole group (`timeZone` in the result: its earliest admin's profile zone, else UTC), and the `timeZone` argument is ignored. No transaction details are returned. " + GROUP_TOTALS_NOTICE,
      inputSchema: categoryBudgetsQuerySchema.shape,
      annotations: READ_ONLY
    },
    ({ timeZone, groupId }) => runRead(async () => serialize(await listCategoryBudgets(userId, timeZone, groupId)))
  );

  server.registerTool(
    "get_exchange_rate",
    {
      description: "Get the current exchange rate between two currency codes (for example USD to MXN). Fails while a crypto price is outdated or not published. A suggestion only: cross-currency transactions must state their own applied amounts.",
      inputSchema: exchangeRateToolSchema.shape,
      annotations: READ_ONLY
    },
    ({ from, to }) => runRead(async () => ({ from, to, rate: await getExchangeRate(from, to) }))
  );

  server.registerTool(
    "list_notifications",
    {
      description:
        "List the user's 50 most recent notifications, newest first, plus `unreadCount` (all unread, not only these 50).",
      annotations: READ_ONLY
    },
    () =>
      runRead(async () => {
        const [notifications, unreadCount] = await Promise.all([
          listNotifications(userId),
          countUnreadNotifications(userId)
        ]);
        return { notifications, unreadCount };
      })
  );

  server.registerTool(
    "get_transaction",
    {
      description: "Get one of the user's transactions by id, with its account, category, group, relations and shared expense.",
      inputSchema: transactionIdToolSchema.shape,
      annotations: READ_ONLY
    },
    (args) =>
      runRead(async () => {
        const { id } = transactionIdToolSchema.parse(args);
        return { transaction: await getTransactionById(userId, id) };
      })
  );

  server.registerTool(
    "list_currencies",
    {
      description: "List the supported currency codes (fiat and crypto) usable for accounts, transactions and preferences.",
      annotations: READ_ONLY
    },
    () => runRead(async () => ({ ...(await listCurrencies()) }))
  );

  server.registerTool(
    "get_profile",
    {
      description: "Get the user's own profile: name, email, preferred currency and plan. Never includes credentials.",
      annotations: READ_ONLY
    },
    () => runRead(async () => ({ user: publicUser(await getCurrentUser(userId)) }))
  );

  server.registerTool(
    "list_imported_transactions",
    {
      description:
        "List provider-imported transactions awaiting or past review (read only; importing is done by the user in the app). Capped at 100 rows; `total` is the full match count. Optional `status` filter.",
      inputSchema: listImportedToolSchema.shape,
      annotations: READ_ONLY
    },
    ({ status }) =>
      runRead(async () => {
        const query = status ? JSON.stringify({ where: { field: "status", op: "=", value: status } }) : undefined;
        const result = await listImportedTransactions(userId, query);
        return {
          importedTransactions: capList(result.importedTransactions, IMPORTED_LIST_CAP).data,
          total: result.total,
          pendingCount: result.pendingCount
        };
      })
  );

  server.registerTool(
    "get_credit_card",
    {
      description:
        "Get the billing data of one of the user's credit cards by account id: debt, available credit, utilization, the current amount to avoid interest with its status, the interest estimate, and one page (12, newest first) of billing periods. Same data as GET /accounts/:id/credit-card. Not-found for a non-card or foreign account.",
      inputSchema: getCreditCardToolSchema.shape,
      annotations: READ_ONLY
    },
    ({ id, page }) => runRead(async () => ({ ...(await getCreditCardBilling(userId, id, page)) }))
  );

  server.registerTool(
    "list_holdings",
    {
      description:
        "List the holdings of one of the user's investment or crypto accounts by account id, with each holding's exact quantity, unit price in its original currency, source (cash, manual or market), last-updated time, value in the account currency (null when missing, with a reason) and the account aggregate (`value`, `status` complete, partial or empty, `holdingCount`, `missingCount`, and `outdatedAsOf`: the oldest time of an outdated quote or rate behind `value`, null when current). Kinds are crypto, fiat (cash in another currency than the account), stock, etf and other. The aggregate `cash` is the account balance and `value` is cash plus holdings. Crypto accounts accept crypto and cash; investment accounts accept crypto only when `acceptsCrypto` is true. Cash is at par, crypto uses Binance unless manually priced, provider-linked stock/etf (with `exchange`, `quoteCurrency`, and a `marketQuote` of price, quote time, last check and stale flag) use a stored Twelve Data quote unless manually priced (market-priced crypto also carries a `marketQuote`, stale once over two minutes old), and unlinked stock/etf and other require manual prices. Accounts without holdings are worth their cash. Quantities and prices are exact decimal strings. Same data as GET /accounts/:id/holdings.",
      inputSchema: transactionIdToolSchema.shape,
      annotations: READ_ONLY
    },
    ({ id }) => runRead(async () => ({ ...(await getAccountHoldings(userId, id)) }))
  );

  server.registerTool(
    "search_securities",
    {
      description:
        "Search stocks and ETFs by ticker or name (1-20 characters). Returns `{ available, results }`; each result has `symbol`, `name`, `exchange`, `micCode`, `country`, `currency` and `type` (stock or etf). The same ticker can appear on several exchanges, so pick the right listing. To hold it with an automatic price, pass the chosen result's `symbol`, `micCode`, `currency` and `name` to update_holdings as `code`, `exchange`, `quoteCurrency` and `name`. `available: false` means search is not configured or out of credits; then use manual prices. Same data as GET /currencies/securities.",
      inputSchema: securitySearchQuerySchema.shape,
      annotations: READ_ONLY
    },
    ({ q }) => runRead(async () => ({ ...(await searchSecurities(q)) }))
  );
}
