import { TRANSACTION_TYPES, type TransactionType } from "@flowledger/shared";
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import {
  calculateAccountBalance,
  calculateAccountContributions,
  calculateMonthlyCashflow,
  transactionBalanceDelta,
  withAccountBalances
} from "../transactionCalculations.js";

const amount = (value: number | string) => new Prisma.Decimal(value);

describe("transactionBalanceDelta", () => {
  const base = { accountId: "a", transferToAccountId: null, destinationAmount: null };

  it("adds income and subtracts expense and transfer-out using accountAmount", async () => {
    expect(transactionBalanceDelta({ ...base, type: "income", accountAmount: "10.5" }, "a")).toEqual(amount("10.5"));
    expect(transactionBalanceDelta({ ...base, type: "expense", accountAmount: "4" }, "a")).toEqual(amount(-4));
    expect(
      transactionBalanceDelta({ ...base, type: "transfer", transferToAccountId: "b", accountAmount: "7", destinationAmount: "6" }, "a")
    ).toEqual(amount(-7));
  });

  // Typed by every type, so adding one without deciding its effect on cash does not compile.
  const EFFECT: Record<TransactionType, number> = {
    income: 5,
    expense: -5,
    transfer: -5,
    buy: -5,
    sell: 5,
    swap: -5,
    asset_transfer: -5
  };

  it.each(TRANSACTION_TYPES)("decides what a %s does to its account's cash", (type) => {
    expect(transactionBalanceDelta({ ...base, type, accountAmount: "5" }, "a")).toEqual(amount(EFFECT[type]));
  });

  it("moves no cash for a swap without a fee, and refuses a type it does not know", () => {
    expect(transactionBalanceDelta({ ...base, type: "swap", accountAmount: null }, "a").isZero()).toBe(true);
    expect(() => transactionBalanceDelta({ ...base, type: "dividend" as TransactionType, accountAmount: "1" }, "a")).toThrow("Unknown transaction type");
  });

  it("adds destinationAmount for the transfer-in side", async () => {
    expect(
      transactionBalanceDelta({ ...base, type: "transfer", transferToAccountId: "b", accountAmount: "7", destinationAmount: "6" }, "b")
    ).toEqual(amount(6));
  });

  it("is zero for an unrelated account or a null accountAmount", async () => {
    expect(transactionBalanceDelta({ ...base, type: "income", accountAmount: "10" }, "z").isZero()).toBe(true);
    expect(transactionBalanceDelta({ ...base, type: "expense", accountAmount: null }, "a").isZero()).toBe(true);
  });
});

