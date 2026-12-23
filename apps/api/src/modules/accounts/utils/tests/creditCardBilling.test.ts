import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { calculateAccountBalance } from "../../../transactions/utils/transactionCalculations.js";
import type { CardBillingAccount, CardEntry, CreditKind } from "../../types/creditCardBilling.types.js";
import { BILLING_PAGE_SIZE, buildCardBilling, toCardEntry } from "../creditCardBilling.js";
import goldenBilling from "./fixtures/creditCardBilling.golden.json" with { type: "json" };
import { BILLING_SCENARIOS } from "./fixtures/creditCardScenarios.js";

const D = (value: Prisma.Decimal.Value) => new Prisma.Decimal(value);
/** Local noon in America/Mexico_City (UTC-6, no DST). */
const at = (day: string) => new Date(`${day}T18:00:00Z`);

const charge = (day: string, amount: number): CardEntry => ({ date: at(day), delta: D(-amount), role: "charge" });
const credit = (day: string, amount: number, creditKind: CreditKind = "transfer"): CardEntry => ({
  date: at(day),
  delta: D(amount),
  role: "credit",
  creditKind
});
const interest = (day: string, amount: number): CardEntry => ({ date: at(day), delta: D(-amount), role: "interest" });

function account(over: Partial<CardBillingAccount> = {}): CardBillingAccount {
  return {
    id: "card-1",
    currency: "MXN",
    initialBalance: "0",
    createdAt: new Date("2026-09-01T00:00:00Z"),
    creditLimit: "30000",
    statementClosingDay: 20,
    paymentDueRule: "day_of_next_month",
    paymentDueValue: 20,
    billingTimeZone: "America/Mexico_City",
    annualInterestRate: "60",
    ...over
  };
}

function build(entries: CardEntry[], now: string, over: Partial<CardBillingAccount> = {}, page = 1) {
  return buildCardBilling({ account: account(over), entries, now: at(now), page });
}

const period = (billing: ReturnType<typeof build>, closing: string) => {
  const found = billing.periods.find((p) => p.end === closing);
  if (!found) throw new Error(`no period closing ${closing}`);
  return found;
};

describe("metrics (design rows 1, 2, 15 and card metric scenarios)", () => {
  it("derives debt, available credit and utilization after a purchase", () => {
    const { metrics } = build([charge("2026-10-01", 5000)], "2026-10-02");
    expect(metrics).toMatchObject({
      balance: "-5000",
      debt: "5000",
      creditBalance: "0",
      availableCredit: "25000",
      utilizationPercent: "16.67",
      overLimit: false
    });
  });

  it("marks over limit with negative available credit", () => {
    const { metrics } = build([charge("2026-10-01", 31000)], "2026-10-02");
    expect(metrics).toMatchObject({ availableCredit: "-1000", overLimit: true, utilizationPercent: "103.33" });
  });

  it("reports a credit balance and available credit above the limit", () => {
    const { metrics } = build([], "2026-10-02", { initialBalance: "500" });
    expect(metrics).toMatchObject({ debt: "0", creditBalance: "500", availableCredit: "30500" });
  });

  it("omits limit-derived metrics when no limit is set", () => {
    const { metrics } = build([charge("2026-10-01", 100)], "2026-10-02", { creditLimit: null });
    expect(metrics).toMatchObject({ creditLimit: null, availableCredit: null, utilizationPercent: null, overLimit: false });
  });

  it("equals calculateAccountBalance over the same rows", () => {
    const rows = [
      { accountId: "card-1", transferToAccountId: null, type: "expense" as const, accountAmount: "123.45", destinationAmount: null },
      { accountId: "debit", transferToAccountId: "card-1", type: "transfer" as const, accountAmount: "50", destinationAmount: "50.5" },
      { accountId: "card-1", transferToAccountId: null, type: "income" as const, accountAmount: "7.07", destinationAmount: null }
    ];
    const entries = rows.map((row) => toCardEntry({ ...row, date: at("2026-10-05"), creditCardKind: null }, "card-1"));
    expect(build(entries, "2026-10-06", { initialBalance: "10" }).metrics.balance).toBe(
      calculateAccountBalance("card-1", rows, "10").toFixed()
    );
  });

  it("sums exactly without float drift", () => {
    const entries = [charge("2026-10-01", 0.1), charge("2026-10-02", 0.2)];
    expect(build(entries, "2026-10-03").metrics.debt).toBe("0.3");
  });
});

