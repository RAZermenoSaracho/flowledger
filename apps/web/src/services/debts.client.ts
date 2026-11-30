import { apiRequest } from "./api.client";
import type { ApprovalPreview, BatchApprovalResult, Debt, DebtsResponse, SettlementRequest } from "../types/debts.types";

/** Fetches the user's debts, computed balances, and settlement requests. */
export function listDebts() {
  return apiRequest<DebtsResponse>("/debts");
}

/** Creates a settlement request for a single debt. */
export function createSettlementRequest(
  debtId: string,
  body: {
    amount: number | string;
    accountId: string;
    categoryId: string;
    note?: string | null;
    paymentInfo?: string | null;
  }
) {
  return apiRequest<{ settlementRequest: SettlementRequest }>(
    `/debts/${debtId}/settlement-request`,
    { method: "POST", body }
  );
}

/** Creates settlement requests for multiple debts in one call. */
export function createBatchSettlementRequests(
  requests: {
    debtId: string;
    amount: number | string;
    accountId: string;
    categoryId: string;
    note?: string | null;
    paymentInfo?: string | null;
  }[]
) {
  return apiRequest<{ settlementRequests: SettlementRequest[] }>(
    "/debts/settlement-requests/batch",
    { method: "POST", body: { requests } }
  );
}

/** Settles a debt directly, bypassing the settlement-request approval flow. */
export function settleDebtDirectly(debtId: string, note?: string | null) {
  return apiRequest<{ debt: Debt }>(`/debts/${debtId}/settle`, {
    method: "POST",
    body: { note }
  });
}

/** Approves a pending settlement request. */
export function approveSettlement(
  settlementId: string,
  body: {
    accountId: string;
    categoryId: string;
    expenseOffsetCategoryId?: string | null;
  }
) {
  return apiRequest(`/settlements/${settlementId}/approve`, {
    method: "POST",
    body
  });
}

/** Approves multiple pending settlement requests in one call. */
export function approveBatchSettlements(
  approvals: {
    settlementRequestId: string;
    accountId: string;
    categoryId: string;
    expenseOffsetCategoryId?: string | null;
  }[]
) {
  return apiRequest<{ results: BatchApprovalResult[] }>("/settlements/approve/batch", {
    method: "POST",
    body: { approvals }
  });
}

/** Previews the two transactions approving a pending request would create (creditor only; read-only). */
export function getApprovalPreview(
  settlementId: string,
  choices: { accountId?: string; accountAmount?: string; categoryId?: string; expenseOffsetCategoryId?: string }
) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(choices)) if (value) query.set(key, value);
  const suffix = query.size > 0 ? `?${query.toString()}` : "";
  return apiRequest<{ preview: ApprovalPreview }>(`/settlements/${encodeURIComponent(settlementId)}/approval-preview${suffix}`);
}

/** Rejects a pending settlement request. */
export function rejectSettlement(settlementId: string) {
  return apiRequest<{ settlementRequest: SettlementRequest }>(
    `/settlements/${settlementId}/reject`,
    { method: "POST" }
  );
}

/** Deletes an applied settlement (creditor only) and returns the restored debt; the settlement's transactions are never touched. */
export function deleteSettlement(settlementId: string) {
  return apiRequest<{ debt: Debt }>(`/settlements/${encodeURIComponent(settlementId)}`, { method: "DELETE" });
}