describe("calculateAccountBalance", () => {
  const accountTransactions = [
    {
      accountId: "checking",
      transferToAccountId: null,
      type: "income" as const,
      accountAmount: amount(1000)
    },
    {
      accountId: "checking",
      transferToAccountId: null,
      type: "expense" as const,
      accountAmount: amount(150)
    },
    {
      accountId: "checking",
      transferToAccountId: "savings",
      type: "transfer" as const,
      accountAmount: amount(200),
      destinationAmount: amount(200)
    },
    {
      accountId: "cash",
      transferToAccountId: "checking",
      type: "transfer" as const,
      accountAmount: amount(50),
      destinationAmount: amount(50)
    }
  ];

  it("adds income and subtracts expense/outgoing transfers for the matching account", async () => {
    expect(calculateAccountBalance("checking", accountTransactions).toFixed()).toBe("700");
  });

  it("adds an optional initialBalance", async () => {
    expect(
      calculateAccountBalance("checking", accountTransactions, amount(25)).toFixed()
    ).toBe("725");
  });

  it("credits the destination account for an incoming transfer", async () => {
    expect(calculateAccountBalance("savings", accountTransactions).toFixed()).toBe("200");
  });

  it("debits the source account for an outgoing transfer", async () => {
    expect(calculateAccountBalance("cash", accountTransactions).toFixed()).toBe("-50");
  });

  it("returns the initial balance alone for an account with no transactions", async () => {
    expect(
      calculateAccountBalance("unused", accountTransactions, amount(10)).toFixed()
    ).toBe("10");
  });

  it("accepts a decimal string amount", async () => {
    expect(
      calculateAccountBalance("checking", [
        { accountId: "checking", type: "income", accountAmount: "50.25" }
      ]).toFixed()
    ).toBe("50.25");
  });

  it("applies a USD to MXN transfer as 100 out of the source and 1712.50 into the destination", async () => {
    const transfer = [
      {
        accountId: "usd",
        transferToAccountId: "mxn",
        type: "transfer" as const,
        accountAmount: amount(100),
        destinationAmount: amount("1712.50")
      }
    ];

    expect(calculateAccountBalance("usd", transfer, 500).toFixed()).toBe("400");
    expect(calculateAccountBalance("mxn", transfer, 0).toFixed()).toBe("1712.5");
  });

  it("applies a USD expense on an MXN account by its accountAmount", async () => {
    expect(
      calculateAccountBalance(
        "mxn",
        [{ accountId: "mxn", type: "expense", accountAmount: amount("342.10") }],
        1000
      ).toFixed()
    ).toBe("657.9");
  });

  it("sums 18-decimal crypto amounts exactly", async () => {
    const sats = "0.000000000000000001";
    const rows = Array.from({ length: 3 }, () => ({
      accountId: "btc",
      type: "income" as const,
      accountAmount: sats
    }));

    expect(
      calculateAccountBalance("btc", rows, "1.234567890123456789").toFixed()
    ).toBe("1.234567890123456792");
  });

  it("does not subtract a transfer fee again: only the applied amounts move balances", async () => {
    const transfer = [
      {
        accountId: "usd",
        transferToAccountId: "mxn",
        type: "transfer" as const,
        accountAmount: amount(100),
        destinationAmount: amount(1666),
        feeAmount: amount(2),
        feeCurrency: "USD"
      }
    ];

    expect(calculateAccountBalance("usd", transfer, 100).toFixed()).toBe("0");
    expect(calculateAccountBalance("mxn", transfer).toFixed()).toBe("1666");
  });
});

describe("withAccountBalances", () => {
  it("attaches a Decimal currentBalance to each account", async () => {
    const accounts = [
      { id: "checking", initialBalance: amount(100) },
      { id: "savings" }
    ];
    const transactions = [
      { accountId: "checking", type: "income" as const, accountAmount: amount(50) }
    ];

    const result = withAccountBalances(accounts, transactions);

    expect(result.map((account) => account.currentBalance.toFixed())).toEqual(["150", "0"]);
  });
});

describe("calculateMonthlyCashflow", () => {
  it("aggregates income/expenses/offsets by month, excluding transfers", async () => {
    const cashflow = await calculateMonthlyCashflow([
      {
        date: new Date("2026-06-01T00:00:00.000Z"),
        type: "income",
        amount: amount(1000),
        categoryId: "salary"
      },
      {
        date: new Date("2026-06-02T00:00:00.000Z"),
        type: "expense",
        amount: amount(250),
        categoryId: "food"
      },
      {
        date: new Date("2026-06-03T00:00:00.000Z"),
        type: "income",
        amount: amount(25),
        categoryId: "settlement",
        expenseOffsetCategoryId: "food"
      },
      {
        date: new Date("2026-06-04T00:00:00.000Z"),
        type: "expense",
        amount: amount(25),
        categoryId: "settlement"
      },
      {
        date: new Date("2026-06-05T00:00:00.000Z"),
        type: "transfer",
        amount: amount(9999),
        categoryId: null,
        expenseOffsetCategoryId: null
      }
    ]);

    expect(cashflow).toEqual([
      {
        month: "2026-06",
        income: 1025,
        expenses: 275,
        grossExpenses: 275,
        expenseReimbursements: 25,
        netExpenses: 250,
        grossIncome: 1025,
        incomeOffsets: 25,
        netIncome: 1000,
        balance: 750
      }
    ]);
  });

  it("filters to a single category, still counting matching expense offsets", async () => {
    const foodCashflow = await calculateMonthlyCashflow(
      [
        {
          date: new Date("2026-06-02T00:00:00.000Z"),
          type: "expense",
          amount: amount(250),
          categoryId: "food"
        },
        {
          date: new Date("2026-06-03T00:00:00.000Z"),
          type: "income",
          amount: amount(25),
          categoryId: "settlement",
          expenseOffsetCategoryId: "food"
        },
        {
          date: new Date("2026-06-05T00:00:00.000Z"),
          type: "transfer",
          amount: amount(9999),
          categoryId: null,
          expenseOffsetCategoryId: null
        }
      ],
      { categoryId: "food" }
    );

    expect(foodCashflow).toEqual([
      {
        month: "2026-06",
        income: 0,
        expenses: 250,
        grossExpenses: 250,
        expenseReimbursements: 25,
        netExpenses: 225,
        grossIncome: 0,
        incomeOffsets: 0,
        netIncome: 0,
        balance: -250
      }
    ]);
  });

  it("filters to multiple categories via categoryIds", async () => {
    const multiCategoryCashflow = await calculateMonthlyCashflow(
      [
        {
          date: new Date("2026-06-01T00:00:00.000Z"),
          type: "income",
          amount: amount(1000),
          categoryId: "salary"
        },
        {
          date: new Date("2026-06-02T00:00:00.000Z"),
          type: "expense",
          amount: amount(250),
          categoryId: "food"
        },
        {
          date: new Date("2026-06-03T00:00:00.000Z"),
          type: "income",
          amount: amount(25),
          categoryId: "settlement",
          expenseOffsetCategoryId: "food"
        },
        {
          date: new Date("2026-06-04T00:00:00.000Z"),
          type: "expense",
          amount: amount(25),
          categoryId: "settlement"
        }
      ],
      { categoryIds: ["food", "settlement"] }
    );

    expect(multiCategoryCashflow).toEqual([
      {
        month: "2026-06",
        income: 25,
        expenses: 275,
        grossExpenses: 275,
        expenseReimbursements: 25,
        netExpenses: 250,
        grossIncome: 25,
        incomeOffsets: 25,
        netIncome: 0,
        balance: -250
      }
    ]);
  });

  it("returns an empty array when there are no income/expense transactions", async () => {
    expect(
      await calculateMonthlyCashflow([
        {
          date: new Date("2026-06-01T00:00:00.000Z"),
          type: "transfer",
          amount: amount(100)
        }
      ])
    ).toEqual([]);
  });
});