describe("closing debt, windows and statuses (design rows 3-6, 11, 12)", () => {
  const ledger = [
    charge("2026-10-01", 5000),
    credit("2026-10-05", 500, "refund"),
    credit("2026-10-10", 1000),
    charge("2026-10-25", 2000)
  ];

  it("counts pre-closing credits once and keeps later purchases out of the closed period", () => {
    const billing = build(ledger, "2026-10-26");
    expect(period(billing, "2026-10-20")).toMatchObject({ closingDebt: "3500", credits: "0", remaining: "3500" });
    expect(billing.metrics.debt).toBe("5500");
  });

  it("is partially_paid after a 2000 transfer in the window (row 5)", () => {
    const billing = build([...ledger, credit("2026-11-01", 2000)], "2026-11-05");
    expect(period(billing, "2026-10-20")).toMatchObject({
      status: "partially_paid",
      credits: "2000",
      creditsBreakdown: { transfers: "2000", payments: "0", refunds: "0", cashback: "0", other: "0" },
      remaining: "1500"
    });
    expect(billing.metrics.debt).toBe("3500");
    expect(billing.current).toMatchObject({ closingDate: "2026-10-20", remaining: "1500", status: "partially_paid" });
  });

  it("is paid once fully covered, leaving only the post-closing purchase as debt (row 6)", () => {
    const billing = build([...ledger, credit("2026-11-01", 2000), credit("2026-11-10", 1500)], "2026-11-15");
    expect(period(billing, "2026-10-20")).toMatchObject({ status: "paid", remaining: "0" });
    expect(billing.metrics.debt).toBe("2000");
  });

  it("recalculates when the payment is edited then deleted (row 11)", () => {
    const edited = build([...ledger, credit("2026-11-01", 1000), credit("2026-11-10", 1500)], "2026-11-15");
    expect(period(edited, "2026-10-20").remaining).toBe("1000");
    expect(edited.metrics.debt).toBe("3000");
    const deleted = build([...ledger, credit("2026-11-10", 1500)], "2026-11-15");
    expect(period(deleted, "2026-10-20").remaining).toBe("2000");
    expect(deleted.metrics.debt).toBe("4000");
  });

  it("recalculates closed periods for a backdated purchase (row 12)", () => {
    const billing = build([...ledger, charge("2026-10-15", 800)], "2026-12-01");
    expect(period(billing, "2026-10-20").closingDebt).toBe("4300");
  });

  it("is pending before the due date with no credits", () => {
    expect(period(build(ledger, "2026-11-05"), "2026-10-20").status).toBe("pending");
  });

  it("treats a non-positive balance at closing as paid with closing debt 0", () => {
    const billing = build([], "2026-11-25", { initialBalance: "200" });
    expect(period(billing, "2026-11-20")).toMatchObject({ closingDebt: "0", status: "paid", remaining: "0" });
  });

  it("does not count a transfer moved away from the card", () => {
    const moved = build(ledger, "2026-11-05");
    expect(period(moved, "2026-10-20").credits).toBe("0");
  });
});

describe("payment windows from the billing spec", () => {
  const base = [charge("2026-12-01", 10000), charge("2026-12-25", 2000)];

  it("partial payment of 6000 (limit 30000)", () => {
    const billing = build([...base, credit("2027-01-10", 6000)], "2027-01-12");
    expect(period(billing, "2026-12-20")).toMatchObject({ credits: "6000", remaining: "4000", status: "partially_paid" });
    expect(billing.metrics).toMatchObject({ debt: "6000", availableCredit: "24000" });
  });

  it("full payment of 10000 leaves the newer purchases as debt", () => {
    const billing = build([...base, credit("2027-01-10", 10000)], "2027-01-12");
    expect(period(billing, "2026-12-20")).toMatchObject({ status: "paid", remaining: "0" });
    expect(billing.metrics.debt).toBe("2000");
  });

  it("an external payment equals a transfer and shows under payments", () => {
    const billing = build([...base, credit("2027-01-10", 6000, "payment")], "2027-01-12");
    expect(period(billing, "2026-12-20")).toMatchObject({
      remaining: "4000",
      creditsBreakdown: { transfers: "0", payments: "6000", refunds: "0", cashback: "0", other: "0" }
    });
  });

  it("a refund and cashback after closing reduce remaining to 8950", () => {
    const billing = build([...base, credit("2027-01-10", 1000, "refund"), credit("2027-01-11", 50, "cashback")], "2027-01-12");
    expect(period(billing, "2026-12-20")).toMatchObject({
      credits: "1050",
      creditsBreakdown: { refunds: "1000", cashback: "50" },
      remaining: "8950"
    });
  });

  it("overpayment gives a credit balance (row 15)", () => {
    const billing = build([...base, credit("2027-01-10", 15000)], "2027-01-12");
    expect(period(billing, "2026-12-20")).toMatchObject({ status: "paid", remaining: "0" });
    expect(billing.metrics).toMatchObject({ debt: "0", creditBalance: "3000", availableCredit: "33000" });
  });

  it("uses the persisted destination amount for a cross-currency payment (row 14)", () => {
    const billing = build([...base, credit("2027-01-10", 5400)], "2027-01-12");
    expect(period(billing, "2026-12-20").credits).toBe("5400");
  });

  it("classifies an unlabeled income as other credit", () => {
    const billing = build([...base, credit("2027-01-10", 20, "other")], "2027-01-12");
    expect(period(billing, "2026-12-20").creditsBreakdown.other).toBe("20");
  });
});

describe("multiple unpaid periods (rows 7-8)", () => {
  const ledger = [
    charge("2027-01-10", 10000),
    credit("2027-02-01", 4000),
    charge("2027-02-05", 3000),
    credit("2027-03-01", 9000)
  ];

  it("counts each payment toward one period only", () => {
    const billing = build(ledger, "2027-03-02", { createdAt: new Date("2027-01-01T00:00:00Z") });
    const a = period(billing, "2027-01-20");
    const b = period(billing, "2027-02-20");
    expect(a).toMatchObject({ closingDebt: "10000", credits: "4000", remaining: "6000", status: "overdue" });
    expect(b).toMatchObject({ closingDebt: "9000", credits: "9000", remaining: "0", status: "paid" });
    expect(D(a.credits).plus(b.credits).toFixed()).toBe("13000");
    expect(billing.current).toMatchObject({ closingDate: "2027-02-20", remaining: "0" });
  });

  it("is overdue from the start of the day after the due date", () => {
    const ledgerNoMar = ledger.slice(0, 3);
    const justBefore = buildCardBilling({
      account: account({ createdAt: new Date("2027-01-01T00:00:00Z") }),
      entries: ledgerNoMar,
      now: new Date("2027-02-21T05:59:00Z"),
      page: 1
    });
    const justAfter = buildCardBilling({
      account: account({ createdAt: new Date("2027-01-01T00:00:00Z") }),
      entries: ledgerNoMar,
      now: new Date("2027-02-21T06:00:00Z"),
      page: 1
    });
    expect(period(justBefore, "2027-01-20").status).toBe("partially_paid");
    expect(period(justAfter, "2027-01-20").status).toBe("overdue");
  });

  it("turns an overdue period paid_late once paid (closing 31, 20 days after)", () => {
    const config = { statementClosingDay: 31, paymentDueRule: "days_after_closing" as const, paymentDueValue: 20 };
    const entries = [charge("2027-01-15", 6000)];
    const overdue = build(entries, "2027-02-21", { ...config, createdAt: new Date("2027-01-01T00:00:00Z") });
    expect(period(overdue, "2027-01-31")).toMatchObject({ dueDate: "2027-02-20", status: "overdue", remaining: "6000" });
    const late = build([...entries, credit("2027-02-25", 6000)], "2027-02-26", {
      ...config,
      createdAt: new Date("2027-01-01T00:00:00Z")
    });
    expect(period(late, "2027-01-31").status).toBe("paid_late");
  });
});

