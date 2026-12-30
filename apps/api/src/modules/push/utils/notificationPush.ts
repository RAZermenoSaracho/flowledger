import type { NotificationType } from "@flowledger/shared";

type Metadata = Record<string, unknown> | null | undefined;

const BODY_LABELS: Record<NotificationType, string> = {
  group_member_added: "You were added to a group",
  shared_expense_added: "A shared expense was added",
  debt_owes_money: "A balance was updated",
  debt_owed_money: "A balance was updated",
  settlement_requested: "A settlement needs your review",
  settlement_approved: "A settlement was approved",
  settlement_rejected: "A settlement was rejected",
  settlement_withdrawn: "A settlement request was withdrawn",
  settlement_payment_registration_needed: "A settlement payment needs registering",
  settlement_reversal_requested: "A settlement reversal needs your review",
  settlement_reversal_approved: "A settlement reversal was approved",
  settlement_reversal_rejected: "A settlement reversal was rejected",
  settlement_reversal_cancelled: "A settlement reversal was cancelled",
  provider_transactions_pending: "Imported transactions are waiting for review",
  shared_expense_invited: "You have a shared expense invitation",
  shared_expense_updated: "A shared expense was updated",
  shared_expense_accepted: "A shared expense was accepted",
  shared_expense_rejected: "A shared expense was rejected",
  credit_card_period_closed: "A credit card statement closed",
  credit_card_payment_due_soon: "A credit card payment is due soon",
  credit_card_period_partially_paid: "A credit card statement was partially paid",
  credit_card_period_paid: "A credit card statement was paid",
  credit_card_payment_overdue: "A credit card payment is overdue",
  notification_run_completed: "A notification was processed",
  notification_run_failed: "A notification could not be processed",
  notification_run_skipped: "A notification was skipped"
};

/** Fixed, non-financial lock-screen text for a notification type; never includes amounts, names or accounts. */
export function pushBodyForType(type: NotificationType): string {
  return BODY_LABELS[type];
}

function str(metadata: Metadata, key: string): string | null {
  const value = metadata?.[key];
  return typeof value === "string" && value ? value : null;
}

/**
 * Relative in-app path a notification opens, mirroring the web app's notification navigation so a push click lands on the same view.
 * Always starts with a single `/`.
 */
export function notificationTargetPath(type: NotificationType, metadata: Metadata): string {
  const params = new URLSearchParams();
  const enc = encodeURIComponent;

  switch (type) {
    case "group_member_added": {
      const groupId = str(metadata, "groupId");
      return groupId ? `/groups/${enc(groupId)}` : "/groups";
    }
    case "debt_owes_money":
    case "debt_owed_money": {
      const participantId = str(metadata, "participantId");
      if (participantId) params.set("debtId", participantId);
      params.set("tab", type === "debt_owes_money" ? "iOwe" : "owedToMe");
      return `/debts?${params}`;
    }
    case "settlement_requested":
    case "settlement_approved":
    case "settlement_rejected":
    case "settlement_withdrawn":
    case "settlement_payment_registration_needed": {
      const participantId = str(metadata, "participantId");
      if (participantId) params.set("debtId", participantId);
      if (type === "settlement_requested") {
        const settlementId = str(metadata, "settlementRequestId");
        if (settlementId) params.set("settlementId", settlementId);
        params.set("tab", "settlementRequests");
        params.set("settlementSub", "forMe");
      }
      return `/debts?${params}`;
    }
    case "settlement_reversal_requested":
    case "settlement_reversal_approved":
    case "settlement_reversal_rejected":
    case "settlement_reversal_cancelled": {
      const participantId = str(metadata, "participantId");
      if (participantId) params.set("debtId", participantId);
      if (type === "settlement_reversal_requested") {
        const reversalId = str(metadata, "reversalId");
        if (reversalId) params.set("reversalId", reversalId);
        params.set("tab", "reversalRequests");
        params.set("reversalSub", "forMe");
      }
      return `/debts?${params}`;
    }
    case "shared_expense_invited":
    case "shared_expense_updated":
    case "shared_expense_rejected": {
      const sharedExpenseId = str(metadata, "sharedExpenseId");
      // A corrected share is no invitation: its history is on the shared record.
      if (sharedExpenseId && metadata?.corrected === true) return `/debts/shared-expenses/${enc(sharedExpenseId)}`;
      if (type === "shared_expense_updated" && !sharedExpenseId && !str(metadata, "participantId")) return "/debts";
      params.set("tab", "awaiting");
      if (sharedExpenseId) params.set("sharedExpenseId", sharedExpenseId);
      return `/debts?${params}`;
    }
    case "shared_expense_accepted": {
      const participantId = str(metadata, "participantId");
      if (participantId) params.set("debtId", participantId);
      return `/debts?${params}`;
    }
    case "shared_expense_added": {
      const sharedExpenseId = str(metadata, "sharedExpenseId");
      const participantId = str(metadata, "participantId");
      params.set("tab", "sharedExpenses");
      if (sharedExpenseId) params.set("sharedExpenseId", sharedExpenseId);
      if (participantId) params.set("participantId", participantId);
      return `/debts?${params}`;
    }
    case "credit_card_period_closed":
    case "credit_card_payment_due_soon":
    case "credit_card_period_partially_paid":
    case "credit_card_period_paid":
    case "credit_card_payment_overdue": {
      const accountId = str(metadata, "accountId");
      return accountId ? `/accounts/${enc(accountId)}?tab=credit-card` : "/accounts";
    }
    case "notification_run_completed":
    case "notification_run_failed":
    case "notification_run_skipped": {
      const modelId = str(metadata, "modelId");
      const runId = str(metadata, "runId");
      if (!modelId || !runId) return "/notification-models";
      return `/notification-models/${enc(modelId)}?tab=logs&run=${enc(runId)}`;
    }
    case "provider_transactions_pending":
      return "/transactions?tab=imported&status=pending";
  }
}
