import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { detectRecurringExpenses } from "../recurringExpenses.js";

const NOW = new Date("2026-11-20T12:00:00Z");

type Extra = { name?: string; currency?: string; category?: string | null };

function row(date: string, amount: number | string = 100, extra: Extra = {}) {
  return {
    name: extra.name ?? "Netflix",
    currency: extra.currency ?? "USD",
    category: extra.category ?? null,
    date: new Date(date.length === 10 ? `${date}T12:00:00Z` : date),
    amount: new Prisma.Decimal(amount)
  };
}

const monthly = (amount: number | string = 100, extra: Extra = {}) =>
  ["2026-09-05", "2026-10-05", "2026-11-05"].map((date) => row(date, amount, extra));

const detect = (rows: ReturnType<typeof row>[], timeZone = "UTC", now = NOW) =>
  detectRecurringExpenses(rows, timeZone, now).map((item) => ({ ...item, amount: item.amount.toFixed() }));

describe("detectRecurringExpenses", () => {
  it("lists three monthly charges with the latest name and category", () => {
    const rows = monthly(199);
    rows[2] = row("2026-11-05", 199, { name: "NETFLIX", category: "Streaming" });

    expect(detect(rows)).toEqual([
      { name: "NETFLIX", category: "Streaming", currency: "USD", amount: "199", occurrences: 3, lastDate: "2026-11-05" }
    ]);
  });

  it("needs three occurrences", () => {
    expect(detect(monthly().slice(1))).toEqual([]);
  });

  it.each([
    [24, 0],
    [25, 1],
    [35, 1],
    [36, 0]
  ])("accepts gaps from 25 to 35 days: %i days", (gap, expected) => {
    const last = Date.UTC(2026, 10, 10, 12);
    const rows = [2, 1, 0].map((n) => row(new Date(last - n * gap * 86_400_000).toISOString()));
    expect(detect(rows)).toHaveLength(expected);
  });

  it.each([
    ["110", 1],
    ["111.12", 0],
    ["91", 1],
    ["90.90", 0]
  ])("keeps amounts within 10%% of the latest charge: %s", (amount, expected) => {
    expect(detect([row("2026-09-05"), row("2026-10-05"), row("2026-11-05", amount)])).toHaveLength(expected);
  });

  it("keeps only the latest consecutive run after an irregular gap or a price change", () => {
    const rows = [row("2026-05-05"), row("2026-06-05", 60), row("2026-08-05", 100), ...monthly()];
    expect(detect(rows)).toMatchObject([{ amount: "100", occurrences: 4 }]);
    expect(detect([row("2026-06-05"), row("2026-07-05"), row("2026-08-05"), ...monthly(150)])).toMatchObject([
      { amount: "150", occurrences: 3 }
    ]);
  });

  it.each([
    ["increase", "105"],
    ["decrease", "95"]
  ])("shows the latest charge after a small price %s", (_change, latest) => {
    const rows = [row("2026-08-05"), row("2026-09-05"), row("2026-10-05", latest), row("2026-11-05", latest)];
    expect(detect(rows)).toMatchObject([{ amount: latest, occurrences: 4 }]);
  });

  it.each([
    ["increase", "150"],
    ["decrease", "60"]
  ])("lists a large price %s at the new price once it has three charges", (_change, latest) => {
    const rows = [row("2026-06-05"), row("2026-07-05"), row("2026-08-05"), ...monthly(latest)];
    expect(detect(rows)).toMatchObject([{ amount: latest, occurrences: 3 }]);
  });

  it("is not disturbed by a one-off charge of another size under the same name", () => {
    const rows = ["2026-06-05", "2026-07-05", "2026-08-05", "2026-09-05", "2026-10-05", "2026-11-05"].map((date) =>
      row(date, 10)
    );
    expect(detect([...rows, row("2026-10-20", 150)])).toMatchObject([{ amount: "10", occurrences: 6 }]);
  });

  it("ignores a duplicated charge on the same day", () => {
    expect(detect([...monthly(), ...monthly()])).toMatchObject([{ amount: "100", occurrences: 3 }]);
  });

  it("lists two subscriptions that share a name separately", () => {
    const rows = [
      ...monthly(10, { name: "Apple" }),
      ...["2026-09-12", "2026-10-12", "2026-11-12"].map((date) => row(date, 200, { name: "Apple" }))
    ];
    expect(detect(rows).map((item) => item.amount).sort()).toEqual(["10", "200"]);
  });

  it.each([
    ["2026-10-07", 1],
    ["2026-10-06", 1],
    ["2026-10-05", 0]
  ])("drops a series whose newest charge is older than 45 days: %s", (newest, expected) => {
    const last = Date.parse(`${newest}T12:00:00Z`);
    const rows = [2, 1, 0].map((n) => row(new Date(last - n * 30 * 86_400_000).toISOString()));
    expect(detect(rows)).toHaveLength(expected);
  });

  it("ignores charges dated after today", () => {
    expect(detect([...monthly().slice(1), row("2026-12-05")])).toEqual([]);
  });

  it("normalizes case and whitespace but keeps currencies apart", () => {
    const rows = [
      row("2026-09-05", 100, { name: "  gym   club " }),
      row("2026-10-05", 100, { name: "Gym Club" }),
      row("2026-11-05", 100, { name: "GYM CLUB" }),
      ...monthly(10, { name: "Cloud" }).slice(1),
      row("2026-09-05", 10, { name: "Cloud", currency: "EUR" })
    ];
    expect(detect(rows)).toMatchObject([{ name: "GYM CLUB", occurrences: 3 }]);
  });

  it("measures gaps in local calendar days", () => {
    // 25 local days apart in Mexico City (Oct 1 to Oct 26) but 24 by UTC date.
    const rows = [
      row("2026-09-06T18:00:00Z"),
      row("2026-10-02T02:00:00Z"),
      row("2026-10-26T18:00:00Z"),
      row("2026-11-20T06:30:00Z")
    ];
    expect(detect(rows.slice(0, 3), "America/Mexico_City", new Date("2026-11-01T12:00:00Z"))).toHaveLength(1);
    expect(detect(rows.slice(0, 3), "UTC", new Date("2026-11-01T12:00:00Z"))).toEqual([]);
    expect(detect(rows, "America/Mexico_City")).toMatchObject([{ lastDate: "2026-11-20", occurrences: 4 }]);
  });

  it("does not list weekly spending at one store as monthly", () => {
    const amounts = [80, 95, 120, 70, 105, 88, 132, 99];
    const rows = Array.from({ length: 52 }, (_, week) =>
      row(new Date(NOW.getTime() - week * 7 * 86_400_000).toISOString(), amounts[week % 8]!)
    );
    expect(detect(rows)).toEqual([]);
  });

  it.each([
    [6, 1],
    [7, 0]
  ])("needs the series to be a third of the same-name charges within its run: %i others", (others, expected) => {
    const rest = Array.from({ length: others }, (_, i) => row(`2026-09-${10 + i}`, 300 + i * 100));
    expect(detect([...monthly(), ...rest])).toHaveLength(expected);
  });

  it("lists three subscriptions that share a name", () => {
    const rows = [5, 10, 15].flatMap((day, i) =>
      ["09", "10", "11"].map((month) => row(`2026-${month}-${String(day).padStart(2, "0")}`, [10, 50, 200][i]!))
    );
    expect(detect(rows).map((item) => item.amount).sort()).toEqual(["10", "200", "50"]);
  });
});
