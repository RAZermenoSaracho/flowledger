import { ApiError, apiRequest } from "./api.client";
import type { ProjectedReversal, ReversalConsent, ApprovalPreview, BatchApprovalResult, Debt, DebtsResponse, SettlementRequest } from "../types/debts.types";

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

/** Settles a debt as its creditor without creating transactions; `keep` records money owed back as kept instead of returned. */
export function settleDebtDirectly(debtId: string, keep?: boolean) {
  return apiRequest<{ debt: Debt }>(`/debts/${debtId}/settle`, {
    method: "POST",
    body: keep ? { keep } : {}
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

/** Withdraws the caller's own pending settlement request. */
export function withdrawSettlement(settlementId: string) {
  return apiRequest<{ settlementRequest: SettlementRequest }>(`/settlements/${encodeURIComponent(settlementId)}/withdraw`, { method: "POST" });
}

/** Hides a resolved settlement from the caller's history without changing the debt or transactions. */
export function hideSettlement(settlementId: string) {
  return apiRequest<{ debt: Debt }>(`/settlements/${encodeURIComponent(settlementId)}`, { method: "DELETE" });
}

/** Requests a reversal with explicit consent for removing the caller's own transaction. */
export function requestSettlementReversal(
  id: string,
  body: { removeMyTransaction: boolean }
) {
  return apiRequest<{ reversal: ProjectedReversal }>(
    `/settlements/${encodeURIComponent(id)}/reversal`,
    { method: "POST", body }
  );
}

/** Thrown by the reversal decision calls when the attempt was already resolved (HTTP 409), so callers can refresh instead of showing a raw server message. */
export class ReversalAlreadyProcessedError extends Error {
  constructor() {
    super("This request was already processed — the list has been refreshed.");
  }
}

/** Runs a reversal decision call, converting an HTTP 409 into {@link ReversalAlreadyProcessedError}. */
async function decideReversal<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) throw new ReversalAlreadyProcessedError();
    throw error;
  }
}

/** Approves a reversal, returning the caller's transaction outcome in plain language. */
export function approveSettlementReversal(id: string, body: ReversalConsent) {
  return decideReversal(() =>
    apiRequest<{
      reversal: ProjectedReversal;
      message: string;
      debt: Debt;
    }>(`/settlement-reversals/${encodeURIComponent(id)}/approve`, {
      method: "POST",
      body
    })
  );
}

/** Rejects an incoming reversal without changing the settlement. */
export function rejectSettlementReversal(id: string) {
  return decideReversal(() =>
    apiRequest<{ reversal: ProjectedReversal }>(
      `/settlement-reversals/${encodeURIComponent(id)}/reject`,
      { method: "POST" }
    )
  );
}

/** Cancels the caller's open reversal request. */
export function cancelSettlementReversal(id: string) {
  return decideReversal(() =>
    apiRequest<{ reversal: ProjectedReversal }>(
      `/settlement-reversals/${encodeURIComponent(id)}/cancel`,
      { method: "POST" }
    )
  );
}

/** Lists the caller's reversal history, including attempts for deleted expenses. */
export function listSettlementReversals(
  params: { status?: ProjectedReversal["status"]; page?: number } = {}
) {
  return apiRequest<{
    reversals: ProjectedReversal[];
    total: number;
    page: number;
    pageSize: number;
  }>("/settlement-reversals", {
    query: {
      status: params.status,
      page: params.page === undefined ? undefined : String(params.page)
    }
  });
}
