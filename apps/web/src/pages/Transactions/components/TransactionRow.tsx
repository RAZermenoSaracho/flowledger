import { isTradeType } from "@flowledger/shared";
import {
  RecordCard,
  type RecordCardAction
} from "../../../components/RecordCard";
import { routes } from "../../../constants/routes";
import { formatMoney } from "../../../utils/currency";
import { formatEnumLabel } from "../../../utils/enumLabels";
import { formatTransactionDate, formatTransactionTimeZone } from "../../../utils/dateTime";
import { parseTransactionAmount } from "../utils/transactions";
import type { Transaction } from "../../../types/transactions.types";

function needsClassification(transaction: Transaction) {
  // A trade takes no category.
  if (isTradeType(transaction.type)) return !transaction.accountId;

  if (transaction.type === "transfer") {
    return !transaction.accountId || !transaction.transferToAccountId;
  }

  return !transaction.accountId || !transaction.categoryId;
}

function transactionAccountLabel(transaction: Transaction) {
  if (transaction.type === "transfer") {
    return `${transaction.account?.name ?? "No from account"} -> ${
      transaction.transferToAccount?.name ?? "No to account"
    }`;
  }

  return transaction.account?.name ?? "No account";
}

/** One transaction row for the Transactions `ListView`: classification highlight, amount colour and a delete actions menu. The whole card opens the transaction. */
export function TransactionRow({
  transaction,
  linkState,
  isDeleting,
  onDelete
}: {
  transaction: Transaction;
  /** Router state for the record pager of the originating list. */
  linkState?: unknown;
  isDeleting: boolean;
  onDelete: (transaction: Transaction) => void;
}) {
  const isPendingClassification = needsClassification(transaction);
  const isTrade = isTradeType(transaction.type);
  const actions: RecordCardAction[] = [
    {
      key: "delete",
      label: "Delete",
      variant: "danger",
      disabled: isDeleting,
      onClick: () => onDelete(transaction)
    }
  ];
  return (
    <RecordCard
      highlightClassName={
        isPendingClassification
          ? "border-amber-300 bg-amber-50 dark:border-amber-700 dark:bg-amber-950/30"
          : undefined
      }
      to={routes.transaction(transaction.id)}
      linkState={linkState}
      title={
        <span className="font-semibold text-pine dark:text-emerald-300">
          {transaction.name}
        </span>
      }
      subtitle={
        <p className="text-sm text-slate-500 dark:text-slate-400">
          {formatTransactionDate(transaction)}{" "}
          <span className="text-xs text-slate-400 dark:text-slate-500">
            {formatTransactionTimeZone(transaction.date)}
          </span>{" "}
          ·{" "}
          {transaction.type === "transfer" || isTrade
            ? formatEnumLabel(transaction.type)
            : (transaction.category?.name ?? "Uncategorized")}{" "}
          · {transactionAccountLabel(transaction)}
          {transaction.group
            ? ` · ${transaction.group.name}${
                transaction.category ? ` / ${transaction.category.name}` : ""
              }`
            : ""}
          {transaction.isSettlement ? <strong className="font-semibold"> · Settlement, not counted</strong> : null}
        </p>
      }
      trailing={
        <span
          className={
            transaction.type === "income"
              ? "font-semibold text-pine dark:text-emerald-300"
              : transaction.type === "transfer" || isTrade
                ? "font-semibold text-slate-700 dark:text-slate-200"
                : "font-semibold text-coral dark:text-orange-300"
          }
        >
          {formatMoney(
            parseTransactionAmount(transaction.amount),
            transaction.executionCurrency
          )}
        </span>
      }
      actions={isTrade ? undefined : actions}
      actionsDisplay="menu"
      actionsLabel={`Actions for ${transaction.name}`}
    >
      {isPendingClassification ? (
        <p className="mt-1 text-sm font-semibold text-amber-800 dark:text-amber-200">
          {transaction.type === "transfer"
            ? "Pending classification: add from and to accounts."
            : isTrade
              ? "Pending classification: its account was deleted."
              : "Pending classification: add a category and account."}
        </p>
      ) : null}
    </RecordCard>
  );
}
