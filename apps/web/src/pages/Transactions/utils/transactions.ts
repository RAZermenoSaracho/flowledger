import type { Category } from "../../../types/categories.types";
import type { Transaction } from "../../../types/transactions.types";
import { transactionDateInputValue } from "../../../utils/dateTime";

/** Coerces a transaction amount value (number or numeric string) into a safe finite number, defaulting to 0. */
export function parseTransactionAmount(amount: unknown) {
  if (typeof amount === "number") {
    return Number.isFinite(amount) ? amount : 0;
  }

  if (typeof amount === "string") {
    const parsedAmount = Number(amount.trim());
    return Number.isFinite(parsedAmount) ? parsedAmount : 0;
  }

  return 0;
}

/** Group-by bucket (key + header label) of a transaction for the `category`, `account` and `month` group-bys. */
export function transactionGroupKey(
  transaction: Transaction,
  groupById: string
) {
  if (groupById === "category") {
    return {
      key: transaction.categoryId ?? "uncategorized",
      label: transaction.category?.name ?? "Uncategorized"
    };
  }
  if (groupById === "account") {
    return {
      key: transaction.accountId ?? "no-account",
      label: transaction.account?.name ?? "No account"
    };
  }
  if (groupById === "month") {
    const month = transactionDateInputValue(transaction).slice(0, 7);
    return { key: month, label: month };
  }
  return { key: "", label: "" };
}

/**
 * Category choices for a transaction's Category field: active categories plus the selected one even when archived.
 * `current` (the transaction's own category) supplies the selected one when `options` omits it, as a group's
 * active-only category list does, so an existing transaction keeps its category but an archived one can't be newly chosen.
 */
export function selectableCategories(options: Category[], selectedId: string, current?: Category | null) {
  const active = options.filter((category) => !category.isArchived || category.id === selectedId);
  return current && current.id === selectedId && !active.some((category) => category.id === selectedId)
    ? [...active, current]
    : active;
}