describe("calculateMonthlyCashflow Decimal sums", () => {
  it("sums 18-decimal amounts exactly before returning numbers", async () => {
    const [row] = await calculateMonthlyCashflow([
      { date: new Date("2026-06-01T00:00:00.000Z"), type: "income", amount: "0.100000000000000001" },
      { date: new Date("2026-06-02T00:00:00.000Z"), type: "income", amount: "0.200000000000000002" },
      { date: new Date("2026-06-03T00:00:00.000Z"), type: "expense", amount: "0.1" }
    ]);

    expect(row?.income).toBe(0.3);
    expect(row?.balance).toBeCloseTo(0.2, 15);
  });

  it("does not accumulate float error across many small amounts", async () => {
    const rows = Array.from({ length: 10 }, (_, day) => ({
      date: new Date(Date.UTC(2026, 5, day + 1)),
      type: "income" as const,
      amount: "0.1"
    }));

    expect((await calculateMonthlyCashflow(rows))[0]?.income).toBe(1);
  });
});

describe("calculateMonthlyCashflow month bucketing by timeZone", () => {
  const monthsFor = async (iso: string, timeZone?: string) =>
    (
      await calculateMonthlyCashflow(
        [{ date: new Date(iso), type: "income", amount: amount(10), categoryId: null }],
        {},
        timeZone
      )
    ).map((row) => row.month);

  it("buckets a negative-offset local month before the UTC month", async () => {
    expect(await monthsFor("2026-06-01T03:00:00.000Z", "America/Mexico_City")).toEqual(["2026-05"]);
  });

  it("buckets a positive-offset local month after the UTC month", async () => {
    expect(await monthsFor("2026-05-31T15:00:00.000Z", "Australia/Sydney")).toEqual(["2026-06"]);
  });

  it("defaults to UTC when no timeZone is given", async () => {
    expect(await monthsFor("2026-06-01T03:00:00.000Z")).toEqual(["2026-06"]);
  });

  it("splits at the exact instant of a month start across a DST change", async () => {
    expect(await monthsFor("2026-04-01T06:59:59.999Z", "America/Los_Angeles")).toEqual(["2026-03"]);
    expect(await monthsFor("2026-04-01T07:00:00.000Z", "America/Los_Angeles")).toEqual(["2026-04"]);
  });
});