describe("interest estimate and confirmed interest (rows 9-10)", () => {
  const created = new Date("2027-01-01T00:00:00Z");
  const ledger = [charge("2027-01-10", 10000), credit("2027-02-01", 4000), charge("2027-02-05", 3000)];

  it("estimates 456.99 for the partially paid period once overdue", () => {
    const billing = build(ledger, "2027-02-21", { createdAt: created });
    expect(period(billing, "2027-01-20").estimate).toMatchObject({
      status: "estimated",
      amount: "456.99",
      projected: false,
      avoidAmount: "6000"
    });
    expect(period(billing, "2027-01-20").estimate.assumptions.length).toBeGreaterThan(0);
    expect(billing.metrics.debt).toBe("9000");
  });

  it("projects the same estimate before the due date", () => {
    const billing = build(ledger, "2027-02-10", { createdAt: created });
    expect(billing.current).toMatchObject({ closingDate: "2027-01-20", status: "partially_paid" });
    expect(billing.current!.estimate).toMatchObject({ amount: "456.99", projected: true, avoidAmount: "6000" });
  });

  it("shows no estimate when paid in time", () => {
    const billing = build([...ledger, credit("2027-02-15", 6000)], "2027-02-21", { createdAt: created });
    expect(period(billing, "2027-01-20").estimate).toMatchObject({ status: "none", amount: null });
  });

  it("is unavailable without a rate", () => {
    const billing = build(ledger, "2027-02-21", { createdAt: created, annualInterestRate: null });
    expect(period(billing, "2027-01-20").estimate).toMatchObject({ status: "unavailable", amount: null });
  });

  it("rounds to the currency precision: 2 decimals for MXN, 0 for JPY", () => {
    const jpy = build(ledger, "2027-02-21", { createdAt: created, currency: "JPY" });
    expect(period(jpy, "2027-01-20").estimate.amount).toBe("457");
  });

  it("reports confirmed interest in its own period and adds it to debt", () => {
    const billing = build([...ledger, interest("2027-02-20", 457)], "2027-02-21", { createdAt: created });
    expect(period(billing, "2027-02-20")).toMatchObject({ confirmedInterest: "457", closingDebt: "9457" });
    expect(billing.metrics).toMatchObject({ debt: "9457", availableCredit: "20543" });
  });
});

describe("period listing", () => {
  it("returns an open period with null figures and an openPeriod summary", () => {
    const billing = build([charge("2026-10-01", 100)], "2026-10-10", { createdAt: new Date("2026-09-25T00:00:00Z") });
    expect(billing.periods).toHaveLength(1);
    expect(billing.periods[0]).toMatchObject({ status: "open", closingDebt: null, remaining: null });
    expect(billing.openPeriod).toEqual({ start: "2026-09-21", nextClosingDate: "2026-10-20", nextDueDate: "2026-11-20" });
    expect(billing.current).toBeNull();
  });

  it("starts at the period of the earliest entry when it predates account creation", () => {
    const billing = build([charge("2026-07-01", 100)], "2026-10-10");
    expect(billing.periods[billing.periods.length - 1]!.start).toBe("2026-06-21");
  });

  it("pages newest first, 12 per page", () => {
    const options = { createdAt: new Date("2024-01-05T00:00:00Z") };
    const first = build([], "2026-12-10", options, 1);
    const third = build([], "2026-12-10", options, 3);
    expect(first.totalPeriods).toBe(36);
    expect(first.periods).toHaveLength(BILLING_PAGE_SIZE);
    expect(first.periods[0]!.status).toBe("open");
    expect(third.periods).toHaveLength(12);
    expect(third.periods[11]!.start).toBe("2023-12-21");
    expect(build([], "2026-12-10", options, 4).periods).toEqual([]);
  });

  it("returns metrics and no periods for an unconfigured card", () => {
    const billing = build([charge("2026-10-01", 100)], "2026-10-10", {
      statementClosingDay: null,
      paymentDueRule: null,
      paymentDueValue: null,
      billingTimeZone: null
    });
    expect(billing).toMatchObject({ configured: false, config: null, openPeriod: null, current: null, periods: [], totalPeriods: 0 });
    expect(billing.metrics.debt).toBe("100");
  });

  it("computes days until due in the billing zone", () => {
    const billing = build([charge("2026-10-01", 100)], "2026-11-15");
    expect(billing.current).toMatchObject({ closingDate: "2026-10-20", dueDate: "2026-11-20", daysUntilDue: 5 });
  });
});

