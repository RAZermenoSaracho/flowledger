import {
  accountBaseSchema,
  accountSchema,
  categorySchema,
  holdingsChangeSetSchema,
  deleteAccountToolSchema,
  setArchivedToolSchema,
  deleteTransactionToolSchema,
  transactionIdToolSchema,
  updateAccountSchema,
  updateBillingPeriodSchema,
  updateCreditCardPeriodToolSchema,
  updateAccountToolSchema,
  updateCategorySchema,
  updateCategoryToolSchema,
  updateHoldingsToolSchema
} from "@flowledger/shared";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { updateBillingPeriodOverride } from "../../accounts/services/creditCard.update.service.js";
import { createAccount } from "../../accounts/services/create.service.js";
import { deleteAccount } from "../../accounts/services/delete.service.js";
import {
  archiveAccount,
  restoreAccount,
  updateAccount
} from "../../accounts/services/update.service.js";
import { applyHoldingChanges } from "../../accounts/services/holdings.update.service.js";
import { createCategory } from "../../categories/services/create.service.js";
import { deleteCategory } from "../../categories/services/delete.service.js";
import {
  archiveCategory,
  restoreCategory,
  updateCategory
} from "../../categories/services/update.service.js";
import { deleteTransaction } from "../../transactions/services/delete.service.js";
import type { McpAuth } from "../types/mcp.types.js";
import { runWrite } from "../utils/runTool.js";

const RETRY_NOTE = " Not idempotent: retrying a failed or timed-out call may create a duplicate.";

/**
 * Registers the personal-finance write tools (account/category create, update, archive toggle and
 * account/category/transaction delete). Callers register them only for credentials holding `write`; every handler
 * re-checks via `runWrite`. Args are re-parsed with the shared REST schemas so unknown keys never reach a service.
 */
