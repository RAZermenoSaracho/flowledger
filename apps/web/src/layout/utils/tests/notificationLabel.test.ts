import { describe, expect, it } from "vitest";
import { notificationBadgeLabel, isCreditCardNotification } from "../notificationLabel";

describe("notificationLabel", () => {
  it("labels the five card reminders", () => {
    expect(notificationBadgeLabel("credit_card_period_closed")).toBe("Credit card · Statement closed");
    expect(notificationBadgeLabel("credit_card_payment_due_soon")).toBe("Credit card · Payment due soon");
    expect(notificationBadgeLabel("credit_card_period_partially_paid")).toBe("Credit card · Partially paid");
    expect(notificationBadgeLabel("credit_card_period_paid")).toBe("Credit card · Paid");
    expect(notificationBadgeLabel("credit_card_payment_overdue")).toBe("Credit card · Payment overdue");
  });

  it("labels the three processing outcomes", () => {
    expect(notificationBadgeLabel("notification_run_completed")).toBe("Notification model · Processed");
    expect(notificationBadgeLabel("notification_run_failed")).toBe("Notification model · Failed");
    expect(notificationBadgeLabel("notification_run_skipped")).toBe("Notification model · Skipped");
  });

  it("returns null and false for other types", () => {
    expect(notificationBadgeLabel("group_member_added")).toBeNull();
    expect(isCreditCardNotification("group_member_added")).toBe(false);
    expect(isCreditCardNotification("credit_card_period_paid")).toBe(true);
  });
});
