import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { routes } from "../../../constants/routes";
import { useFormDraft } from "../../../hooks/useFormDraft";
import { useIsMounted } from "../../../hooks/useIsMounted";
import { confirmationOf, type Confirmation } from "../../../utils/confirmation";
import type { Account } from "../../../types/accounts.types";
import type { Transaction } from "../../../types/transactions.types";
import type { TransactionDraft } from "../types/transactions.types";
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
  accounts = []
}: {
  initial: TransactionDraft | null;
  original: Transaction | null;
  accounts?: Account[];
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
      const saved = await saveTransactionDraft({ draft: values, changedKeys, original, confirm }).catch((error: unknown) => {
        setConfirmation(confirmationOf(error));
        throw error;
      });
      await Promise.all(
        INVALIDATED_ON_SAVE.map((key) => queryClient.invalidateQueries({ queryKey: [key] }))
      );
      if (!original && isMounted()) navigate(routes.transaction(saved.id), { replace: true, state: location.state });
    }
  });

  return {
    ...form,
    confirmation,
    dismissConfirmation: () => setConfirmation(null),
    confirmChanges: () => {
      approved.current = confirmation?.confirm;
      setConfirmation(null);
      return form.save();
    }
  };
}
