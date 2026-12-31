import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";
import { archiveAccount, restoreAccount, updateAccount } from "../update.service.js";

describe("updateAccount", () => {
  it("updates the account owned by the user", async () => {
    prismaMock.account.findFirst.mockResolvedValue({ id: "acc-1" } as never);
    prismaMock.account.update.mockResolvedValue({} as never);

    await updateAccount("user-1", "acc-1", { name: "Renamed" });

    expect(prismaMock.account.update).toHaveBeenCalledWith({
      where: { id: "acc-1" },
      data: { name: "Renamed" }
    });
  });

  it("throws a 404 when the account isn't owned by the user", async () => {
    prismaMock.account.findFirst.mockResolvedValue(null);

    await expect(
      updateAccount("user-1", "not-mine", { name: "Renamed" })
    ).rejects.toThrow("Account not found");
  });
});

describe("updateAccount currency lock", () => {
  it("rejects a currency change while a transaction references the account, naming currency", async () => {
    prismaMock.account.findFirst.mockResolvedValue({ id: "acc-1", currency: "USD" } as never);
    prismaMock.transaction.findFirst.mockResolvedValue({ id: "txn-1" } as never);

    await expect(updateAccount("user-1", "acc-1", { currency: "MXN" })).rejects.toMatchObject({
      statusCode: 400,
      details: { issues: { fieldErrors: { currency: [expect.any(String)] } } }
    });
    expect(prismaMock.transaction.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { OR: [{ accountId: "acc-1" }, { transferToAccountId: "acc-1" }] }
      })
    );
    expect(prismaMock.account.update).not.toHaveBeenCalled();
  });

  it("allows a currency change on an unused account", async () => {
    prismaMock.account.findFirst.mockResolvedValue({ id: "acc-1", currency: "USD" } as never);
    prismaMock.transaction.findFirst.mockResolvedValue(null);
    prismaMock.account.update.mockResolvedValue({} as never);

    await updateAccount("user-1", "acc-1", { currency: "MXN" });

    expect(prismaMock.account.update).toHaveBeenCalled();
  });

  it("does not check transactions when the currency is unchanged", async () => {
    prismaMock.account.findFirst.mockResolvedValue({ id: "acc-1", currency: "USD" } as never);
    prismaMock.account.update.mockResolvedValue({} as never);

    await updateAccount("user-1", "acc-1", { currency: "USD" });

    expect(prismaMock.transaction.findFirst).not.toHaveBeenCalled();
  });
});

describe("archiveAccount", () => {
  it("marks the account archived with a timestamp", async () => {
    prismaMock.account.findFirst.mockResolvedValue({ id: "acc-1" } as never);
    prismaMock.account.update.mockResolvedValue({} as never);

    await archiveAccount("user-1", "acc-1");

    expect(prismaMock.account.update).toHaveBeenCalledWith({
      where: { id: "acc-1" },
      data: { isArchived: true, archivedAt: expect.any(Date) }
    });
  });

  it("throws a 404 when the account isn't owned by the user", async () => {
    prismaMock.account.findFirst.mockResolvedValue(null);
    await expect(archiveAccount("user-1", "not-mine")).rejects.toThrow(
      "Account not found"
    );
  });
});

describe("restoreAccount", () => {
  it("clears the archived flag and timestamp", async () => {
    prismaMock.account.findFirst.mockResolvedValue({ id: "acc-1" } as never);
    prismaMock.account.update.mockResolvedValue({} as never);

    await restoreAccount("user-1", "acc-1");

    expect(prismaMock.account.update).toHaveBeenCalledWith({
      where: { id: "acc-1" },
      data: { isArchived: false, archivedAt: null }
    });
  });
});