describe("calculateAccountContributions", () => {
  const incoming = { type: "transfer" as const, accountId: "checking", transferToAccountId: "a", accountAmount: "100", destinationAmount: "1700" };
  const outgoing = { type: "transfer" as const, accountId: "a", transferToAccountId: "checking", accountAmount: "102", destinationAmount: "100" };

  it("uses destinationAmount for cross-currency incoming and fee-inclusive accountAmount for outgoing", async () => {
    expect(calculateAccountContributions("a", "MXN", [incoming, outgoing])).toEqual({
      currency: "MXN", incoming: "1700.00", outgoing: "102.00", net: "1598.00", transferCount: 2, excludedCount: 0
    });
  });

  it("excludes self-transfers, unrelated transfers, income and expense", async () => {
    expect(calculateAccountContributions("a", "USD", [
      { ...incoming, accountId: "a" },
      { ...incoming, transferToAccountId: "other" },
      { ...outgoing, type: "income" },
      { ...outgoing, type: "expense" }
    ])).toEqual({ currency: "USD", incoming: "0.00", outgoing: "0.00", net: "0.00", transferCount: 0, excludedCount: 0 });
  });

  it("counts missing relevant amounts without guessing from the counterpart", async () => {
    expect(calculateAccountContributions("a", "USD", [
      { ...incoming, destinationAmount: null },
      { ...outgoing, accountAmount: null }
    ])).toMatchObject({ net: "0.00", transferCount: 0, excludedCount: 2 });
  });

  it("includes deleted counterparts and zero amounts", async () => {
    expect(calculateAccountContributions("a", "USD", [
      { ...incoming, accountId: null, destinationAmount: "5" },
      { ...outgoing, transferToAccountId: null, accountAmount: "7" },
      { ...incoming, destinationAmount: "0" }
    ])).toMatchObject({ incoming: "5.00", outgoing: "7.00", net: "-2.00", transferCount: 3, excludedCount: 0 });
  });

  it.each([["USD", "0.01"], ["JPY", "0"], ["BTC", "0.012000000000000000"]])("rounds only the aggregate to %s minor units", async (currency, expected) => {
    expect(calculateAccountContributions("a", currency, [
      { ...incoming, destinationAmount: "0.006" },
      { ...incoming, destinationAmount: "0.006" }
    ]).incoming).toBe(expected);
  });

  it("rounds net from exact totals independently", async () => {
    expect(calculateAccountContributions("a", "USD", [
      { ...incoming, destinationAmount: "1.004" },
      { ...outgoing, accountAmount: "0.005" }
    ])).toMatchObject({ incoming: "1.00", outgoing: "0.01", net: "1.00" });
  });
});

describe("calculateMonthlyCashflow with shared expenses", () => {
  const row = (extra: object) => ({ date: new Date("2026-01-10T12:00:00Z"), type: "expense" as const, amount: 3000, categoryId: "food", ...extra });

  it("takes others' shares off the net figure and adds the user's own shares, by month and category", async () => {
    const transactions = [
      row({ acceptedShares: 2000 }),
      row({ type: "income", amount: 500, categoryId: "salary", acceptedShares: 200 }),
      row({ amount: 0, acceptedShares: -400, date: new Date("2026-02-01T12:00:00Z") })
    ];

    const [january, february] = await calculateMonthlyCashflow(transactions);

    expect(january).toMatchObject({ grossExpenses: 3000, netExpenses: 1000, grossIncome: 500, netIncome: 300 });
    expect(february).toMatchObject({ grossExpenses: 0, netExpenses: 400, netIncome: 0 });
    expect((await calculateMonthlyCashflow(transactions, { categoryIds: ["food"] }))[0]).toMatchObject({ netExpenses: 1000 });
  });
});

describe("calculateMonthlyCashflow and deleted cards", () => {
  it("counts unlinked income only when it has no card kind", async () => {
    const date = new Date("2026-03-05T12:00:00Z");
    const [month] = await calculateMonthlyCashflow([
      { date, type: "income", amount: 300, accountType: null, creditCardKind: "payment" },
      { date, type: "income", amount: 70, accountType: null, fromDeletedCard: true },
      { date, type: "income", amount: 50, accountType: null, creditCardKind: null }
    ]);
    expect(month?.netIncome).toBe(50);
  });
});
