import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";
import { loadOpeningBalanceChanges, openingBalanceOf } from "../openingBalance.service.js";

const d = (value: string) => new Prisma.Decimal(value);
const at = (day: number) => new Date(Date.UTC(2026, 0, day));

describe("openingBalance service", () => {
  it("takes the contained imports out of the stored balance", () => {
    const imports = [{ transactionId: "t1", importedAt: at(2), delta: d("-50") }];
    expect(openingBalanceOf(d("1000"), imports).toFixed()).toBe("1050");
  });

  it("orders stored changes and imports with the value before and after each", async () => {
    prismaMock.transactionCorrection.findMany.mockResolvedValue([
      { transactionId: "a", createdAt: at(1), previous: { initialBalance: "200" }, corrected: { initialBalance: "720", reason: "bank_link" } },
      { transactionId: "a", createdAt: at(3), previous: { initialBalance: "720" }, corrected: { initialBalance: "730", reason: "manual_edit" } }
    ] as never);
    const imports = new Map([["a", [
      { transactionId: "t1", importedAt: at(2), delta: d("-50") },
      { transactionId: "t2", importedAt: at(2), delta: d("-30") }
    ]]]);

    const changes = (await loadOpeningBalanceChanges("user-1", [{ id: "a", initialBalance: d("730") }], imports)).get("a")!;

    expect(changes.map(({ reason, before, after, transactionIds }) => [reason, before, after, transactionIds])).toEqual([
      ["bank_link", "200", "720", []],
      ["historical_import", "720", "800", ["t1", "t2"]],
      ["manual_edit", "800", "810", []]
    ]);
    expect(prismaMock.transactionCorrection.findMany).toHaveBeenCalledWith({
      where: { userId: "user-1", transactionId: { in: ["a"] } },
      orderBy: { createdAt: "asc" }
    });
  });
});