describe("updateAccount credit-card rules", () => {
  const card = {
    id: "acc-1",
    type: "credit_card",
    currency: "MXN",
    creditLimit: null,
    statementClosingDay: 20,
    paymentDueRule: "day_of_next_month",
    paymentDueValue: 20,
    billingTimeZone: "America/Mexico_City",
    annualInterestRate: null
  };

  it("rejects a card-only field on a stored non-card account, naming the field", async () => {
    prismaMock.account.findFirst.mockResolvedValue({ id: "acc-1", type: "checking", currency: "USD" } as never);

    await expect(updateAccount("user-1", "acc-1", { creditLimit: "1000" })).rejects.toMatchObject({
      statusCode: 400,
      details: { issues: { fieldErrors: { creditLimit: [expect.any(String)] } } }
    });
    expect(prismaMock.account.update).not.toHaveBeenCalled();
  });

  it("accepts card fields on a stored card account", async () => {
    prismaMock.account.findFirst.mockResolvedValue(card as never);
    prismaMock.account.update.mockResolvedValue({} as never);

    await updateAccount("user-1", "acc-1", { creditLimit: "30000" });

    expect(prismaMock.account.update).toHaveBeenCalledWith({
      where: { id: "acc-1" },
      data: { creditLimit: "30000" }
    });
  });

  it("rejects a due value past the stored closing day, naming paymentDueValue", async () => {
    prismaMock.account.findFirst.mockResolvedValue(card as never);

    await expect(updateAccount("user-1", "acc-1", { paymentDueValue: 25 })).rejects.toMatchObject({
      statusCode: 400,
      details: { issues: { fieldErrors: { paymentDueValue: [expect.any(String)] } } }
    });
  });

  it("clears the six card fields when the type leaves credit_card", async () => {
    prismaMock.account.findFirst.mockResolvedValue(card as never);
    prismaMock.account.update.mockResolvedValue({} as never);

    await updateAccount("user-1", "acc-1", { type: "checking" });

    expect(prismaMock.account.update).toHaveBeenCalledWith({
      where: { id: "acc-1" },
      data: {
        type: "checking",
        acceptsCrypto: false,
        creditLimit: null,
        statementClosingDay: null,
        paymentDueRule: null,
        paymentDueValue: null,
        billingTimeZone: null,
        annualInterestRate: null
      }
    });
  });

  it("rejects card fields sent together with a non-card type change", async () => {
    prismaMock.account.findFirst.mockResolvedValue(card as never);

    await expect(
      updateAccount("user-1", "acc-1", { type: "checking", creditLimit: "5" })
    ).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe("updateAccount type-change guard", () => {
  it("rejects moving an account with holdings to a type that cannot hold them, naming type", async () => {
    prismaMock.account.findFirst.mockResolvedValue({ id: "acc-1", type: "investment" } as never);
    prismaMock.holding.count.mockResolvedValue(2);

    await expect(updateAccount("user-1", "acc-1", { type: "savings" })).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringContaining("Remove the account's holdings"),
      details: { issues: { fieldErrors: { type: [expect.any(String)] } } }
    });
    expect(prismaMock.holding.count).toHaveBeenCalledWith({ where: { accountId: "acc-1", userId: "user-1" } });
    expect(prismaMock.account.update).not.toHaveBeenCalled();
  });

  it("allows the change without holdings, and between eligible types with holdings", async () => {
    prismaMock.account.findFirst.mockResolvedValue({ id: "acc-1", type: "investment" } as never);
    prismaMock.account.update.mockResolvedValue({} as never);
    prismaMock.holding.count.mockResolvedValue(0);
    await updateAccount("user-1", "acc-1", { type: "savings" });

    prismaMock.holding.count.mockResolvedValue(0);
    await updateAccount("user-1", "acc-1", { type: "crypto" });
    expect(prismaMock.account.update).toHaveBeenCalledTimes(2);
  });
});

 describe("holding account type transitions", () => {
  it("rejects investment to crypto with cash, and allows crypto to investment", async () => {
    prismaMock.account.findFirst.mockResolvedValue({ id: "acc-1", type: "investment" } as never);
    prismaMock.holding.count.mockResolvedValue(1);
    await expect(updateAccount("user-1", "acc-1", { type: "crypto" })).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.holding.count).toHaveBeenCalledWith({ where: { accountId: "acc-1", userId: "user-1", kind: { in: ["stock", "etf", "other"] } } });
    expect(prismaMock.account.update).not.toHaveBeenCalled();
    prismaMock.account.findFirst.mockResolvedValue({ id: "acc-1", type: "crypto" } as never);
    await updateAccount("user-1", "acc-1", { type: "investment" });
    expect(prismaMock.account.update).toHaveBeenCalledTimes(1);
  });
});

describe("updateAccount type change isolation", () => {
  it("runs the holdings check and the write in one Serializable transaction", async () => {
    prismaMock.account.findFirst.mockResolvedValue({ id: "acc-1", type: "investment" } as never);
    prismaMock.account.update.mockResolvedValue({} as never);
    prismaMock.holding.count.mockResolvedValue(0);

    await updateAccount("user-1", "acc-1", { type: "savings" });

    expect(prismaMock.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable
    });
  });

  it("answers 409 when the transaction loses a serialization race", async () => {
    prismaMock.account.findFirst.mockResolvedValue({ id: "acc-1", type: "investment" } as never);
    prismaMock.$transaction.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("conflict", { code: "P2034", clientVersion: "test" })
    );

    await expect(updateAccount("user-1", "acc-1", { type: "savings" })).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe("updateAccount with billing period overrides", () => {
  const card = {
    id: "acc-1",
    type: "credit_card",
    currency: "MXN",
    creditLimit: null,
    statementClosingDay: 20,
    paymentDueRule: "day_of_next_month",
    paymentDueValue: 20,
    billingTimeZone: "America/Mexico_City",
    annualInterestRate: null
  };
  const november = 2026 * 12 + 10;
  const override = (monthIndex: number, closingDate: string) => ({
    accountId: "acc-1",
    monthIndex,
    closingDate: new Date(`${closingDate}T00:00:00Z`),
    dueDate: null
  });

  it("rejects a default change that would invalidate an override, naming the period, and leaves the account unchanged", async () => {
    prismaMock.account.findFirst.mockResolvedValue(card as never);
    prismaMock.creditCardPeriodOverride.findMany.mockResolvedValue([override(november, "2026-10-25")] as never);

    await expect(updateAccount("user-1", "acc-1", { statementClosingDay: 28 })).rejects.toMatchObject({
      statusCode: 400,
      message: expect.stringMatching(/^Period 2026-1\d: .*Reset the period/)
    });
    expect(prismaMock.account.update).not.toHaveBeenCalled();
    expect(prismaMock.creditCardPeriodOverride.findMany).toHaveBeenCalledWith({
      where: { userId: "user-1", accountId: { in: ["acc-1"] } }
    });
  });

  it("allows a default change that keeps every override consistent", async () => {
    prismaMock.account.findFirst.mockResolvedValue(card as never);
    prismaMock.creditCardPeriodOverride.findMany.mockResolvedValue([override(november, "2026-11-23")] as never);
    prismaMock.account.update.mockResolvedValue({} as never);

    await updateAccount("user-1", "acc-1", { statementClosingDay: 22 });

    expect(prismaMock.account.update).toHaveBeenCalledWith({ where: { id: "acc-1" }, data: { statementClosingDay: 22 } });
    expect(prismaMock.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable
    });
  });

  it("maps a serialization failure on a cycle change to a 409", async () => {
    prismaMock.account.findFirst.mockResolvedValue(card as never);
    prismaMock.$transaction.mockRejectedValueOnce(
      new Prisma.PrismaClientKnownRequestError("conflict", { code: "P2034", clientVersion: "x" })
    );

    await expect(updateAccount("user-1", "acc-1", { statementClosingDay: 22 })).rejects.toMatchObject({ statusCode: 409 });
  });

  it("does not look up overrides for a change that leaves the billing cycle alone", async () => {
    prismaMock.account.findFirst.mockResolvedValue(card as never);
    prismaMock.account.update.mockResolvedValue({} as never);

    await updateAccount("user-1", "acc-1", { name: "Renamed", creditLimit: "1000" });

    expect(prismaMock.creditCardPeriodOverride.findMany).not.toHaveBeenCalled();
  });

  it("deletes the card's overrides together with clearing the card fields when the type changes", async () => {
    prismaMock.account.findFirst.mockResolvedValue(card as never);
    prismaMock.account.update.mockResolvedValue({ id: "acc-1" } as never);
    prismaMock.creditCardPeriodOverride.deleteMany.mockResolvedValue({ count: 1 } as never);

    const updated = await updateAccount("user-1", "acc-1", { type: "savings" });

    expect(prismaMock.creditCardPeriodOverride.deleteMany).toHaveBeenCalledWith({ where: { accountId: "acc-1", userId: "user-1" } });
    expect(prismaMock.account.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ type: "savings", statementClosingDay: null }) })
    );
    expect(updated).toEqual({ id: "acc-1" });
  });
});