describe("toCardEntry", () => {
  const row = (over: Record<string, unknown>) => ({
    type: "expense" as const,
    accountId: "card-1",
    transferToAccountId: null,
    accountAmount: "10",
    destinationAmount: null,
    date: at("2026-10-05"),
    creditCardKind: null,
    ...over
  });

  it("maps a transfer into the card to a transfer credit using destinationAmount", () => {
    const entry = toCardEntry(row({ type: "transfer", accountId: "debit", transferToAccountId: "card-1", destinationAmount: "5400" }), "card-1");
    expect(entry).toMatchObject({ role: "credit", creditKind: "transfer" });
    expect(entry.delta.toFixed()).toBe("5400");
  });

  it("maps a transfer out of the card to a charge", () => {
    const entry = toCardEntry(row({ type: "transfer", transferToAccountId: "debit", destinationAmount: "10" }), "card-1");
    expect(entry).toMatchObject({ role: "charge" });
    expect(entry.delta.toFixed()).toBe("-10");
  });

  it.each([
    ["payment", "payment"],
    ["refund", "refund"],
    ["cashback", "cashback"],
    [null, "other"]
  ])("maps income kind %s to credit kind %s", (kind, expected) => {
    expect(toCardEntry(row({ type: "income", creditCardKind: kind }), "card-1")).toMatchObject({ role: "credit", creditKind: expected });
  });

  it("maps an interest expense to interest and other expenses to charges", () => {
    expect(toCardEntry(row({ creditCardKind: "interest" }), "card-1").role).toBe("interest");
    expect(toCardEntry(row({}), "card-1").role).toBe("charge");
  });
});

