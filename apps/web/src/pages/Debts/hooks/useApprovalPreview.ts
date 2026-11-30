import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { getApprovalPreview } from "../../../services/debts.client";
import type { SettlementApprovalDraft } from "../types/debts.types";

/**
 * Loads the creditor's preview of the two transactions approving `settlementId` would create, once an account and a category
 * are chosen. Draft edits are debounced so typing an applied amount does not fire a request per keystroke.
 */
export function useApprovalPreview(settlementId: string, draft: SettlementApprovalDraft) {
  const { accountId, accountAmount, categoryId, expenseOffsetCategoryId } = draft;
  const [debounced, setDebounced] = useState({ accountId, accountAmount, categoryId, expenseOffsetCategoryId });
  useEffect(() => {
    const timer = setTimeout(
      () => setDebounced({ accountId, accountAmount, categoryId, expenseOffsetCategoryId }),
      250
    );
    return () => clearTimeout(timer);
  }, [accountId, accountAmount, categoryId, expenseOffsetCategoryId]);

  return useQuery({
    queryKey: ["approval-preview", settlementId, debounced],
    queryFn: async () =>
      (
        await getApprovalPreview(settlementId, {
          accountId: debounced.accountId,
          accountAmount: debounced.accountAmount.trim(),
          categoryId: debounced.categoryId,
          expenseOffsetCategoryId: debounced.expenseOffsetCategoryId
        })
      ).preview,
    placeholderData: keepPreviousData,
    enabled: Boolean(debounced.accountId && debounced.categoryId),
    staleTime: 0
  });
}