describe("updateAccount currency lock for a confirmed statement amount", () => {
  const card = { id: "card-1", userId: "user-1", type: "credit_card", currency: "MXN" };

  beforeEach(() => {
    prismaMock.account.findFirst.mockResolvedValue(card as never);
    prismaMock.transaction.findFirst.mockResolvedValue(null);
  });

  it("rejects a currency change while an amount is stored, naming currency", async () => {
    prismaMock.creditCardPeriodOverride.findFirst.mockResolvedValue({ id: "o-1" } as never);
    await expect(updateAccount("user-1", "card-1", { currency: "USD" })).rejects.toMatchObject({
      statusCode: 400,
      details: { issues: { fieldErrors: { currency: [expect.any(String)] } } }
    });
    expect(prismaMock.creditCardPeriodOverride.findFirst).toHaveBeenCalledWith({
      where: { accountId: "card-1", userId: "user-1", statementAmount: { not: null } },
      select: { id: true }
    });
    expect(prismaMock.account.update).not.toHaveBeenCalled();
  });

  it("allows it when the account also stops being a card, which deletes the amount", async () => {
    prismaMock.creditCardPeriodOverride.findFirst.mockResolvedValue({ id: "o-1" } as never);
    await updateAccount("user-1", "card-1", { currency: "USD", type: "checking" });
    expect(prismaMock.creditCardPeriodOverride.deleteMany).toHaveBeenCalledWith({ where: { accountId: "card-1", userId: "user-1" } });
    expect(prismaMock.account.update).toHaveBeenCalled();
  });

  it("allows it when none is stored", async () => {
    prismaMock.creditCardPeriodOverride.findFirst.mockResolvedValue(null);
    await updateAccount("user-1", "card-1", { currency: "USD" });
    expect(prismaMock.account.update).toHaveBeenCalled();
  });
});