export function registerPersonalWriteTools(server: McpServer, auth: McpAuth) {
  const userId = auth.extra.userId;

  server.registerTool(
    "create_account",
    {
      description: `Create an account for the user.${RETRY_NOTE}`,
      inputSchema: accountBaseSchema.shape
    },
    async (args) =>
      runWrite(auth, "mcp.create_account", null, async () => {
        const account = await createAccount(userId, accountSchema.parse(args));
        return { data: { account }, resourceId: account.id, status: 201 };
      })
  );

  server.registerTool(
    "update_account",
    {
      description: "Update fields of one of the user's accounts by id. `goalAmount`/`goalDate` set a savings goal (not on a credit card); `null` clears it, and changing the currency without a new `goalAmount` removes it.",
      inputSchema: updateAccountToolSchema.shape,
      annotations: { idempotentHint: true }
    },
    async (args) =>
      runWrite(auth, "mcp.update_account", args.id, async () => {
        const { id, ...rest } = args;
        const account = await updateAccount(userId, id, updateAccountSchema.parse(rest));
        return { data: { account }, resourceId: id, status: 200 };
      })
  );

  server.registerTool(
    "set_account_archived",
    {
      description:
        "Archive (`archived: true`) or restore (`archived: false`) one of the user's accounts. Transactions are untouched.",
      inputSchema: setArchivedToolSchema.shape,
      annotations: { idempotentHint: true }
    },
    async (args) =>
      runWrite(auth, "mcp.set_account_archived", args.id, async () => {
        const { id, archived } = setArchivedToolSchema.parse(args);
        const account = await (archived ? archiveAccount : restoreAccount)(userId, id);
        return { data: { account }, resourceId: id, status: 200 };
      })
  );

  server.registerTool(
    "update_holdings",
    {
      description:
        "Change the holdings of one of the user's investment or crypto accounts atomically: cash in the account's own currency is not a holding (it is the account balance and is rejected); `upsert` items without `id` create a holding (needs `kind` crypto, fiat, stock, etf or other and `quantity`; other needs `name` and optional `unit`, all other kinds need `code`; stock and etf may also carry `exchange` (ISO 10383 MIC such as XNGS), `quoteCurrency` and `name` from search_securities, set together at creation and immutable), items with `id` update its quantity or manual price (`manualUnitPrice: null` clears a crypto or provider-linked stock/etf override only); `remove` ids permanently delete holdings. Crypto accounts accept crypto and fiat (cash) only; investment accounts accept fiat, stock, etf and other, plus crypto when the account has `acceptsCrypto` true; incompatible stored holdings can only be removed. Cash is valued at par; crypto uses Binance unless manually priced; a stock or etf with an `exchange` is priced automatically from a stored Twelve Data quote unless a manual unit price is set; stock or etf without an `exchange`, and other, require a manual price and currency. Holdings not mentioned are untouched. Quantities and prices are exact decimal strings, never numbers; fiat quantities are limited to the currency's minor units and crypto to 18 decimals. Returns the same body as list_holdings. Confirm removals with the user.",
      inputSchema: updateHoldingsToolSchema.shape,
      annotations: { destructiveHint: true, idempotentHint: false }
    },
    async (args) =>
      runWrite(auth, "mcp.update_holdings", args.id, async () => {
        const { id, ...rest } = updateHoldingsToolSchema.parse(args);
        const body = await applyHoldingChanges(userId, id, holdingsChangeSetSchema.parse(rest));
        return { data: { ...body }, resourceId: id, status: 200 };
      })
  );

  server.registerTool(
    "update_credit_card_period",
    {
      description:
        "Adjust one billing period (`key` = `YYYY-MM`, from get_credit_card) of the user's credit card. `statementAmount` is the amount the bank statement says must be paid to avoid interest, before later payments; it is not the minimum payment, is a decimal string, applies to closed periods only and `null` resets it to the calculated figure. `closingDate`/`dueDate` (`YYYY-MM-DD`, `null` resets) adjust the period's dates. No transaction is created and no balance changes.",
      inputSchema: updateCreditCardPeriodToolSchema.shape,
      annotations: { idempotentHint: true }
    },
    async (args) =>
      runWrite(auth, "mcp.update_credit_card_period", args.id, async () => {
        const { id, key, ...body } = updateCreditCardPeriodToolSchema.parse(args);
        const period = await updateBillingPeriodOverride(userId, id, key, updateBillingPeriodSchema.parse(body));
        return { data: { period }, resourceId: id, status: 200 };
      })
  );

  server.registerTool(
    "create_category",
    {
      description: `Create a personal category for the user.${RETRY_NOTE}`,
      inputSchema: categorySchema.shape
    },
    async (args) =>
      runWrite(auth, "mcp.create_category", null, async () => {
        const category = await createCategory(userId, categorySchema.parse(args));
        return { data: { category }, resourceId: category.id, status: 201 };
      })
  );

  server.registerTool(
    "update_category",
    {
      description:
        "Update the name, type or color of one of the user's categories by id, or set its monthly budget (`monthlyBudget`, a decimal string; null clears it; active expense categories only). A personal limit is in the preferred currency; a group category limit is shared, in the group currency, set by group admins only, and needs `monthlyBudgetCurrency` (that group currency); a mismatch is refused.",
      inputSchema: updateCategoryToolSchema.shape,
      annotations: { idempotentHint: true }
    },
    async (args) =>
      runWrite(auth, "mcp.update_category", args.id, async () => {
        const { id, ...rest } = args;
        const category = await updateCategory(userId, id, updateCategorySchema.parse(rest));
        return { data: { category }, resourceId: id, status: 200 };
      })
  );

  server.registerTool(
    "set_category_archived",
    {
      description:
        "Archive (`archived: true`) or restore (`archived: false`) one of the user's categories.",
      inputSchema: setArchivedToolSchema.shape,
      annotations: { idempotentHint: true }
    },
    async (args) =>
      runWrite(auth, "mcp.set_category_archived", args.id, async () => {
        const { id, archived } = setArchivedToolSchema.parse(args);
        const category = await (archived ? archiveCategory : restoreCategory)(userId, id);
        return { data: { category }, resourceId: id, status: 200 };
      })
  );

  server.registerTool(
    "delete_account",
    {
      description:
        "Permanently delete one of the user's accounts by id (the same operation as the web app; prefer set_account_archived to hide it). Irreversible: its transactions are kept but lose their account link, and a transfer to or from it loses that leg's account. Imported-transaction and provider-account links are cleared. Its currency is kept as deletedAccountCurrency, so reports keep counting the same amounts. Income on, and transfers into, a deleted credit card are marked fromDeletedCard: they stay card credits and are not counted as income. You MUST obtain explicit user confirmation before calling. An account that has transactions or holdings is NOT deleted unless you pass confirm: true, which permanently detaches its transactions and deletes its holdings; prefer set_account_archived instead.",
      inputSchema: deleteAccountToolSchema.shape,
      annotations: { destructiveHint: true, idempotentHint: false }
    },
    async (args) =>
      runWrite(auth, "mcp.delete_account", args.id, async () => {
        const { id, confirm } = deleteAccountToolSchema.parse(args);
        await deleteAccount(userId, id, confirm === true);
        return { data: { deleted: true, id }, resourceId: id, status: 200 };
      })
  );

  server.registerTool(
    "delete_category",
    {
      description:
        "Permanently delete one of the user's categories by id (the same operation as the web app; prefer set_category_archived to hide it). Irreversible: its transactions are kept but become uncategorized. Group categories require group admin, and a group category used by other members' records cannot be deleted (409): archive it with set_category_archived instead. You MUST obtain explicit user confirmation before calling.",
      inputSchema: transactionIdToolSchema.shape,
      annotations: { destructiveHint: true, idempotentHint: false }
    },
    async (args) =>
      runWrite(auth, "mcp.delete_category", args.id, async () => {
        const { id } = transactionIdToolSchema.parse(args);
        await deleteCategory(userId, id);
        return { data: { deleted: true, id }, resourceId: id, status: 200 };
      })
  );

  server.registerTool(
    "delete_transaction",
    {
      description:
        "Permanently delete one of the user's transactions by id. Irreversible: the record cannot be restored. For a transaction with a shared expense, `shares` chooses `cancel` (default: participants stop owing, and anything they paid is owed back to them) or `keep` (only remove the user's record; what others owe is unchanged). When others are affected the call fails with `confirmation_required`, listing the consequences and a `confirm` hash: show them to the user and resend with `confirm` only after they approve.",
      inputSchema: deleteTransactionToolSchema.shape,
      annotations: { destructiveHint: true, idempotentHint: false }
    },
    async (args) =>
      runWrite(auth, "mcp.delete_transaction", args.id, async () => {
        const { id, ...options } = deleteTransactionToolSchema.parse(args);
        await deleteTransaction(userId, id, options);
        return { data: { deleted: true, id }, resourceId: id, status: 200 };
      })
  );
}