describe("period date overrides", () => {
  const ymd = (value: string) => {
    const [y, m, d] = value.split("-").map(Number) as [number, number, number];
    return { y, m, d };
  };
  const overrides = (spec: Record<string, { closing?: string; due?: string }>) =>
    new Map(
      Object.entries(spec).map(([key, { closing, due }]) => {
        const [y, m] = key.split("-").map(Number) as [number, number];
        return [
          y * 12 + m - 1,
          { ...(closing ? { closingDate: ymd(closing) } : {}), ...(due ? { dueDate: ymd(due) } : {}) }
        ] as const;
      })
    );
  const withOverrides = (
    entries: CardEntry[],
    now: string,
    spec: Parameters<typeof overrides>[0],
    over: Partial<CardBillingAccount> = {}
  ) => buildCardBilling({ account: account(over), entries, now: at(now), page: 1, overrides: overrides(spec) });

  const NEW_FIELDS = ["key", "endAdjusted", "dueAdjusted", "defaultEnd", "defaultDue", "statementAmount", "carriedForward", "currentPeriodAmount"] as const;
  const withoutNewFields = (billing: ReturnType<typeof build>) =>
    JSON.parse(
      JSON.stringify(billing, function (this: object, name: string, value: unknown) {
        // `current.closingDebt` is new; a period's `closingDebt` is part of the golden output.
        if (name === "closingDebt" && "daysUntilDue" in this) return undefined;
        return (NEW_FIELDS as readonly string[]).includes(name) ? undefined : value;
      })
    );

  describe("without overrides", () => {
    for (const [name, scenario] of Object.entries(BILLING_SCENARIOS)) {
      it(`reproduces the pre-override output for ${name}`, () => {
        const golden = (goldenBilling as Record<string, unknown[]>)[name]!;
        for (const page of [1, 2]) {
          const billing = buildCardBilling({ ...scenario, page });
          expect(withoutNewFields(billing)).toEqual(golden[page - 1]);
          expect(buildCardBilling({ ...scenario, page, overrides: new Map() })).toEqual(billing);
          for (const p of billing.periods) {
            expect(p).toMatchObject({ endAdjusted: false, dueAdjusted: false, defaultEnd: p.end, defaultDue: p.dueDate });
          }
        }
      });
    }
  });

  describe("closing date override", () => {
    const ledger = [charge("2026-10-10", 1000), charge("2026-11-22", 2000)];
    const now = "2026-12-05";

    it("moves a purchase into the overridden period and starts the next period the day after", () => {
      const base = build(ledger, now);
      const moved = withOverrides(ledger, now, { "2026-11": { closing: "2026-11-23" } });
      expect(period(base, "2026-11-20").closingDebt).toBe("1000");
      expect(period(moved, "2026-11-23")).toMatchObject({
        key: "2026-11",
        closingDebt: "3000",
        endAdjusted: true,
        dueAdjusted: false,
        defaultEnd: "2026-11-20"
      });
      expect(moved.periods[0]).toMatchObject({ status: "open", start: "2026-11-24" });
      expect(moved.openPeriod!.start).toBe("2026-11-24");
    });

    it("shortening a closing moves only the next start, leaving contiguous periods and every other end", () => {
      const entries = [charge("2026-11-20", 700), charge("2026-11-19", 300)];
      const base = build(entries, now);
      const moved = withOverrides(entries, now, { "2026-11": { closing: "2026-11-19" } });
      expect(period(moved, "2026-11-19")).toMatchObject({ start: "2026-10-21", closingDebt: "300" });
      expect(period(moved, "2026-12-20")).toMatchObject({ start: "2026-11-20", status: "open", endAdjusted: false });
      expect(moved.periods.map((p) => p.end)).toEqual(base.periods.map((p) => (p.end === "2026-11-20" ? "2026-11-19" : p.end)));
      const ordered = [...moved.periods].reverse();
      ordered.slice(1).forEach((p, i) => {
        const prev = new Date(`${ordered[i]!.end}T00:00:00Z`);
        prev.setUTCDate(prev.getUTCDate() + 1);
        expect(p.start).toBe(prev.toISOString().slice(0, 10));
      });
    });

    it("never changes the balance or the input entries", () => {
      const entries = [...ledger];
      const before = JSON.stringify(entries);
      const moved = withOverrides(entries, now, { "2026-11": { closing: "2026-11-23" } });
      expect(JSON.stringify(entries)).toBe(before);
      expect(moved.metrics).toEqual(build(ledger, now).metrics);
    });

    it("leaves every period except the overridden one and its neighbours identical", () => {
      const long = [charge("2026-09-10", 100), charge("2026-10-10", 1000), charge("2026-11-22", 2000), charge("2026-12-22", 500)];
      const base = build(long, "2027-02-05");
      const moved = withOverrides(long, "2027-02-05", { "2026-11": { closing: "2026-11-23" } });
      const untouched = (billing: ReturnType<typeof build>) =>
        billing.periods.filter((p) => !["2026-10", "2026-11", "2026-12"].includes(p.key));
      expect(untouched(moved)).toEqual(untouched(base));
      expect(untouched(moved).length).toBeGreaterThan(0);
      expect(moved.periods.length).toBe(base.periods.length);
    });

    it("moves a credit between payment windows and recomputes the neighbours' figures", () => {
      const entries = [charge("2026-10-10", 1000), credit("2026-11-21", 400), credit("2026-11-24", 100)];
      const base = build(entries, "2026-12-05");
      const moved = withOverrides(entries, "2026-12-05", { "2026-11": { closing: "2026-11-23" } });
      expect(period(base, "2026-10-20")).toMatchObject({ closingDebt: "1000", credits: "0", remaining: "1000" });
      expect(period(moved, "2026-10-20")).toMatchObject({ closingDebt: "1000", credits: "400", remaining: "600" });
      expect(period(base, "2026-11-20")).toMatchObject({ closingDebt: "1000", credits: "500" });
      expect(period(moved, "2026-11-23")).toMatchObject({ closingDebt: "600", credits: "100" });
    });

    it("resets exactly to the original figures", () => {
      expect(withOverrides(ledger, now, {})).toEqual(build(ledger, now));
    });

    it("moves confirmed interest with the entry date", () => {
      const withInterest = [charge("2026-10-10", 1000), interest("2026-11-22", 50)];
      expect(period(build(withInterest, now), "2026-11-20").confirmedInterest).toBe("0");
      const moved = withOverrides(withInterest, now, { "2026-11": { closing: "2026-11-23" } });
      expect(period(moved, "2026-11-23").confirmedInterest).toBe("50");
    });

    it("handles a short month after a year boundary override (closing 31)", () => {
      const over = { statementClosingDay: 31, paymentDueRule: "days_after_closing" as const, paymentDueValue: 10 };
      const entries = [charge("2026-12-15", 100)];
      const moved = withOverrides(entries, "2027-03-10", { "2027-01": { closing: "2027-02-02" } }, over);
      const byKey = Object.fromEntries(moved.periods.map((p) => [p.key, p]));
      expect(byKey["2027-01"]).toMatchObject({ end: "2027-02-02", defaultEnd: "2027-01-31", dueDate: "2027-02-12" });
      expect(byKey["2027-02"]).toMatchObject({ start: "2027-02-03", end: "2027-02-28" });
      const base = Object.fromEntries(build(entries, "2027-03-10", over).periods.map((p) => [p.key, p]));
      const { estimate: _movedEstimate, ...december } = byKey["2026-12"]!;
      const { estimate: _baseEstimate, ...baseDecember } = base["2026-12"]!;
      expect(december).toEqual(baseDecember);
    });

    it("lets an unoverridden days_after_closing due follow the effective closing", () => {
      const over = { paymentDueRule: "days_after_closing" as const, paymentDueValue: 10 };
      const followed = withOverrides(ledger, now, { "2026-11": { closing: "2026-11-23" } }, over);
      expect(period(followed, "2026-11-23")).toMatchObject({ dueDate: "2026-12-03", dueAdjusted: false, defaultDue: "2026-12-03" });
      const both = withOverrides(ledger, now, { "2026-11": { closing: "2026-11-23", due: "2026-12-08" } }, over);
      expect(period(both, "2026-11-23")).toMatchObject({ dueDate: "2026-12-08", dueAdjusted: true, defaultDue: "2026-12-03" });
    });
  });

  describe("due date override", () => {
    const due10 = { paymentDueValue: 10 };
    const ledger = [charge("2026-10-10", 1000), credit("2026-12-15", 1000, "payment")];
    const nov = "2026-11-20";

    it("is independent of the closing date and the neighbours", () => {
      const base = build(ledger, "2027-01-05", due10);
      const moved = withOverrides(ledger, "2027-01-05", { "2026-11": { due: "2026-12-18" } }, due10);
      expect(period(moved, nov)).toMatchObject({
        dueDate: "2026-12-18",
        dueAdjusted: true,
        endAdjusted: false,
        defaultDue: "2026-12-10",
        start: "2026-10-21"
      });
      const others = (billing: ReturnType<typeof build>) => billing.periods.filter((p) => p.key !== "2026-11");
      expect(others(moved)).toEqual(others(base));
    });

    it("turns paid_late into paid and back on reset", () => {
      const base = build(ledger, "2027-01-05", due10);
      expect(period(base, nov).status).toBe("paid_late");
      const moved = withOverrides(ledger, "2027-01-05", { "2026-11": { due: "2026-12-18" } }, due10);
      expect(period(moved, nov)).toMatchObject({ status: "paid", onTimeRemaining: "0" });
      expect(withOverrides(ledger, "2027-01-05", {}, due10)).toEqual(base);
    });

    it("turns overdue into pending when the due date moves past now", () => {
      const unpaid = [charge("2026-10-10", 1000)];
      expect(period(build(unpaid, "2026-12-15", due10), nov).status).toBe("overdue");
      const moved = withOverrides(unpaid, "2026-12-15", { "2026-11": { due: "2026-12-18" } }, due10);
      expect(period(moved, nov).status).toBe("pending");
    });

    it("turns paid into paid_late when the due date moves before the payment", () => {
      const paidEarly = [charge("2026-10-10", 1000), credit("2026-12-05", 1000, "payment")];
      expect(period(build(paidEarly, "2027-01-05", due10), nov).status).toBe("paid");
      const earlier = withOverrides(paidEarly, "2027-01-05", { "2026-11": { due: "2026-12-03" } }, due10);
      expect(period(earlier, nov).status).toBe("paid_late");
    });
  });

  describe("DST time zones", () => {
    it("allocates by the zone's local day when an override straddles a DST change", () => {
      const ny = { billingTimeZone: "America/New_York", statementClosingDay: 10, paymentDueValue: 10 };
      const entries: CardEntry[] = [
        { date: new Date("2027-03-14T06:30:00Z"), delta: D(-10), role: "charge" },
        { date: new Date("2027-03-15T03:30:00Z"), delta: D(-20), role: "charge" },
        { date: new Date("2027-03-15T04:30:00Z"), delta: D(-40), role: "charge" }
      ];
      const moved = buildCardBilling({
        account: account(ny),
        entries,
        now: new Date("2027-04-20T16:00:00Z"),
        page: 1,
        overrides: overrides({ "2027-03": { closing: "2027-03-14" } })
      });
      expect(period(moved, "2027-03-14").closingDebt).toBe("30");
      expect(period(moved, "2027-04-10")).toMatchObject({ start: "2027-03-15", closingDebt: "70" });
    });
  });
});