describe("updateAccount savings goal", () => {
  const stored = {
    id: "acc-1",
    type: "savings",
    currency: "MXN",
    goalAmount: new Prisma.Decimal("1000"),
    goalDate: new Date("2027-01-31T00:00:00Z")
  };
  const written = () => prismaMock.account.update.mock.calls[0]![0].data as Record<string, unknown>;

  beforeEach(() => {
    prismaMock.account.findFirst.mockResolvedValue(stored as never);
    prismaMock.transaction.findFirst.mockResolvedValue(null);
  });

  it("stores the date as a calendar date", async () => {
    await updateAccount("user-1", "acc-1", { goalAmount: "500", goalDate: "2027-06-30" });
    expect(written()).toEqual({ goalAmount: "500", goalDate: new Date("2027-06-30T00:00:00Z") });
  });

  it("clears the date together with the amount", async () => {
    await updateAccount("user-1", "acc-1", { goalAmount: null });
    expect(written()).toEqual({ goalAmount: null, goalDate: null });
  });

  it("clears the goal on a currency change, unless the same request states a new amount", async () => {
    await updateAccount("user-1", "acc-1", { currency: "USD" });
    expect(written()).toEqual({ currency: "USD", goalAmount: null, goalDate: null });

    prismaMock.account.update.mockClear();
    await updateAccount("user-1", "acc-1", { currency: "USD", goalAmount: "60" });
    expect(written()).toEqual({ currency: "USD", goalAmount: "60" });
  });

  it("clears the goal when the account becomes a credit card", async () => {
    await updateAccount("user-1", "acc-1", { type: "credit_card" });
    expect(written()).toMatchObject({ goalAmount: null, goalDate: null });
  });

  it.each([
    ["a date without an amount", { goalAmount: null, goalDate: "2027-01-01" }, "goalDate"],
    ["a goal on a card", { type: "credit_card" as const, goalAmount: "10" }, "goalAmount"],
    ["more decimals than the currency has", { goalAmount: "1.001" }, "goalAmount"]
  ])("rejects %s, naming the field", async (_label, body, field) => {
    await expect(updateAccount("user-1", "acc-1", body)).rejects.toMatchObject({
      statusCode: 400,
      details: { issues: { fieldErrors: { [field]: [expect.any(String)] } } }
    });
    expect(prismaMock.account.update).not.toHaveBeenCalled();
  });

  it("explains a date sent with a currency change but no new amount", async () => {
    await expect(updateAccount("user-1", "acc-1", { currency: "USD", goalDate: "2027-06-30" })).rejects.toMatchObject({
      statusCode: 400,
      message: "Changing the currency removes the savings goal: enter a new target amount to keep a target date"
    });
  });

  it("leaves the goal alone on an unrelated edit", async () => {
    await updateAccount("user-1", "acc-1", { name: "Trip" });
    expect(written()).toEqual({ name: "Trip" });
  });
});

