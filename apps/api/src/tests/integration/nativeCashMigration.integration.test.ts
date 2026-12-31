import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startTestDatabase, stopTestDatabase } from "../helpers/testDatabase.js";

// The test database is built by deploying every migration, so this one has already run once over empty tables.
const statement = readFileSync(
  new URL("../../../../../database/prisma/migrations/20261231100000_native_investment_cash/migration.sql", import.meta.url),
  "utf8"
);

let prisma: (typeof import("../../db/prisma.js"))["prisma"];

beforeAll(async () => {
  await startTestDatabase();
  ({ prisma } = await import("../../db/prisma.js"));
}, 90_000);

afterAll(async () => {
  await prisma.$disconnect();
  await stopTestDatabase();
});

describe("native cash migration over existing rows", () => {
  it("turns own-currency cash into the opening balance, records what it replaced, and stops rather than guess", async () => {
    const userId = (await prisma.user.create({ data: { email: "cash-migration@example.test", name: "m", username: "cashmigration" } })).id;
    const account = async (type: "investment" | "crypto" | "checking", initialBalance: string) =>
      (await prisma.account.create({ data: { userId, name: type, type, currency: "USD", initialBalance } })).id;
    const fiat = (accountId: string, code: string, quantity: string) =>
      prisma.holding.create({ data: { userId, accountId, kind: "fiat", code, quantity } });

    const withCash = await account("investment", "0");
    await fiat(withCash, "USD", "250.5");
    await fiat(withCash, "EUR", "10");
    const ignored = await account("crypto", "900");
    const untouched = await account("investment", "0");
    const bank = await account("checking", "70");

    const openings = async () =>
      Object.fromEntries((await prisma.account.findMany()).map((row) => [row.id, row.initialBalance.toString()]));
    const before = await openings();

    // A transaction on a holding account stops the whole statement.
    const blocker = await prisma.transaction.create({
      data: { userId, accountId: untouched, name: "tx", type: "income", amount: "1", date: new Date() }
    });
    await expect(prisma.$executeRawUnsafe(statement)).rejects.toThrow(/native cash migration stopped: 1 /);
    expect(await openings()).toEqual(before);
    expect(await prisma.transactionCorrection.count()).toBe(0);
    await prisma.transaction.delete({ where: { id: blocker.id } });

    await prisma.$executeRawUnsafe(statement);

    expect(await openings()).toEqual({ [withCash]: "250.5", [ignored]: "0", [untouched]: "0", [bank]: "70" });
    expect((await prisma.holding.findMany()).map((holding) => holding.code)).toEqual(["EUR"]);
    const history = await prisma.transactionCorrection.findMany({ orderBy: { transactionId: "asc" } });
    expect(history.map((row) => row.transactionId).sort()).toEqual([withCash, ignored].sort());
    const of = (id: string) => history.find((row) => row.transactionId === id);
    expect(of(withCash)).toMatchObject({
      previous: { initialBalance: "0", cashHolding: { code: "USD" } },
      corrected: { initialBalance: "250.5", reason: "cash_migration" }
    });
    expect(of(ignored)).toMatchObject({ previous: { initialBalance: "900", cashHolding: null }, corrected: { initialBalance: "0" } });
  }, 60_000);
});
