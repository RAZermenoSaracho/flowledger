import { routes } from "../../constants/routes";
import { isCreditCardNotification } from "./notificationLabel";
import type { Notification } from "../../types/notifications.types";

function metadataString(
  metadata: Notification["metadata"],
  key: string
): string | null {
  const value = metadata?.[key];
  return typeof value === "string" && value ? value : null;
}

/** Resolves the in-app route a notification should navigate to when opened, or `null` if it has no actionable target. */
export function notificationTarget(notification: Notification) {
  const metadata = notification.metadata;
  const params = new URLSearchParams();

  if (notification.type === "group_member_added") {
    const groupId = metadataString(metadata, "groupId");
    return groupId
      ? routes.group(encodeURIComponent(groupId))
      : routes.groups;
  }

  if (
    notification.type === "debt_owes_money" ||
    notification.type === "debt_owed_money"
  ) {
    const participantId = metadataString(metadata, "participantId");
    if (participantId) params.set("debtId", participantId);
    params.set(
      "tab",
      notification.type === "debt_owes_money" ? "iOwe" : "owedToMe"
    );
    return `${routes.debts}?${params.toString()}`;
  }

  if (
    notification.type === "settlement_requested" ||
    notification.type === "settlement_approved" ||
    notification.type === "settlement_rejected" ||
    notification.type === "settlement_withdrawn" ||
    notification.type === "settlement_payment_registration_needed"
  ) {
    const settlementRequestId = metadataString(metadata, "settlementRequestId");
    const participantId = metadataString(metadata, "participantId");
    if (participantId) params.set("debtId", participantId);
    if (notification.type === "settlement_requested") {
      if (settlementRequestId) {
        params.set("settlementId", settlementRequestId);
      }
      params.set("tab", "settlementRequests");
      params.set("settlementSub", "forMe");
    }
    return `${routes.debts}?${params.toString()}`;
  }

  if (
    notification.type === "settlement_reversal_requested" ||
    notification.type === "settlement_reversal_approved" ||
    notification.type === "settlement_reversal_rejected" ||
    notification.type === "settlement_reversal_cancelled"
  ) {
    const participantId = metadataString(metadata, "participantId");
    if (participantId) params.set("debtId", participantId);
    if (notification.type === "settlement_reversal_requested") {
      const reversalId = metadataString(metadata, "reversalId");
      if (reversalId) params.set("reversalId", reversalId);
      params.set("tab", "reversalRequests");
      params.set("reversalSub", "forMe");
    }
    return `${routes.debts}?${params.toString()}`;
  }

  if (
    notification.type === "shared_expense_invited" ||
    notification.type === "shared_expense_updated" ||
    notification.type === "shared_expense_rejected"
  ) {
    const sharedExpenseId = metadataString(metadata, "sharedExpenseId");
    // A corrected share is no invitation: its history is on the shared record.
    if (sharedExpenseId && metadata?.corrected === true) return routes.sharedExpense(encodeURIComponent(sharedExpenseId));
    if (
      notification.type === "shared_expense_updated" &&
      !sharedExpenseId &&
      !metadataString(metadata, "participantId")
    ) {
      return routes.debts;
    }
    params.set("tab", "awaiting");
    if (sharedExpenseId) params.set("sharedExpenseId", sharedExpenseId);
    return `${routes.debts}?${params.toString()}`;
  }

  if (notification.type === "shared_expense_accepted") {
    const participantId = metadataString(metadata, "participantId");
    if (participantId) params.set("debtId", participantId);
    return `${routes.debts}?${params.toString()}`;
  }

  if (notification.type === "shared_expense_added") {
    const sharedExpenseId = metadataString(metadata, "sharedExpenseId");
    const participantId = metadataString(metadata, "participantId");
    params.set("tab", "sharedExpenses");
    if (sharedExpenseId) params.set("sharedExpenseId", sharedExpenseId);
    if (participantId) params.set("participantId", participantId);
    return `${routes.debts}?${params.toString()}`;
  }

  if (isCreditCardNotification(notification.type)) {
    const accountId = metadataString(metadata, "accountId");
    return accountId
      ? `${routes.account(encodeURIComponent(accountId))}?tab=credit-card`
      : routes.accounts;
  }

  if (
    notification.type === "notification_run_completed" ||
    notification.type === "notification_run_failed" ||
    notification.type === "notification_run_skipped"
  ) {
    const modelId = metadataString(metadata, "modelId");
    const runId = metadataString(metadata, "runId");
    if (!modelId || !runId) return routes.notificationModels;
    return `${routes.notificationModel(encodeURIComponent(modelId), "logs")}&run=${encodeURIComponent(runId)}`;
  }

  if (notification.type === "provider_transactions_pending") {
    params.set("tab", "imported");
    params.set("status", "pending");
    return `${routes.transactions}?${params.toString()}`;
  }

  const transactionId =
    metadataString(metadata, "transactionId") ||
    metadataString(metadata, "debtorTransactionId");
  if (transactionId) return `${routes.transactions}/${encodeURIComponent(transactionId)}`;

  const groupId = metadataString(metadata, "groupId");
  if (groupId) {
    return routes.group(encodeURIComponent(groupId));
  }

  return null;
}