describe("updateAccount acceptsCrypto", () => {
  const investment = { id: "acc-1", type: "investment", acceptsCrypto: true, currency: "USD" };
  const wallet = { id: "acc-1", type: "crypto", acceptsCrypto: false, currency: "USD" };
  const written = () => (prismaMock.account.update.mock.calls[0]![0] as { data: Record<string, unknown> }).data;

  it("rejects true unless the resulting type is investment, naming acceptsCrypto", async () => {
    prismaMock.account.findFirst.mockResolvedValue({ ...investment, type: "checking", acceptsCrypto: false } as never);
    await expect(updateAccount("user-1", "acc-1", { acceptsCrypto: true })).rejects.toMatchObject({
      statusCode: 400,
      details: { issues: { fieldErrors: { acceptsCrypto: [expect.any(String)] } } }
    });
    expect(prismaMock.account.update).not.toHaveBeenCalled();
  });

  it("refuses to turn it off while crypto is held, in one Serializable transaction", async () => {
    prismaMock.account.findFirst.mockResolvedValue(investment as never);
    prismaMock.holding.count.mockResolvedValue(1);
    await expect(updateAccount("user-1", "acc-1", { acceptsCrypto: false })).rejects.toMatchObject({
      statusCode: 400,
      details: { issues: { fieldErrors: { acceptsCrypto: [expect.any(String)] } } }
    });
    expect(prismaMock.holding.count).toHaveBeenCalledWith({
      where: { accountId: "acc-1", userId: "user-1", kind: { in: ["crypto"] } }
    });
    expect(prismaMock.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable
    });
    expect(prismaMock.account.update).not.toHaveBeenCalled();
  });

  it("resets it when the account leaves investment", async () => {
    prismaMock.account.findFirst.mockResolvedValue(investment as never);
    prismaMock.holding.count.mockResolvedValue(0);
    await updateAccount("user-1", "acc-1", { type: "crypto" });
    expect(written()).toMatchObject({ type: "crypto", acceptsCrypto: false });
  });

  it("turns it on from crypto to investment unless the request says false", async () => {
    prismaMock.account.findFirst.mockResolvedValue(wallet as never);
    prismaMock.holding.count.mockResolvedValue(0);
    await updateAccount("user-1", "acc-1", { type: "investment" });
    expect(written()).toMatchObject({ acceptsCrypto: true });
    prismaMock.account.update.mockClear();
    await updateAccount("user-1", "acc-1", { type: "investment", acceptsCrypto: false });
    expect(written()).toMatchObject({ acceptsCrypto: false });
    prismaMock.holding.count.mockResolvedValue(1);
    await expect(updateAccount("user-1", "acc-1", { type: "investment", acceptsCrypto: false })).rejects.toMatchObject({
      details: { issues: { fieldErrors: { acceptsCrypto: [expect.any(String)] } } }
    });
  });
});