describe("due dates after the next closing", () => {
  const ymd = (value: string) => {
    const [y, m, d] = value.split("-").map(Number) as [number, number, number];
    return { y, m, d };
  };
  const key = (value: string) => {
    const [y, m] = value.split("-").map(Number) as [number, number];
    return y * 12 + m - 1;
  };
  const plata = new Map([
    [key("2026-07"), { closingDate: ymd("2026-07-20") }],
    [key("2026-10"), { closingDate: ymd("2026-10-19"), dueDate: ymd("2026-11-25") }]
  ]);
  const card = account({
    statementClosingDay: 18,
    paymentDueValue: 18,
    createdAt: new Date("2026-05-01T00:00:00Z"),
    annualInterestRate: null
  });
  const run = (entries: CardEntry[], now: string, overrides = plata) =>
    buildCardBilling({ account: card, entries, now: at(now), page: 1, overrides });

  it("reproduces the six institution periods through closing overrides, contiguous with default due dates", () => {
    const billing = run([], "2026-11-27");
    const ordered = [...billing.periods].reverse().filter((p) => p.end >= "2026-06-18" && p.end <= "2026-11-18");
    expect(ordered.map((p) => [p.start, p.end, p.dueDate])).toEqual([
      ["2026-05-19", "2026-06-18", "2026-07-18"],
      ["2026-06-19", "2026-07-20", "2026-08-18"],
      ["2026-07-21", "2026-08-18", "2026-09-18"],
      ["2026-08-19", "2026-09-18", "2026-10-18"],
      ["2026-09-19", "2026-10-19", "2026-11-25"],
      ["2026-10-20", "2026-11-18", "2026-12-18"]
    ]);
    ordered.slice(1).forEach((p, i) => {
      const next = new Date(`${ordered[i]!.end}T00:00:00Z`);
      next.setUTCDate(next.getUTCDate() + 1);
      expect(p.start).toBe(next.toISOString().slice(0, 10));
    });
  });

  const ledger = [charge("2026-10-10", 1000), charge("2026-11-05", 500)];

  it("estimates interest to the next closing only, whether the due date falls after it or before it", () => {
    const withDue = (due: string) =>
      buildCardBilling({
        account: { ...card, annualInterestRate: "60" },
        entries: [charge("2026-10-10", 1000)],
        now: at("2026-12-01"),
        page: 1,
        overrides: new Map([[key("2026-10"), { closingDate: ymd("2026-10-19"), dueDate: ymd(due) }]])
      });
    const late = period(withDue("2026-11-25"), "2026-10-19").estimate;
    const early = period(withDue("2026-11-10"), "2026-10-19").estimate;
    expect(late.status).toBe("estimated");
    expect(late).toEqual(early);
  });

  it("counts a payment between the next closing and the due date toward both statements' own balances", () => {
    const billing = run([...ledger, credit("2026-11-20", 1000)], "2026-11-27");
    expect(period(billing, "2026-10-19")).toMatchObject({
      closingDebt: "1000",
      credits: "1000",
      remaining: "0",
      onTimeRemaining: "0",
      status: "paid",
      creditsBreakdown: { transfers: "1000" }
    });
    expect(period(billing, "2026-11-18")).toMatchObject({
      closingDebt: "1500",
      credits: "1000",
      remaining: "500",
      onTimeRemaining: "500",
      status: "partially_paid"
    });
  });

  it("does not count the same entry twice inside one period", () => {
    const billing = run([...ledger, credit("2026-11-19", 400), credit("2026-11-20", 600)], "2026-11-27");
    expect(period(billing, "2026-10-19")).toMatchObject({ credits: "1000", creditsBreakdown: { transfers: "1000" } });
  });

  it("leaves a payment after the extended due date out of the earlier period and marks it overdue", () => {
    const billing = run([...ledger, credit("2026-11-26", 1000)], "2026-11-27");
    expect(period(billing, "2026-10-19")).toMatchObject({ credits: "0", remaining: "1000", status: "overdue" });
    expect(period(billing, "2026-11-18")).toMatchObject({ credits: "1000", remaining: "500" });
  });

  describe("exact Mexico City day boundaries between the next closing and the due date", () => {
    const paidAt = (instant: string) => run([...ledger, { date: new Date(instant), delta: D(1000), role: "credit", creditKind: "transfer" }], "2026-11-27");

    it("counts the first instant after the next closing toward the earlier statement and the next one", () => {
      const billing = paidAt("2026-11-19T06:00:00Z");
      expect(period(billing, "2026-10-19")).toMatchObject({ closingDebt: "1000", credits: "1000", remaining: "0", onTimeRemaining: "0", status: "paid" });
      expect(period(billing, "2026-11-18")).toMatchObject({ closingDebt: "1500", credits: "1000", remaining: "500", onTimeRemaining: "500", status: "partially_paid" });
    });

    it("counts the last instant inside the next period toward the earlier statement and nets it into the next closing debt", () => {
      const billing = paidAt("2026-11-19T05:59:59Z");
      expect(period(billing, "2026-10-19")).toMatchObject({ closingDebt: "1000", credits: "1000", remaining: "0", onTimeRemaining: "0", status: "paid" });
      expect(period(billing, "2026-11-18")).toMatchObject({ closingDebt: "500", credits: "0", remaining: "500", onTimeRemaining: "500", status: "pending" });
    });

    it("counts the last instant of the due day as on time", () => {
      const billing = paidAt("2026-11-26T05:59:59Z");
      expect(period(billing, "2026-10-19")).toMatchObject({ closingDebt: "1000", credits: "1000", remaining: "0", onTimeRemaining: "0", status: "paid" });
      expect(period(billing, "2026-11-18")).toMatchObject({ closingDebt: "1500", credits: "1000", remaining: "500", onTimeRemaining: "500", status: "partially_paid" });
    });

    it("leaves the first instant after the due day out of the earlier statement and marks it overdue", () => {
      const billing = paidAt("2026-11-26T06:00:00Z");
      expect(period(billing, "2026-10-19")).toMatchObject({ closingDebt: "1000", credits: "0", remaining: "1000", onTimeRemaining: "1000", status: "overdue" });
      expect(period(billing, "2026-11-18")).toMatchObject({ closingDebt: "1500", credits: "1000", remaining: "500", onTimeRemaining: "500", status: "partially_paid" });
    });
  });

  it("keeps the next-closing window when the due date is earlier", () => {
    const early = new Map([[key("2026-10"), { closingDate: ymd("2026-10-19"), dueDate: ymd("2026-11-10") }]]);
    const billing = run([...ledger, credit("2026-11-15", 1000)], "2026-11-27", early);
    expect(period(billing, "2026-10-19")).toMatchObject({ credits: "1000", onTimeRemaining: "1000", remaining: "0", status: "paid_late" });
  });
});

