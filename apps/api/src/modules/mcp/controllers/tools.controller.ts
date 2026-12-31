import {
  GROUP_TOTALS_NOTICE,
  baseTransactionSchema,
  transactionIdempotencyKeySchema,
  transactionSchema,
  transactionSearchFilterSchema,
  transactionSummaryFilterSchema,
  updateTransactionSchema,
  updateTransactionToolSchema
} from "@flowledger/shared";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { listAccounts } from "../../accounts/services/read.service.js";
import { listCategories } from "../../categories/services/read.service.js";
import { createTransaction } from "../../transactions/services/create.service.js";
import {
  getTransactionsSummary,
  listTransactions
} from "../../transactions/services/read.service.js";
import { updateTransaction } from "../../transactions/services/update.service.js";
import type { McpAuth } from "../types/mcp.types.js";
import { runRead, runWrite } from "../utils/runTool.js";
import { buildTransactionsQuery } from "../utils/transactionsQuery.js";
import { resolveEffectiveTimeZone } from "../../../utils/effectiveTimeZone.js";
import { registerGroupReadTools, registerGroupWriteTools } from "./tools.groups.controller.js";
import { registerImportedWriteTools } from "./tools.imports.controller.js";
import { registerNotificationModelReadTools, registerNotificationModelWriteTools } from "./tools.notificationModels.controller.js";
import { registerPersonalReadTools } from "./tools.reads.controller.js";
import { registerUserWriteTools } from "./tools.user.controller.js";
import { registerPersonalWriteTools } from "./tools.writes.controller.js";

const READ_ONLY = { readOnlyHint: true } as const;

/**
 * Registers the FlowLedger tools on `server`: the read tools always, and the write tools only when
 * `auth` holds the `write` scope (each write handler re-checks it). The acting user comes solely from `auth`.
 */
