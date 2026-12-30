import { useQueryClient } from "@tanstack/react-query";
import { useLocation, useNavigate } from "react-router-dom";
import { routes } from "../../../constants/routes";
import { useFormDraft } from "../../../hooks/useFormDraft";
import { discardState } from "../../../utils/discardState";
import { useIsMounted } from "../../../hooks/useIsMounted";
import type { Account } from "../../../types/accounts.types";
import type { Transaction } from "../../../types/transactions.types";
import { isNonZero } from "../../../utils/money";
import type { TransactionDraft } from "../types/transactions.types";
import { resetSharesOnCurrencyChange } from "../utils/transactionDraftReducers";
import { saveTransactionDraft } from "../utils/transactionSave";
import { validateTransactionDraft } from "../utils/transactionValidation";

const INVALIDATED_ON_SAVE = [
  "transactions",
  "transaction",
  "accounts",
  "groups",
  "summary",
  "cashflow",
  "shared-expenses",
  "debts",
  "notifications"
];

const CURRENCY_LOCKED =
  "This expense already has payments or settlement requests, so its currency can't be changed. Record a new expense in the right currency.";

/**
 * Transaction adapter over `useFormDraft`. `initial` is the draft to start from (`null` while
 * loading), `original` the stored transaction (or `null` for a new draft) and `accounts` the ones the cross-currency validation reads. Saving sends one
 * request (see `saveTransactionDraft`), invalidates every query a transaction feeds, and, for a
 * new draft, replaces the URL with the created transaction's view while preserving router state.
 */
export function useTransactionForm({
  initial,
  original,
  accounts = [],
  preferredCurrency
}: {
  initial: TransactionDraft | null;
  original: Transaction | null;
  accounts?: Account[];
  /** Names the value field of a transaction that has no stored value currency. */
  preferredCurrency?: string | null;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const isMounted = useIsMounted();

  const form = useFormDraft<TransactionDraft>({
    initial,
    validate: (values) => validateTransactionDraft(values, accounts, original?.amountInPreferredCurrency),
    save: async (values, changedKeys) => {
      const saved = await saveTransactionDraft({ draft: values, changedKeys, original, preferredCurrency });
      await Promise.all(
        INVALIDATED_ON_SAVE.map((key) => queryClient.invalidateQueries({ queryKey: [key] }))
      );
      if (!original && isMounted()) navigate(routes.transaction(saved.id), { replace: true, state: discardState(location.pathname, location.state) });
    }
  });

  // The server refuses a new currency once anything was paid or requested, so the shares are left alone and it says so.
  const locked = Boolean(
    original?.sharedExpense?.participants.some((participant) => isNonZero(participant.paidAmount)) ||
      original?.relatedSettlements?.some((settlement) => ["pending", "approved", "reversed"].includes(settlement.status))
  );
  const update = (fn: (draft: TransactionDraft) => TransactionDraft) =>
    form.update((current) => (locked ? fn(current) : resetSharesOnCurrencyChange(current, fn(current), initial)));
  const refused = locked && form.values.isShared && form.values.executionCurrency !== initial?.executionCurrency;

  return {
    ...form,
    fieldErrors: refused ? { ...form.fieldErrors, executionCurrency: CURRENCY_LOCKED } : form.fieldErrors,
    update,
    revertField: (key: keyof TransactionDraft) => {
      // These two move the shares, so reverting them goes through the same reset as typing.
      if ((key === "executionCurrency" || key === "amount") && initial) {
        update((current) => ({ ...current, [key]: initial[key] }));
      } else {
        form.revertField(key);
      }
    }
  };
}
