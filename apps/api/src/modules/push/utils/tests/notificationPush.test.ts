import { describe, expect, it } from "vitest";
import { NOTIFICATION_TYPES } from "@flowledger/shared";
import { notificationTargetPath, pushBodyForType } from "../notificationPush.js";

describe("pushBodyForType", () => {
  it("has a non-financial label for every type", () => {
    for (const type of NOTIFICATION_TYPES) {
      const body = pushBodyForType(type);
      expect(body.length).toBeGreaterThan(0);
      expect(body).not.toMatch(/[$\d]/);
    }
  });
});

describe("notificationTargetPath", () => {
  it.each(["completed", "failed", "skipped"] as const)("opens the exact run for a %s outcome", (outcome) => {
    const type = `notification_run_${outcome}` as const;
    expect(notificationTargetPath(type, { modelId: "m1", runId: "r1" })).toBe("/notification-models/m1?tab=logs&run=r1");
    expect(notificationTargetPath(type, {})).toBe("/notification-models");
  });

  it("opens Debts on the participant, and the pending tab for a new reversal request", () => {
    const metadata = { participantId: "p1" };
    expect(notificationTargetPath("settlement_reversal_requested", metadata)).toBe("/debts?debtId=p1&tab=reversalRequests&reversalSub=forMe");
    expect(notificationTargetPath("settlement_reversal_requested", { ...metadata, reversalId: "r1" })).toBe(
      "/debts?debtId=p1&reversalId=r1&tab=reversalRequests&reversalSub=forMe"
    );
    expect(notificationTargetPath("settlement_reversal_approved", metadata)).toBe("/debts?debtId=p1");
    expect(notificationTargetPath("settlement_reversal_rejected", null)).toBe("/debts?");
  });

  it("returns a single-slash relative path for every type with and without metadata", () => {
    for (const type of NOTIFICATION_TYPES) {
      for (const metadata of [null, {}]) {
        const path = notificationTargetPath(type, metadata);
        expect(path.startsWith("/")).toBe(true);
        expect(path.startsWith("//")).toBe(false);
      }
    }
  });

  it("opens plain /debts for a shared_expense_updated notification without ids", () => {
    expect(notificationTargetPath("shared_expense_updated", {})).toBe("/debts");
    expect(notificationTargetPath("shared_expense_updated", { sharedExpenseId: "e1" })).toBe(
      "/debts?tab=awaiting&sharedExpenseId=e1"
    );
  });

  it("maps group, debt, settlement, shared-expense, credit-card and import targets", () => {
    expect(notificationTargetPath("group_member_added", { groupId: "g 1" })).toBe("/groups/g%201");
    expect(notificationTargetPath("group_member_added", null)).toBe("/groups");
    expect(notificationTargetPath("debt_owes_money", { participantId: "p1" })).toBe(
      "/debts?debtId=p1&tab=iOwe"
    );
    expect(
      notificationTargetPath("settlement_requested", { settlementRequestId: "s1", participantId: "p1" })
    ).toBe("/debts?debtId=p1&settlementId=s1&tab=settlementRequests&settlementSub=forMe");
    expect(notificationTargetPath("settlement_approved", { participantId: "p1" })).toBe("/debts?debtId=p1");
    expect(notificationTargetPath("shared_expense_invited", { sharedExpenseId: "e1" })).toBe(
      "/debts?tab=awaiting&sharedExpenseId=e1"
    );
    expect(notificationTargetPath("shared_expense_accepted", { participantId: "p1" })).toBe(
      "/debts?debtId=p1"
    );
    expect(
      notificationTargetPath("shared_expense_added", { sharedExpenseId: "e1", participantId: "p1" })
    ).toBe("/debts?tab=sharedExpenses&sharedExpenseId=e1&participantId=p1");
    expect(notificationTargetPath("credit_card_payment_overdue", { accountId: "a1" })).toBe(
      "/accounts/a1?tab=credit-card"
    );
    expect(notificationTargetPath("credit_card_payment_overdue", {})).toBe("/accounts");
    expect(notificationTargetPath("provider_transactions_pending", {})).toBe(
      "/transactions?tab=imported&status=pending"
    );
  });
});

describe("corrected shares", () => {
  it("open the shared expense, which holds the history", () => {
    expect(notificationTargetPath("shared_expense_updated", { sharedExpenseId: "se-1", corrected: true })).toBe("/debts/shared-expenses/se-1");
  });
});