export function registerTools(server: McpServer, auth: McpAuth) {
  const userId = auth.extra.userId;

  server.registerTool(
    "list_accounts",
    { description: "List the user's accounts with balances and informational transfer contributions for investment/crypto accounts (null for other types). `initialBalance` and `currentBalance` are decimal strings. `currentBalanceInPreferredCurrency` is null when there is no rate (`rateStatus` `unavailable`); `rateStatus` `outdated` marks an old price. `initialBalance` is the opening balance. `openingBalance` (null for a manual account never changed) has each recorded change with before and after, `balanceAsOf` (when we fetched the bank balance; transactions dated before it are already included) and `historyMayBeCountedTwice` (a link has no such time). Includes archived accounts (check `archivedAt`) and `transactionCount` (transactions referencing the account as either transfer leg); with `holdingsValuation.holdingCount` it is what `delete_account` needs `confirm: true` for. Prefer `set_account_archived` over deleting. `goal` is savings-goal progress (null without one or when archived): `partial` means holdings are unvalued. For investment and crypto accounts `holdingsValuation.cash` is the account balance and `value` is cash plus holdings. `holdingsValuation.outdatedAsOf` is the oldest time of an outdated quote or rate behind the total (and so behind the goal), null when current.", annotations: READ_ONLY },
    () => runRead(async () => ({ accounts: await listAccounts(userId, undefined) }))
  );

  server.registerTool(
    "list_categories",
    { description: "List the user's transaction categories.", annotations: READ_ONLY },
    () => runRead(async () => ({ categories: await listCategories(userId, {}, undefined) }))
  );

  server.registerTool(
    "search_transactions",
    {
      description:
        "Search the user's transactions, newest first. A YYYY-MM-DD date means that whole local day in `timeZone` (default: the profile time zone, else UTC); dateFrom is inclusive and a datetime dateTo is exclusive. pageSize max 100.",
      inputSchema: transactionSearchFilterSchema.shape,
      annotations: READ_ONLY
    },
    (args) =>
      runRead(async () => {
        const timeZone = await resolveEffectiveTimeZone(userId, args.timeZone);
        const { data, meta } = await listTransactions(userId, buildTransactionsQuery({ ...args, timeZone }));
        return { data, meta };
      })
  );

  server.registerTool(
    "get_transaction_summary",
    {
      description: "Total income, expenses and balance of the user's transactions matching the filter. A YYYY-MM-DD date means that whole local day in `timeZone` (default: the profile time zone, else UTC); dateFrom is inclusive and a datetime dateTo is exclusive. Totals are in `currency` (the preferred one, else USD); `estimated: true` means values held in another or unknown currency were converted at current rates. `partial: true` means records without a value or a rate (`excluded` lists their currencies) are left out of the totals.",
      inputSchema: transactionSummaryFilterSchema.shape,
      annotations: READ_ONLY
    },
    (args) =>
      runRead(async () => {
        const timeZone = await resolveEffectiveTimeZone(userId, args.timeZone);
        return getTransactionsSummary(userId, buildTransactionsQuery({ ...args, timeZone }));
      })
  );

  registerPersonalReadTools(server, auth);
  registerGroupReadTools(server, auth);
  registerNotificationModelReadTools(server, auth);

  if (!auth.scopes.includes("write")) return;

  server.registerTool(
    "create_transaction",
    {
      description: "Create a transaction for the user. Same rules as the FlowLedger web app. `date` is the execution time: a datetime with Z or an offset, or YYYY-MM-DD, stored as 12:00 local on that date in `timeZone` (default: the profile time zone, else UTC); send a datetime when the time matters. Native amounts (`amount`, `accountAmount`, `destinationAmount`, `feeAmount`) are decimal strings such as \"1.234567890123456789\", never numbers, within the currency's minor units (18 decimals for non-ISO currencies). When the amount's currency differs from the account's, `accountAmount` is required; for a transfer to an account in another currency, `destinationAmount` is required. The server never derives them from a rate: use get_exchange_rate for a suggestion. `amountInPreferredCurrency` (the value in the user's preferred currency at save time, named by `valueCurrency`) is filled from the current price and is null when there is none; pass it only to set it by hand (in the preferred currency unless you pass `valueCurrency`). An optional fee needs both `feeAmount` and `feeCurrency` (the amount's or the destination account's currency). Send a unique `idempotencyKey` per intended transaction and reuse it when retrying: a retry with the same arguments returns the original instead of creating another, and the same key with different arguments is an error. " + GROUP_TOTALS_NOTICE,
      inputSchema: { ...baseTransactionSchema.shape, idempotencyKey: transactionIdempotencyKeySchema.optional() }
    },
    async (args) =>
      runWrite(auth, "mcp.create_transaction", null, async () => {
        const body = transactionSchema.parse(args);
        const transaction = await createTransaction(userId, body, undefined, args.idempotencyKey);
        return { data: { transaction }, resourceId: transaction.id, status: 201 };
      })
  );

  server.registerTool(
    "update_transaction",
    {
      description: "Update fields of one of the user's transactions by id. `date` is a datetime with Z or an offset, or YYYY-MM-DD, stored as 12:00 local on that date in `timeZone` (default: the profile time zone, else UTC); omit it to keep the stored time. Amounts are decimal strings; changing the amount, currency, type or an account of a cross-currency transaction requires restating `accountAmount`/`destinationAmount`. `amountInPreferredCurrency` sets the value by hand, in the preferred currency unless you pass `valueCurrency`. A stored value with `valueCurrency` null has an unknown currency: never present it as being in the preferred one. Financial edits are recorded in the correction history.  A change that lowers or removes what others owe fails with `confirmation_required`: show the listed consequences to the user and resend with `confirm` only after they approve." + GROUP_TOTALS_NOTICE,
      inputSchema: updateTransactionToolSchema.shape,
      annotations: { idempotentHint: true }
    },
    async (args) =>
      runWrite(auth, "mcp.update_transaction", args.id, async () => {
        const { id, ...rest } = args;
        const transaction = await updateTransaction(userId, id, updateTransactionSchema.parse(rest));
        return { data: { transaction }, resourceId: id, status: 200 };
      })
  );

  registerPersonalWriteTools(server, auth);
  registerImportedWriteTools(server, auth);
  registerUserWriteTools(server, auth);
  registerGroupWriteTools(server, auth);
  registerNotificationModelWriteTools(server, auth);
}
