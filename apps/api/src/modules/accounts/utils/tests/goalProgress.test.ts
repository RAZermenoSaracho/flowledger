import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { goalProgress } from "../goalProgress.js";

const dec = (value: string) => new Prisma.Decimal(value);
const goal = (current: string, options: { target?: string; targetDate?: string | null; currency?: string; partial?: boolean; stale?: boolean } = {}) =>
  goalProgress({
    target: dec(options.target ?? "120000"),
    targetDate: options.targetDate ? new Date(`${options.targetDate}T00:00:00Z`) : null,
    current: dec(current),
    currency: options.currency ?? "MXN",
    today: { y: 2026, m: 12, d: 15 },
    partial: options.partial ?? false,
    stale: options.stale ?? false
  });

describe("goalProgress", () => {
  it("splits the remaining amount over the calendar months to the date", () => {
    expect(goal("20000", { targetDate: "2028-08-01" })).toEqual({
      target: "120000",
      targetDate: "2028-08-01",
      current: "20000",
      remaining: "100000",
      percent: 16.66,
      requiredPerMonth: "5000",
      reached: false,
      overdue: false,
      partial: false,
      stale: false
    });
  });

  it("asks for everything within the current month and rounds the monthly amount up to the currency's precision", () => {
    expect(goal("20000", { targetDate: "2026-12-31" }).requiredPerMonth).toBe("100000");
    expect(goal("0", { target: "100", targetDate: "2027-03-01" }).requiredPerMonth).toBe("33.34");
    expect(goal("0", { target: "100", targetDate: "2027-03-01", currency: "JPY" }).requiredPerMonth).toBe("34");
  });

  it("is overdue only after the date and only while unreached", () => {
    expect(goal("1", { targetDate: "2026-12-14" })).toMatchObject({ overdue: true, requiredPerMonth: null });
    expect(goal("1", { targetDate: "2026-12-15" })).toMatchObject({ overdue: false });
    expect(goal("120000", { targetDate: "2026-01-01" })).toMatchObject({ overdue: false, reached: true });
  });

  it("needs no monthly amount without a date or once reached, and may exceed 100 percent", () => {
    expect(goal("1").requiredPerMonth).toBeNull();
    expect(goal("150000", { targetDate: "2027-01-01" })).toMatchObject({ reached: true, remaining: "0", percent: 125, requiredPerMonth: null });
  });

  it("clamps a negative balance to 0 percent while the remaining amount includes the hole", () => {
    expect(goal("-500", { target: "1000" })).toMatchObject({ current: "-500", remaining: "1500", percent: 0, reached: false });
  });

  it("passes the partial and stale labels through", () => {
    expect(goal("1", { partial: true, stale: true })).toMatchObject({ partial: true, stale: true });
  });
});
