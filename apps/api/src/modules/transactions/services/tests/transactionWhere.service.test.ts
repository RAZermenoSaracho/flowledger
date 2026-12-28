import { describe, expect, it } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

const { listTransactions } = await import("../read.service.js");

describe("listTransactions — bare date conditions", () => {
  it("filters a bare `date <=` by the whole local day in the profile zone", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ timeZone: "America/Mexico_City" } as never);
    prismaMock.transaction.findMany.mockResolvedValue([]);
    prismaMock.transaction.count.mockResolvedValue(0);

    await listTransactions("user-1", JSON.stringify({ where: { field: "date", op: "<=", value: "2026-11-05" } }));

    const call = prismaMock.transaction.findMany.mock.calls[0]?.[0] as { where: unknown };
    expect(JSON.stringify(call.where)).toContain("2026-11-06T06:00:00.000Z");
  });
});

describe("listTransactions — 'classification' virtual field", () => {
  it("rewrites 'complete' into requiring account+category (or both transfer accounts)", async () => {
    prismaMock.transaction.findMany.mockResolvedValue([]);
    prismaMock.transaction.count.mockResolvedValue(0);

    await listTransactions(
      "user-1",
      JSON.stringify({
        where: { field: "classification", op: "=", value: "complete" }
      })
    );

    const call = prismaMock.transaction.findMany.mock.calls[0]?.[0] as {
      where: unknown;
    };
    expect(JSON.stringify(call.where)).toContain("accountId");
  });

  it("rewrites 'needsClassification' the same way", async () => {
    prismaMock.transaction.findMany.mockResolvedValue([]);
    prismaMock.transaction.count.mockResolvedValue(0);

    await listTransactions(
      "user-1",
      JSON.stringify({
        where: { field: "classification", op: "=", value: "needsClassification" }
      })
    );

    const call = prismaMock.transaction.findMany.mock.calls[0]?.[0] as {
      where: unknown;
    };
    expect(JSON.stringify(call.where)).toContain("accountId");
  });
});

describe("listTransactions — 'transactionFilterType' virtual field", () => {
  it("rewrites 'expenseOffset' into an expenseOffsetCategoryId isNotNull condition", async () => {
    prismaMock.transaction.findMany.mockResolvedValue([]);
    prismaMock.transaction.count.mockResolvedValue(0);

    await listTransactions(
      "user-1",
      JSON.stringify({
        where: { field: "transactionFilterType", op: "=", value: "expenseOffset" }
      })
    );

    const call = prismaMock.transaction.findMany.mock.calls[0]?.[0] as {
      where: unknown;
    };
    expect(JSON.stringify(call.where)).toContain("expenseOffsetCategoryId");
  });

  it("rewrites 'settlement' into an id-in condition resolved via a raw settlement lookup", async () => {
    prismaMock.transaction.findMany
      .mockResolvedValueOnce([{ id: "settle-1" }] as never) // settlement id lookup
      .mockResolvedValueOnce([] as never); // main query result
    prismaMock.transaction.count.mockResolvedValue(0);

    await listTransactions(
      "user-1",
      JSON.stringify({
        where: { field: "transactionFilterType", op: "=", value: "settlement" }
      })
    );

    expect(prismaMock.transaction.findMany).toHaveBeenCalledTimes(2);
  });
});
