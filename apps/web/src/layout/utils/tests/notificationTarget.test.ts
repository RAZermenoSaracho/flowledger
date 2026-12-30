import { describe, expect, it } from "vitest";
import type { Notification } from "../../../types/notifications.types";
import { notificationTarget } from "../notificationTarget";

function makeNotification(overrides: Partial<Notification> = {}): Notification {
  return {
    id: "n1",
    userId: "user-1",
    type: "group_member_added",
    title: "title",
    message: "message",
    createdAt: "2024-01-01T00:00:00.000Z",
    updatedAt: "2024-01-01T00:00:00.000Z",
    ...overrides
  };
}

// Every current NotificationType is handled by an explicit branch in
// notificationTarget, so its trailing transactionId/groupId fallback is
// unreachable through a real notification today — it only guards against a
// future type added without a matching branch. This cast exercises that
// defensive path directly, since it's still real code worth covering.
const unhandledType = "unhandled_future_type" as unknown as Notification["type"];

describe("notificationTarget", () => {
  it.each(["notification_run_completed", "notification_run_failed", "notification_run_skipped"] as const)("opens the exact run for %s", (type) => {
    expect(notificationTarget(makeNotification({ type, metadata: { modelId: "m1", runId: "r1" } }))).toBe("/notification-models/m1?tab=logs&run=r1");
    expect(notificationTarget(makeNotification({ type, metadata: {} }))).toBe("/notification-models");
  });

  it("links group_member_added to the group detail view when groupId is present", () => {
    const notification = makeNotification({
      type: "group_member_added",
      metadata: { groupId: "group-1" }
    });
    expect(notificationTarget(notification)).toBe("/groups/group-1");
  });

  it("falls back to the plain groups route when group_member_added has no groupId", () => {
    const notification = makeNotification({ type: "group_member_added", metadata: {} });
    expect(notificationTarget(notification)).toBe("/groups");
  });

  it("links debt_owes_money to the debts page's iOwe tab with debtId", () => {
    const notification = makeNotification({
      type: "debt_owes_money",
      metadata: { participantId: "participant-1" }
    });
    expect(notificationTarget(notification)).toBe(
      "/debts?debtId=participant-1&tab=iOwe"
    );
  });

  it("links debt_owed_money to the debts page's owedToMe tab", () => {
    const notification = makeNotification({ type: "debt_owed_money", metadata: {} });
    expect(notificationTarget(notification)).toBe("/debts?tab=owedToMe");
  });

  it("links settlement_requested to the pending tab with settlementId and debtId", () => {
    const notification = makeNotification({
      type: "settlement_requested",
      metadata: { settlementRequestId: "sr-1", participantId: "participant-1" }
    });
    expect(notificationTarget(notification)).toBe(
      "/debts?debtId=participant-1&settlementId=sr-1&tab=settlementRequests&settlementSub=forMe"
    );
  });

  it("links settlement_approved/rejected to the debts page without forcing a tab", () => {
    const approved = makeNotification({
      type: "settlement_approved",
      metadata: { participantId: "participant-1" }
    });
    expect(notificationTarget(approved)).toBe("/debts?debtId=participant-1");

    const rejected = makeNotification({
      type: "settlement_rejected",
      metadata: { participantId: "participant-1" }
    });
    expect(notificationTarget(rejected)).toBe("/debts?debtId=participant-1");

    const withdrawn = makeNotification({ type: "settlement_withdrawn", metadata: { participantId: "participant-1" } });
    expect(notificationTarget(withdrawn)).toBe("/debts?debtId=participant-1");
  });

  it("links settlement_payment_registration_needed to the debts page with debtId", () => {
    const notification = makeNotification({
      type: "settlement_payment_registration_needed",
      metadata: { participantId: "participant-1" }
    });
    expect(notificationTarget(notification)).toBe("/debts?debtId=participant-1");
  });

  it("links shared_expense_added to the sharedExpenses tab with sharedExpenseId/participantId", () => {
    const notification = makeNotification({
      type: "shared_expense_added",
      metadata: { sharedExpenseId: "se-1", participantId: "participant-1" }
    });
    expect(notificationTarget(notification)).toBe(
      "/debts?tab=sharedExpenses&sharedExpenseId=se-1&participantId=participant-1"
    );
  });

  it("opens plain /debts for a shared_expense_updated notification without ids", () => {
    expect(notificationTarget(makeNotification({ type: "shared_expense_updated", metadata: {} }))).toBe("/debts");
  });

  it("links invitation, update and rejection notifications to the awaiting tab for that shared expense", () => {
    for (const type of ["shared_expense_invited", "shared_expense_updated", "shared_expense_rejected"] as const) {
      const notification = makeNotification({ type, metadata: { sharedExpenseId: "se-1", participantId: "p-1" } });
      expect(notificationTarget(notification)).toBe("/debts?tab=awaiting&sharedExpenseId=se-1");
    }
  });

  it("links a corrected share to the shared expense, which holds its history", () => {
    const notification = makeNotification({ type: "shared_expense_updated", metadata: { sharedExpenseId: "se-1", corrected: true } });
    expect(notificationTarget(notification)).toBe("/debts/shared-expenses/se-1");
  });

  it("links shared_expense_accepted to the accepted debt", () => {
    const notification = makeNotification({ type: "shared_expense_accepted", metadata: { participantId: "p-1" } });
    expect(notificationTarget(notification)).toBe("/debts?debtId=p-1");
  });

  it("links provider_transactions_pending to the imported/pending transactions tab", () => {
    const notification = makeNotification({
      type: "provider_transactions_pending",
      metadata: {}
    });
    expect(notificationTarget(notification)).toBe(
      "/transactions?tab=imported&status=pending"
    );
  });

  it("links a generic transaction-metadata notification to the transaction detail route", () => {
    const notification = makeNotification({
      type: unhandledType,
      metadata: { transactionId: "tx-1" }
    });
    expect(notificationTarget(notification)).toBe("/transactions/tx-1");
  });

  it("URL-encodes the transaction id in the generic route", () => {
    const notification = makeNotification({
      type: unhandledType,
      metadata: { transactionId: "a/b?c" }
    });
    expect(notificationTarget(notification)).toBe("/transactions/a%2Fb%3Fc");
  });

  it("falls back to debtorTransactionId for the generic case and ignores a creditor transaction id", () => {
    const debtor = makeNotification({
      type: unhandledType,
      metadata: { debtorTransactionId: "tx-debtor" }
    });
    expect(notificationTarget(debtor)).toBe("/transactions/tx-debtor");

    const creditor = makeNotification({
      type: unhandledType,
      metadata: { creditorTransactionId: "tx-creditor" }
    });
    expect(notificationTarget(creditor)).toBeNull();
  });

  it("falls back to a group detail link for the generic case", () => {
    const notification = makeNotification({
      type: unhandledType,
      metadata: { groupId: "group-1" }
    });
    expect(notificationTarget(notification)).toBe("/groups/group-1");
  });

  it("returns null when there is no actionable target", () => {
    const notification = makeNotification({ type: unhandledType, metadata: {} });
    expect(notificationTarget(notification)).toBeNull();
  });

  it("returns null when metadata is entirely absent", () => {
    const notification = makeNotification({ type: unhandledType, metadata: undefined });
    expect(notificationTarget(notification)).toBeNull();
  });

  it("ignores a non-string/empty metadata value as if the key were absent", () => {
    const notification = makeNotification({
      type: unhandledType,
      metadata: { transactionId: 123, groupId: "" }
    });
    expect(notificationTarget(notification)).toBeNull();
  });

  it.each([
    "credit_card_period_closed",
    "credit_card_payment_due_soon",
    "credit_card_period_partially_paid",
    "credit_card_period_paid",
    "credit_card_payment_overdue"
  ] as const)("links %s to the account's Credit card tab", (type) => {
    const notification = makeNotification({
      type,
      metadata: { accountId: "card-1", closingDate: "2027-01-20" }
    });
    expect(notificationTarget(notification)).toBe("/accounts/card-1?tab=credit-card");
  });

  it("falls back to the accounts list when a card reminder has no accountId", () => {
    expect(notificationTarget(makeNotification({ type: "credit_card_period_paid", metadata: {} }))).toBe("/accounts");
  });
});

describe("reversal notification targets", () => {
  it("opens the Reversal Requests tab from a requested notification", () => {
    const target = notificationTarget(
      makeNotification({
        type: "settlement_reversal_requested",
        metadata: { participantId: "debt", reversalId: "rev" }
      })
    );
    expect(target).toContain("tab=reversalRequests");
    expect(target).toContain("reversalSub=forMe");
    expect(target).toContain("reversalId=rev");
    expect(target).toContain("debtId=debt");
  });

  it.each([
    "settlement_reversal_approved",
    "settlement_reversal_rejected",
    "settlement_reversal_cancelled"
  ] as const)("routes %s to debts", (type) => {
    expect(
      notificationTarget(makeNotification({ type, metadata: {} }))
    ).toMatch(/^\/debts/);
  });
});
