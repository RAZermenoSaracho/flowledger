import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FormEvent, useCallback, useState } from "react";
import { useListSelection } from "../../../hooks/useListSelection";
import * as debtsClient from "../../../services/debts.client";
import type { Account } from "../../../types/accounts.types";
import type { Category } from "../../../types/categories.types";
import type { Debt, SettlementRequest } from "../../../types/debts.types";
import type { Group } from "../../../types/groups.types";
import type {
  BulkSettleResult,
  SettlementApprovalDraft,
  SettlementDraft
} from "../types/debts.types";
import { amountPrecisionError } from "../../../utils/currency";
import { compare, isPositive } from "../../../utils/money";
import { sharedExpenseOrigin } from "../../../utils/sharedExpenseOrigin";
import { availableSettlementAmount, debtTitle } from "../utils/debtDisplay";

/**
 * State and handlers for creating settlement requests, settling debts directly as their creditor (sequentially, reporting partial failures in `bulkSettleResult`), and approving/rejecting incoming ones.
 * `debtSelection` (person detail debts) and `approvalSelection` (pending approvals) are `useListSelection`
 * instances; successful batch mutations drop the settled ids from them.
 */
export function useDebtSettlementWorkflow({
  groupById,
  privateExpenseCategories,
  privateIncomeCategories,
  accounts
}: {
  groupById: Map<string, Group>;
  privateExpenseCategories: Category[];
  privateIncomeCategories: Category[];
  accounts: Account[];
}) {
  const queryClient = useQueryClient();
  const [drafts, setDrafts] = useState<Record<string, SettlementDraft>>({});
  const [approvalDrafts, setApprovalDrafts] = useState<
    Record<string, SettlementApprovalDraft>
  >({});
  const [requestMessage, setRequestMessage] = useState<string | null>(null);
  const [bulkRun, setBulkRun] = useState<{
    result: BulkSettleResult;
    remainingIds: string[];
  } | null>(null);
  const debtSelection = useListSelection({ resetKey: "debts" });
  const approvalSelection = useListSelection({ resetKey: "approvals" });

  /** Refetches debts after a failed request so stale state (for example an existing pending request behind a 409) is replaced. */
  function refreshDebts() {
    return queryClient.invalidateQueries({ queryKey: ["debts"] });
  }

  function settlementRequestBody(draft: SettlementDraft) {
    return {
      amount: draft.amount.trim(),
      ...(draft.accountAmount.trim()
        ? { accountAmount: draft.accountAmount.trim() }
        : {}),
      accountId: draft.accountId,
      categoryId: draft.categoryId,
      note: draft.note.trim() || null,
      paymentInfo: draft.paymentInfo.trim() || null
    };
  }

  function approvalBody(draft: SettlementApprovalDraft) {
    return {
      ...(draft.accountAmount.trim()
        ? { accountAmount: draft.accountAmount.trim() }
        : {}),
      accountId: draft.accountId,
      categoryId: draft.categoryId,
      expenseOffsetCategoryId: draft.expenseOffsetCategoryId || null
    };
  }

  function createSettlementRequest(debtId: string, draft: SettlementDraft) {
    return debtsClient.createSettlementRequest(
      debtId,
      settlementRequestBody(draft)
    );
  }

  const requestSettlement = useMutation({
    mutationFn: ({
      debtId,
      draft
    }: {
      debtId: string;
      draft: SettlementDraft;
    }) => createSettlementRequest(debtId, draft),
    onSuccess: async (_data, variables) => {
      setDrafts((current) => {
        const next = { ...current };
        delete next[variables.debtId];
        return next;
      });
      debtSelection.setWindow([variables.debtId], false);
      setRequestMessage(
        "Settlement request sent. It is awaiting approval from the other person."
      );
      await queryClient.invalidateQueries({ queryKey: ["debts"] });
    },
    onError: refreshDebts
  });
  const requestBatchSettlement = useMutation({
    mutationFn: async ({ selectedDebts }: { selectedDebts: Debt[] }) => {
      await debtsClient.createBatchSettlementRequests(
        selectedDebts.map((debt) => ({
          debtId: debt.id,
          ...settlementRequestBody(draftFor(debt))
        }))
      );
    },
    onSuccess: async (_data, variables) => {
      debtSelection.setWindow(
        variables.selectedDebts.map((debt) => debt.id),
        false
      );
      setRequestMessage(
        `${variables.selectedDebts.length} settlement request${variables.selectedDebts.length === 1 ? "" : "s"} sent. Awaiting approval from the other person.`
      );
      await queryClient.invalidateQueries({ queryKey: ["debts"] });
    },
    onError: refreshDebts
  });
  const settleDirectlyBatch = useMutation({
    mutationFn: async (debts: Debt[]): Promise<BulkSettleResult> => {
      const settledIds: string[] = [];
      const failures: BulkSettleResult["failures"] = [];
      for (const debt of debts) {
        try {
          await debtsClient.settleDebtDirectly(debt.id);
          settledIds.push(debt.id);
        } catch (error) {
          failures.push({
            debtId: debt.id,
            title: debtTitle(debt),
            message:
              error instanceof Error
                ? error.message
                : "Could not settle this debt"
          });
        }
      }
      return { settledIds, failures };
    },
    onSuccess: async (result) => {
      debtSelection.setWindow(result.settledIds, false);
      setBulkRun({
        result,
        remainingIds: [...debtSelection.selectedIds].filter(
          (id) => !result.settledIds.includes(id)
        )
      });
      await refreshDebts();
    }
  });
  const approveSettlement = useMutation({
    mutationFn: ({
      settlementId,
      draft
    }: {
      settlementId: string;
      draft: SettlementApprovalDraft;
    }) => debtsClient.approveSettlement(settlementId, approvalBody(draft)),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["debts"] });
      await queryClient.invalidateQueries({ queryKey: ["transactions"] });
    }
  });
  const approveBatchSettlements = useMutation({
    mutationFn: async (
      approvals: { settlementId: string; draft: SettlementApprovalDraft }[]
    ) => {
      return (
        await debtsClient.approveBatchSettlements(
          approvals.map(({ settlementId, draft }) => ({
            settlementRequestId: settlementId,
            ...approvalBody(draft)
          }))
        )
      ).results;
    },
    onSuccess: async (_data, variables) => {
      approvalSelection.setWindow(
        variables.map((approval) => approval.settlementId),
        false
      );
      await queryClient.invalidateQueries({ queryKey: ["debts"] });
      await queryClient.invalidateQueries({ queryKey: ["transactions"] });
    }
  });
  const rejectSettlement = useMutation({
    mutationFn: (settlementId: string) =>
      debtsClient.rejectSettlement(settlementId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["debts"] });
    }
  });

  function originGroupIdOf(request: SettlementRequest) {
    return request.sharedExpenseParticipant
      ? (sharedExpenseOrigin(request.sharedExpenseParticipant.sharedExpense)
          .groupId ?? "")
      : "";
  }

  function categoryOptionsFor(debt: Debt) {
    const originalGroupId =
      sharedExpenseOrigin(debt.sharedExpense).groupId ?? "";
    const originalGroup = originalGroupId
      ? groupById.get(originalGroupId)
      : undefined;
    return originalGroup
      ? originalGroup.categories.filter(
          (category) => category.type === "expense"
        )
      : privateExpenseCategories;
  }

  function incomeCategoryOptionsFor(request: SettlementRequest) {
    const originalGroupId = originGroupIdOf(request);
    const originalGroup = originalGroupId
      ? groupById.get(originalGroupId)
      : undefined;
    return originalGroup
      ? originalGroup.categories.filter(
          (category) => category.type === "income"
        )
      : privateIncomeCategories;
  }

  function expenseOffsetCategoryOptionsFor(request: SettlementRequest) {
    const originalGroupId = originGroupIdOf(request);
    const originalGroup = originalGroupId
      ? groupById.get(originalGroupId)
      : undefined;
    return originalGroup
      ? originalGroup.categories.filter(
          (category) => category.type === "expense"
        )
      : privateExpenseCategories;
  }

  function defaultApprovalDraftFor(
    request?: SettlementRequest
  ): SettlementApprovalDraft {
    const incomeCategories = request
      ? incomeCategoryOptionsFor(request)
      : privateIncomeCategories;
    const expenseOffsetCategories = request
      ? expenseOffsetCategoryOptionsFor(request)
      : privateExpenseCategories;
    const originalCategoryId = request?.sharedExpenseParticipant
      ? (sharedExpenseOrigin(request.sharedExpenseParticipant.sharedExpense)
          .categoryId ?? "")
      : "";

    return {
      accountAmount: "",
      accountId: accounts[0]?.id ?? "",
      categoryId: incomeCategories[0]?.id ?? "",
      expenseOffsetCategoryId: expenseOffsetCategories.some(
        (category) => category.id === originalCategoryId
      )
        ? originalCategoryId
        : ""
    };
  }

  function approvalDraftFor(request: SettlementRequest) {
    return approvalDrafts[request.id] ?? defaultApprovalDraftFor(request);
  }

  function updateApprovalDraft(
    request: SettlementRequest,
    field: keyof SettlementApprovalDraft,
    value: string
  ) {
    setApprovalDrafts((current) => ({
      ...current,
      [request.id]: {
        ...(current[request.id] ?? defaultApprovalDraftFor(request)),
        ...(field === "accountId" ? { accountAmount: "" } : {}),
        [field]: value
      }
    }));
  }

  function defaultDraftFor(debt: Debt): SettlementDraft {
    const origin = sharedExpenseOrigin(debt.sharedExpense);
    const originalCategoryId =
      origin.groupId && origin.categoryId ? origin.categoryId : "";
    return {
      amount: availableSettlementAmount(debt),
      accountAmount: "",
      accountId: accounts[0]?.id ?? "",
      categoryId: originalCategoryId || (privateExpenseCategories[0]?.id ?? ""),
      note: "",
      paymentInfo: ""
    };
  }

  function draftFor(debt: Debt) {
    return drafts[debt.id] ?? defaultDraftFor(debt);
  }

  function isSettlementDraftComplete(debt: Debt) {
    const draft = draftFor(debt);
    const accountCurrency = accounts.find(
      (account) => account.id === draft.accountId
    )?.currency;
    const accountAmountOk =
      !accountCurrency ||
      accountCurrency === debt.currency ||
      (isPositive(draft.accountAmount, accountCurrency) &&
        !amountPrecisionError(draft.accountAmount, accountCurrency));
    return (
      accountAmountOk &&
      isPositive(draft.amount, debt.currency) &&
      compare(draft.amount, availableSettlementAmount(debt), debt.currency) <=
        0 &&
      Boolean(draft.accountId) &&
      Boolean(draft.categoryId)
    );
  }

  function updateDraft(
    debt: Debt,
    field: keyof SettlementDraft,
    value: string
  ) {
    setDrafts((current) => ({
      ...current,
      [debt.id]: {
        ...(current[debt.id] ?? defaultDraftFor(debt)),
        ...(field === "accountId" ? { accountAmount: "" } : {}),
        [field]: value
      }
    }));
  }

  async function submitSettlement(event: FormEvent, debt: Debt) {
    event.preventDefault();
    setRequestMessage(null);
    setBulkRun(null);
    requestBatchSettlement.reset();
    await requestSettlement
      .mutateAsync({ debtId: debt.id, draft: draftFor(debt) })
      .catch(() => undefined);
  }

  async function submitBatchSettlement(
    event: FormEvent,
    selectedIOweThem: Debt[]
  ) {
    event.preventDefault();
    if (
      selectedIOweThem.length === 0 ||
      !selectedIOweThem.every(isSettlementDraftComplete)
    ) {
      return;
    }
    setRequestMessage(null);
    setBulkRun(null);
    requestSettlement.reset();
    await requestBatchSettlement
      .mutateAsync({ selectedDebts: selectedIOweThem })
      .catch(() => undefined);
  }

  /** Settles each debt in order, one atomic server call at a time; a failure never stops the rest and failed debts stay selected. */
  async function submitSettleDirectlyBatch(debts: Debt[]) {
    setRequestMessage(null);
    setBulkRun(null);
    requestSettlement.reset();
    requestBatchSettlement.reset();
    await settleDirectlyBatch.mutateAsync(debts);
  }

  async function submitBatchApproval(requests: SettlementRequest[]) {
    await approveBatchSettlements.mutateAsync(
      requests.map((request) => ({
        settlementId: request.id,
        draft: approvalDraftFor(request)
      }))
    );
  }

  /** The last run's result, hidden as soon as the selection no longer equals what the run left selected. */
  const bulkSettleResult =
    bulkRun &&
    debtSelection.selectedIds.size === bulkRun.remainingIds.length &&
    bulkRun.remainingIds.every((id) => debtSelection.selectedIds.has(id))
      ? bulkRun.result
      : null;

  /** Clears the debt selection and the last direct-settlement result (tab or person change). */
  const clearDebtSelection = debtSelection.clear;
  const resetDebtFeedback = useCallback(() => {
    clearDebtSelection();
    setBulkRun(null);
  }, [clearDebtSelection]);

  const isActing =
    requestSettlement.isPending ||
    requestBatchSettlement.isPending ||
    settleDirectlyBatch.isPending ||
    approveSettlement.isPending ||
    approveBatchSettlements.isPending ||
    rejectSettlement.isPending;

  const requestError =
    (requestSettlement.error ?? requestBatchSettlement.error)?.message ?? null;

  return {
    requestMessage,
    requestError,
    bulkSettleResult,
    resetDebtFeedback,
    debtSelection,
    approvalSelection,
    isActing,
    draftFor,
    isSettlementDraftComplete,
    updateDraft,
    categoryOptionsFor,
    incomeCategoryOptionsFor,
    expenseOffsetCategoryOptionsFor,
    approvalDraftFor,
    updateApprovalDraft,
    submitSettlement,
    submitBatchSettlement,
    submitSettleDirectlyBatch,
    submitBatchApproval,
    approveSettlement,
    approveBatchSettlements,
    rejectSettlement
  };
}
