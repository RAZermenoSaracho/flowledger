import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { routes } from "../../../constants/routes";
import { useFormDraft } from "../../../hooks/useFormDraft";
import { discardState } from "../../../utils/discardState";
import { useIsMounted } from "../../../hooks/useIsMounted";
import { confirmationOf, type Confirmation } from "../../../utils/confirmation";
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
 * A save that affects others is refused until `confirmChanges` resends it; `confirmation` lists what to show first.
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

  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const approved = useRef<string | undefined>(undefined);

  const form = useFormDraft<TransactionDraft>({
    initial,
    validate: (values) => validateTransactionDraft(values, accounts, original?.amountInPreferredCurrency),
    save: async (values, changedKeys) => {
      const confirm = approved.current;
      approved.current = undefined;
      const saved = await saveTransactionDraft({ draft: values, changedKeys, original, confirm, preferredCurrency }).catch((error: unknown) => {
        setConfirmation(confirmationOf(error));
        throw error;
      });
      await Promise.all(
        INVALIDATED_ON_SAVE.map((key) => queryClient.invalidateQueries({ queryKey: [key] }))
      );
      if (!original && isMounted()) navigate(routes.transaction(saved.id), { replace: true, state: discardState(location.pathname, location.state) });
    }
  });

  // The server refuses a new currency once anything was paid or requested, so the shares are left alone and it says so.
  // Cancelled shares stay in their currency, so what was paid on them locks nothing.
  const live = (original?.sharedExpense?.participants ?? []).filter((participant) => isNonZero(participant.shareAmount));
  const locked =
    live.some((participant) => isNonZero(participant.paidAmount)) ||
    Boolean(
      original?.relatedSettlements?.some(
        (settlement) =>
          ["pending", "approved", "reversed"].includes(settlement.status) &&
          live.some((participant) => participant.id === settlement.participantId)
      )
    );
  const update = (fn: (draft: TransactionDraft) => TransactionDraft) =>
    form.update((current) => (locked ? fn(current) : resetSharesOnCurrencyChange(current, fn(current), initial)));
  const refused = locked && form.values.isShared && form.values.executionCurrency !== initial?.executionCurrency;

  return {
    ...form,
    confirmation,
    dismissConfirmation: () => setConfirmation(null),
    confirmChanges: () => {
      approved.current = confirmation?.confirm;
      setConfirmation(null);
      return form.save();
    },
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