describe("confirmed statement amount", () => {
  const NOV = 2026 * 12 + 10;
  const DEC = NOV + 1;
  const NOW = "2026-12-05";
  const base = [charge("2026-11-10", 15000), charge("2026-11-25", 3000)];
  const paid = (amount: number) => credit("2026-11-30", amount);

  function confirmed(
    entries: CardEntry[],
    amounts: Array<[number, Prisma.Decimal.Value]>,
    now = NOW,
    over: Partial<CardBillingAccount> = {}
  ) {
    const overrides = new Map(amounts.map(([index, value]) => [index, { statementAmount: D(value) }]));
    return buildCardBilling({ account: account(over), entries, now: at(now), page: 1, overrides });
  }

  // entries, entered amount, remaining, current period, total debt, carried
  it.each<[string, CardEntry[], number | null, string, string, string, string | null]>([
    ["owner case", base, 10000, "10000", "8000", "18000", "5000"],
    ["partial payment", [...base, paid(4000)], 10000, "6000", "8000", "14000", "5000"],
    ["overpayment", [...base, paid(12000)], 10000, "0", "6000", "6000", "5000"],
    ["bank higher than calculated", base, 17000, "17000", "1000", "18000", "-2000"],
    ["bank higher than total debt", base, 20000, "20000", "-2000", "18000", "-5000"],
    ["zero", base, 0, "0", "18000", "18000", "15000"],
    ["last of repeated edits", base, 9000, "9000", "9000", "18000", "6000"],
    ["reset", base, null, "15000", "3000", "18000", null],
    ["backdated purchase", [...base, charge("2026-11-15", 500)], 10000, "10000", "8500", "18500", "5500"],
    ["deleted purchase", [charge("2026-11-10", 13000), charge("2026-11-25", 3000)], 10000, "10000", "6000", "16000", "3000"]
  ])("worked example: %s", (_name, entries, amount, remaining, currentPeriod, total, carried) => {
    const billing = confirmed(entries, amount === null ? [] : [[NOV, amount]]);
    expect(billing.metrics.debt).toBe(total);
    expect(billing.current).toMatchObject({
      remaining,
      currentPeriodAmount: currentPeriod,
      carriedForward: carried,
      statementAmount: amount === null ? null : String(amount),
      closingDebt: period(billing, "2026-11-20").closingDebt
    });
    expect(period(billing, "2026-11-20").carriedForward).toBe(carried);
    expect(D(billing.current!.remaining).plus(billing.current!.currentPeriodAmount).toFixed()).toBe(D(billing.metrics.balance).negated().toFixed());
  });

  it("changes nothing but the obligation: metrics, closing debt, credits and interest stay calculated", () => {
    const plain = build([...base, paid(4000)], NOW);
    const billing = confirmed([...base, paid(4000)], [[NOV, 10000]]);
    expect(billing.metrics).toEqual(plain.metrics);
    const before = period(plain, "2026-11-20");
    const after = period(billing, "2026-11-20");
    expect(after).toMatchObject({
      closingDebt: "15000",
      credits: before.credits,
      creditsBreakdown: before.creditsBreakdown,
      confirmedInterest: before.confirmedInterest,
      statementAmount: "10000",
      remaining: "6000",
      onTimeRemaining: "6000"
    });
    expect(after.estimate.avoidAmount).toBe("6000");
    expect(confirmed([...base, paid(4000)], [])).toEqual(plain);
  });

  describe("two consecutive periods", () => {
    const later = [charge("2026-12-25", 1000)];
    const LATE_NOW = "2027-01-05";

    it("follows each period's own amount when the first is paid", () => {
      const entries = [...base, paid(10000), ...later];
      const billing = confirmed(entries, [[NOV, 10000], [DEC, 7000]], LATE_NOW);
      expect(billing.metrics.debt).toBe("9000");
      expect(billing.current).toMatchObject({ closingDebt: "8000", remaining: "7000", currentPeriodAmount: "2000", carriedForward: "1000" });
      expect(period(billing, "2026-11-20")).toMatchObject({ status: "paid", statementAmount: "10000", remaining: "0" });
      const reset = confirmed(entries, [[NOV, 10000]], LATE_NOW);
      expect(reset.current).toMatchObject({ remaining: "8000", currentPeriodAmount: "1000", statementAmount: null });
    });

    it("keeps the unpaid amount inside the next closing debt, as today", () => {
      const billing = confirmed([...base, ...later], [[NOV, 10000]], LATE_NOW);
      expect(period(billing, "2026-11-20")).toMatchObject({ status: "overdue", remaining: "10000" });
      expect(period(billing, "2026-12-20").closingDebt).toBe("18000");
      expect(billing.current).toMatchObject({ remaining: "18000", currentPeriodAmount: "1000" });
    });
  });

  it("counts a payment in the overlap of two windows once per period", () => {
    const entries = [charge("2026-11-10", 1000), charge("2026-12-01", 500), credit("2026-12-25", 600)];
    const overrides = new Map([[NOV, { statementAmount: D(800), dueDate: { y: 2026, m: 12, d: 28 } }]]);
    const billing = buildCardBilling({ account: account(), entries, now: at("2027-01-05"), page: 1, overrides });
    expect(period(billing, "2026-11-20")).toMatchObject({ credits: "600", remaining: "200" });
    expect(period(billing, "2026-12-20")).toMatchObject({ credits: "600", remaining: "900" });
  });

  it("reports paid_late and overdue against the confirmed amount", () => {
    const late = [charge("2026-11-10", 15000), credit("2026-12-15", 10000)];
    const due10th = (amount: number) => period(confirmed(late, [[NOV, amount]], "2026-12-18", { paymentDueValue: 10 }), "2026-11-20");
    expect(due10th(10000).status).toBe("paid_late");
    expect(due10th(12000)).toMatchObject({ status: "overdue", remaining: "2000" });
  });

  it("returns but does not apply an amount stored for a month that is open again", () => {
    const moved = { statementClosingDay: 27 };
    const reopened = confirmed(base, [[NOV, 10000]], "2026-11-23", moved);
    const plain = build(base, "2026-11-23", moved);
    expect(reopened.periods[0]).toEqual({ ...plain.periods[0], statementAmount: "10000" });
    expect(reopened.current).toEqual(plain.current);
    expect(reopened.periods.slice(1)).toEqual(plain.periods.slice(1));
  });

  it("keeps listing a month with a stored amount that precedes the first transaction", () => {
    const billing = confirmed([], [[2026 * 12 + 5, 100]]);
    expect(billing.periods.at(-1)).toMatchObject({ key: "2026-06", statementAmount: "100", remaining: "100" });
    expect(billing.totalPeriods).toBe(7);
  });

  it("keeps the amount on its statement month when the closing day changes", () => {
    const billing = confirmed(base, [[NOV, 10000]], NOW, { statementClosingDay: 27 });
    expect(period(billing, "2026-11-27")).toMatchObject({ key: "2026-11", closingDebt: "18000", statementAmount: "10000", carriedForward: "8000" });
  });

  it("shows a negative current-period amount for a credit balance", () => {
    const billing = confirmed([credit("2026-11-30", 500)], [[NOV, 0]]);
    expect(billing.current).toMatchObject({ remaining: "0", currentPeriodAmount: "-500" });
  });

  it("stays exact in JPY and with 18 decimals", () => {
    const jpy = confirmed(base, [[NOV, "10001"]], NOW, { currency: "JPY" });
    expect(jpy.current).toMatchObject({ remaining: "10001", currentPeriodAmount: "7999", carriedForward: "4999" });
    const entry: CardEntry = { date: at("2026-11-10"), delta: D("-1.000000000000000003"), role: "charge" };
    const fine = confirmed([entry], [[NOV, "0.000000000000000001"]], NOW, { currency: "BTC" });
    expect(fine.current).toMatchObject({
      remaining: "0.000000000000000001",
      currentPeriodAmount: "1.000000000000000002",
      carriedForward: "1.000000000000000002"
    });
  });
});
