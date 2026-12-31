import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../../tests/utils/renderWithProviders";
import type { Transaction } from "../../../../types/transactions.types";
import { TransactionRow } from "../TransactionRow";

function makeTransaction(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: "tx-1",
    name: "Groceries",
    amount: "42.5",
    executionCurrency: "USD",
    exchangeRate: 1,
    amountInPreferredCurrency: 42.5,
    valueCurrency: "USD",
    type: "expense",
    date: "2024-01-15T00:00:00.000Z",
    accountId: "acc-1",
    categoryId: "cat-1",
    account: { id: "acc-1", name: "Checking" } as Transaction["account"],
    category: { id: "cat-1", name: "Groceries" } as Transaction["category"],
    createdAt: "",
    updatedAt: "",
    ...overrides
  };
}

describe("TransactionRow", () => {
  it("renders the transaction link and expense amount colour", () => {
    renderWithProviders(
      <TransactionRow
        transaction={makeTransaction()}
        isDeleting={false}
        onDelete={vi.fn()}
      />
    );

    expect(screen.getByRole("link", { name: "Groceries" })).toHaveAttribute(
      "href",
      "/transactions/tx-1"
    );
    expect(screen.getByRole("link", { name: "Groceries" })).toHaveClass("after:inset-0");
    expect(screen.getByText("$42.50")).toHaveClass("text-coral");
  });

  it("shows a transfer's from -> to account label and 'Transfer' type", () => {
    const transaction = makeTransaction({
      type: "transfer",
      categoryId: null,
      category: null,
      transferToAccountId: "acc-2",
      transferToAccount: {
        id: "acc-2",
        name: "Savings"
      } as Transaction["transferToAccount"]
    });
    renderWithProviders(
      <TransactionRow
        transaction={transaction}
        isDeleting={false}
        onDelete={vi.fn()}
      />
    );

    expect(
      screen.getByText(/Transfer · Checking -> Savings/)
    ).toBeInTheDocument();
  });

  it("shows a pending-classification highlight and message for an incomplete non-transfer transaction", () => {
    renderWithProviders(
      <TransactionRow
        transaction={makeTransaction({ categoryId: null, category: null })}
        isDeleting={false}
        onDelete={vi.fn()}
      />
    );

    expect(
      screen.getByText("Pending classification: add a category and account.")
    ).toBeInTheDocument();
  });

  it("shows a pending-classification message for a transfer missing an account", () => {
    renderWithProviders(
      <TransactionRow
        transaction={makeTransaction({
          type: "transfer",
          transferToAccountId: null,
          transferToAccount: null
        })}
        isDeleting={false}
        onDelete={vi.fn()}
      />
    );

    expect(
      screen.getByText("Pending classification: add from and to accounts.")
    ).toBeInTheDocument();
  });

  it("shows the group/category breadcrumb when the transaction belongs to a group", () => {
    const transaction = makeTransaction({
      group: { id: "group-1", name: "Roommates" } as Transaction["group"]
    });
    renderWithProviders(
      <TransactionRow
        transaction={transaction}
        isDeleting={false}
        onDelete={vi.fn()}
      />
    );

    expect(screen.getByText(/Roommates \/ Groceries/)).toBeInTheDocument();
  });

  it("offers only Delete in the row's actions menu", async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn();
    renderWithProviders(
      <TransactionRow
        transaction={makeTransaction()}
        isDeleting={false}
        onDelete={onDelete}
      />
    );

    await user.click(
      screen.getByRole("button", { name: "Actions for Groceries" })
    );
    expect(screen.queryByRole("menuitem", { name: "Edit" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(onDelete).toHaveBeenCalledWith(makeTransaction());
  });

  it("shows income amounts in the positive color", () => {
    renderWithProviders(
      <TransactionRow
        transaction={makeTransaction({ type: "income", amount: "1000" })}
        isDeleting={false}
        onDelete={vi.fn()}
      />
    );

    expect(screen.getByText("$1,000.00")).toHaveClass("text-pine");
  });

  describe("date display", () => {
    const originalTz = process.env.TZ;

    afterEach(() => {
      process.env.TZ = originalTz;
    });

    function renderOne(transaction: Transaction) {
      renderWithProviders(
        <TransactionRow
          transaction={transaction}
          isDeleting={false}
          onDelete={vi.fn()}
        />
      );
    }

    function expectedDateTime(timeZone: string, iso: string) {
      return new Date(iso).toLocaleString(undefined, {
        timeZone,
        year: "numeric",
        month: "numeric",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit"
      });
    }

    it.each(["America/Mexico_City", "Pacific/Kiritimati"])(
      "shows the local date and time in %s",
      (zone) => {
        process.env.TZ = zone;
        const date = "2026-11-06T03:00:00.000Z";
        renderOne(makeTransaction({ date }));
        expect(
          screen.getByText((content) =>
            content.startsWith(`${expectedDateTime(zone, date)} ·`)
          )
        ).toBeInTheDocument();
      }
    );

    it("shows the time and a zone label for a linked provider date at UTC noon", () => {
      process.env.TZ = "America/Mexico_City";
      const date = "2026-06-04T12:00:00.000Z";
      renderOne(
        makeTransaction({
          date,
          providerImportedTransaction: { transactionDate: date }
        })
      );
      expect(
        screen.getByText((content) =>
          content.startsWith(expectedDateTime("America/Mexico_City", date))
        )
      ).toBeInTheDocument();
      expect(screen.getByText(/^(GMT-6|CST)$/)).toBeInTheDocument();
    });
  });
});

describe("TransactionRow settlement mark", () => {
  it("says a marked record is not counted", () => {
    renderWithProviders(<TransactionRow transaction={makeTransaction({ isSettlement: true })} isDeleting={false} onDelete={vi.fn()} />);

    expect(screen.getByText(/Settlement, not counted/)).toBeInTheDocument();
  });

  it("shows an investment trade as one: its type, a neutral amount, no category to add and nothing to delete", () => {
    renderWithProviders(
      <TransactionRow transaction={makeTransaction({ type: "asset_transfer", categoryId: null, category: null })} isDeleting={false} onDelete={vi.fn()} />
    );

    expect(screen.getByText(/Asset transfer/)).toBeInTheDocument();
    expect(screen.getByText("$42.50")).not.toHaveClass("text-coral");
    expect(screen.queryByText(/Pending classification/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
