import { GROUP_TOTALS_NOTICE } from "@flowledger/shared";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import { useFormDraft } from "../../../../hooks/useFormDraft";
import { server } from "../../../../tests/mocks/server";
import { renderWithProviders } from "../../../../tests/utils/renderWithProviders";
import type { Account } from "../../../../types/accounts.types";
import type { Category } from "../../../../types/categories.types";
import type { Group } from "../../../../types/groups.types";
import type { Transaction } from "../../../../types/transactions.types";
import type { TransactionDraft } from "../../types/transactions.types";
import { setProfileTimeZone } from "../../../../utils/dateTime";
import { newTransactionDraft } from "../../utils/transactionDraft";
import { TransactionDetailsFields } from "../TransactionDetailsFields";

const accounts = [
  { id: "a1", name: "Checking", currency: "USD" },
  { id: "a2", name: "Savings", currency: "EUR" },
  { id: "card", name: "Visa", currency: "USD", type: "credit_card" }
] as Account[];
const categories = [
  { id: "c1", name: "Food", type: "expense" },
  { id: "c2", name: "Pay", type: "income" }
] as Category[];
const groups = [
  {
    id: "g1",
    name: "Roommates",
    categories: [{ id: "gc1", name: "Rent", type: "expense" }],
    members: [
      {
        id: "m1",
        userId: "me",
        user: { id: "me", username: "me", displayName: "Me" }
      },
      {
        id: "m2",
        userId: "u2",
        user: { id: "u2", username: "sam", displayName: "Sam" }
      }
    ]
  }
] as unknown as Group[];

function Harness({
  initial,
  isNew = true,
  transaction = null,
  preferredCurrency,
  categoryList = categories,
  groupList = groups,
  accountList = accounts
}: {
  initial: TransactionDraft;
  isNew?: boolean;
  transaction?: Transaction | null;
  preferredCurrency?: string;
  categoryList?: Category[];
  groupList?: Group[];
  accountList?: Account[];
}) {
  const draft = useFormDraft<TransactionDraft>({
    initial,
    validate: () => ({}),
    save: async () => {}
  });
  return (
    <>
      <TransactionDetailsFields
        draft={draft}
        isNew={isNew}
        transaction={transaction}
        accounts={accountList}
        categories={categoryList}
        groups={groupList}
        currentUserId="me"
        preferredCurrency={preferredCurrency}
      />
      <output data-testid="values">{JSON.stringify(draft.values)}</output>
      <output data-testid="dirty">{draft.changedKeys.join(",")}</output>
    </>
  );
}

const initial = (overrides: Partial<TransactionDraft> = {}) => ({
  ...newTransactionDraft("USD", "2026-11-05T14:30"),
  ...overrides
});
const values = () =>
  JSON.parse(
    screen.getByTestId("values").textContent ?? "{}"
  ) as TransactionDraft;

function mockCurrencies() {
  server.use(
    http.get("http://localhost:4000/currencies", () =>
      HttpResponse.json({
        currencies: [],
        fiat: [{ code: "USD", name: "US Dollar" }],
        crypto: []
      })
    )
  );
}

/** Asserts the named controls appear in this reading (and therefore Tab) order. */
function expectFieldOrder(labels: string[]) {
  const controls = labels.map((label) => screen.getByLabelText(label));
  controls.slice(1).forEach((control, index) => {
    expect(
      controls[index]!.compareDocumentPosition(control) & Node.DOCUMENT_POSITION_FOLLOWING,
      `${labels[index + 1]} follows ${labels[index]}`
    ).toBeTruthy();
  });
}

describe("TransactionDetailsFields", () => {
  describe("field order", () => {
    it("starts an expense with Type and keeps Currency beside Amount", () => {
      mockCurrencies();
      renderWithProviders(<Harness initial={initial()} />);
      expectFieldOrder(["Type", "Name", "Amount", "Currency", "Account", "Category", "Group", "Date and time", "Notes"]);
    });

    it("puts each converted amount after its account on a cross-currency transfer", () => {
      mockCurrencies();
      renderWithProviders(
        <Harness initial={initial({ type: "transfer", executionCurrency: "MXN", accountId: "a1", transferToAccountId: "a2" })} />
      );
      expectFieldOrder([
        "Type",
        "Name",
        "Amount",
        "Currency",
        "From account",
        "Amount in account currency",
        "To account",
        "Amount received",
        "Fee (optional)",
        "Fee currency",
        "Date and time",
        "Notes"
      ]);
    });

    it("places the card entry and refunded category after the account", () => {
      mockCurrencies();
      renderWithProviders(
        <Harness initial={initial({ type: "income", accountId: "card", creditCardKind: "refund" })} />
      );
      expectFieldOrder(["Account", "Card entry", "Refunded category", "Group", "Date and time"]);
    });
  });

  it("labels Account for an expense and From/To account for a transfer", () => {
    mockCurrencies();
    const { unmount } = renderWithProviders(<Harness initial={initial()} />);
    expect(screen.getByLabelText("Account")).toBeInTheDocument();
    expect(screen.queryByLabelText("To account")).not.toBeInTheDocument();
    unmount();

    renderWithProviders(<Harness initial={initial({ type: "transfer" })} />);
    expect(screen.getByLabelText("From account")).toBeInTheDocument();
    expect(screen.getByLabelText("To account")).toBeInTheDocument();
    expect(screen.queryByLabelText("Category")).not.toBeInTheDocument();
    expect(screen.getByText(/cannot be shared or split/)).toBeInTheDocument();
  });

  it("selecting an account sets the currency", async () => {
    mockCurrencies();
    const user = userEvent.setup();
    renderWithProviders(<Harness initial={initial()} />);

    await user.selectOptions(screen.getByLabelText("Account"), "a2");

    expect(values()).toMatchObject({
      accountId: "a2",
      executionCurrency: "EUR"
    });
  });

  it("only lists categories of the selected type, and the group's own once a group is chosen", async () => {
    mockCurrencies();
    const user = userEvent.setup();
    renderWithProviders(<Harness initial={initial()} />);

    expect(screen.getByRole("option", { name: "Food" })).toBeInTheDocument();
    expect(
      screen.queryByRole("option", { name: "Pay" })
    ).not.toBeInTheDocument();

    expect(screen.queryByText(GROUP_TOTALS_NOTICE)).not.toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText("Group"), "g1");
    expect(screen.getByText(GROUP_TOTALS_NOTICE)).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Rent" })).toBeInTheDocument();
    expect(
      screen.queryByRole("option", { name: "Food" })
    ).not.toBeInTheDocument();
  });

  it.each(["a1", "card"])("shows the group totals notice on a group refund into %s", (accountId) => {
    mockCurrencies();
    renderWithProviders(
      <Harness
        initial={{ ...initial(), type: "income", accountId, groupId: "g1", expenseOffsetCategoryId: "gc1", creditCardKind: accountId === "card" ? "refund" : "" }}
      />
    );

    expect(screen.getByText(GROUP_TOTALS_NOTICE)).toBeInTheDocument();
  });

  describe("archived categories", () => {
    const archived = { id: "c9", name: "Old stuff", type: "expense", isArchived: true } as Category;
    const active = { id: "c1", name: "Food", type: "expense", isArchived: false } as Category;
    const withArchived = [active, archived];

    it("shows an active category on an existing transaction", () => {
      mockCurrencies();
      renderWithProviders(
        <Harness initial={initial({ categoryId: "c1" })} isNew={false} categoryList={withArchived} transaction={{ category: active } as Transaction} />
      );
      expect(screen.getByLabelText("Category")).toHaveValue("c1");
    });

    it("keeps an archived category selected on an existing transaction without marking it dirty", () => {
      mockCurrencies();
      renderWithProviders(
        <Harness initial={initial({ categoryId: "c9" })} isNew={false} categoryList={withArchived} transaction={{ category: archived } as Transaction} />
      );
      expect(screen.getByLabelText("Category")).toHaveValue("c9");
      expect(screen.getByRole("option", { name: "Old stuff" })).toBeInTheDocument();
      expect(screen.getByTestId("dirty")).toHaveTextContent("");
    });

    it("keeps an archived group category the group's active list omits", () => {
      mockCurrencies();
      renderWithProviders(
        <Harness
          initial={initial({ categoryId: "c9", groupId: "g1" })}
          isNew={false}
          categoryList={withArchived}
          transaction={{ category: archived } as Transaction}
        />
      );
      expect(screen.getByLabelText("Category")).toHaveValue("c9");
      expect(screen.getByRole("option", { name: "Old stuff" })).toBeInTheDocument();
    });

    describe("archived groups", () => {
      const oldGroup = { id: "g9", name: "Old flat", isArchived: true, categories: [], members: [] } as unknown as Group;
      const groupList = [...groups, oldGroup];

      it("does not offer an archived group on a new transaction but offers active ones", () => {
        mockCurrencies();
        renderWithProviders(<Harness initial={initial()} groupList={groupList} />);
        expect(screen.getByRole("option", { name: "Roommates" })).toBeInTheDocument();
        expect(screen.queryByRole("option", { name: /Old flat/ })).not.toBeInTheDocument();
      });

      it("keeps and labels the archived group on an existing transaction without marking it dirty", () => {
        mockCurrencies();
        renderWithProviders(
          <Harness initial={initial({ groupId: "g9" })} isNew={false} groupList={groupList} transaction={{ group: oldGroup } as Transaction} />
        );
        expect(screen.getByLabelText("Group")).toHaveValue("g9");
        expect(screen.getByRole("option", { name: "Old flat (archived)" })).toBeInTheDocument();
        expect(screen.getByTestId("dirty")).toHaveTextContent("");
      });

      it("disables the category with a hint while the selected group is archived", () => {
        mockCurrencies();
        renderWithProviders(
          <Harness initial={initial({ groupId: "g9" })} isNew={false} groupList={groupList} transaction={{ group: oldGroup } as Transaction} />
        );
        expect(screen.getByLabelText("Category")).toBeDisabled();
        expect(screen.getByText("Archived group: category can't be changed")).toBeInTheDocument();
      });

      it("keeps the category editable for an active group", () => {
        mockCurrencies();
        renderWithProviders(<Harness initial={initial({ groupId: "g1" })} isNew={false} groupList={groupList} />);
        expect(screen.getByLabelText("Category")).toBeEnabled();
        expect(screen.queryByText(/Archived group/)).not.toBeInTheDocument();
      });

      it("stops offering the archived group once another is chosen", async () => {
        mockCurrencies();
        const user = userEvent.setup();
        renderWithProviders(
          <Harness initial={initial({ groupId: "g9" })} isNew={false} groupList={groupList} transaction={{ group: oldGroup } as Transaction} />
        );
        await user.selectOptions(screen.getByLabelText("Group"), "g1");
        expect(screen.queryByRole("option", { name: /Old flat/ })).not.toBeInTheDocument();
      });
    });

    it("does not offer an archived category on a new transaction", () => {
      mockCurrencies();
      renderWithProviders(<Harness initial={initial()} categoryList={withArchived} />);
      expect(screen.getByRole("option", { name: "Food" })).toBeInTheDocument();
      expect(screen.queryByRole("option", { name: "Old stuff" })).not.toBeInTheDocument();
    });

    it("stops offering the archived category once another is chosen", async () => {
      mockCurrencies();
      const user = userEvent.setup();
      renderWithProviders(
        <Harness initial={initial({ categoryId: "c9" })} isNew={false} categoryList={withArchived} transaction={{ category: archived } as Transaction} />
      );
      await user.selectOptions(screen.getByLabelText("Category"), "c1");
      expect(screen.getByTestId("dirty")).toHaveTextContent("categoryId");
      expect(screen.queryByRole("option", { name: "Old stuff" })).not.toBeInTheDocument();
    });
  });

  describe("archived accounts", () => {
    const old = { id: "old", name: "Old bank", currency: "USD", isArchived: true } as Account;
    const accountList = [...accounts, old];

    it("does not offer an archived account on a new transaction", () => {
      mockCurrencies();
      renderWithProviders(<Harness initial={initial({ type: "transfer" })} accountList={accountList} />);
      expect(screen.getAllByRole("option", { name: "Checking" }).length).toBeGreaterThan(0);
      expect(screen.queryByRole("option", { name: /Old bank/ })).not.toBeInTheDocument();
    });

    it("keeps and labels the archived account on an existing transaction without marking it dirty", () => {
      mockCurrencies();
      renderWithProviders(
        <Harness initial={initial({ accountId: "old" })} isNew={false} accountList={accountList} transaction={{ account: old } as Transaction} />
      );
      expect(screen.getByLabelText("Account")).toHaveValue("old");
      expect(screen.getByRole("option", { name: "Old bank (archived)" })).toBeInTheDocument();
      expect(screen.getByTestId("dirty")).toHaveTextContent("");
    });

    it("keeps the archived destination account selected on an existing transfer", () => {
      mockCurrencies();
      renderWithProviders(
        <Harness
          initial={initial({ type: "transfer", accountId: "a1", transferToAccountId: "old" })}
          isNew={false}
          accountList={accountList.filter((account) => account.id !== "old")}
          transaction={{ transferToAccount: old } as Transaction}
        />
      );
      expect(screen.getByLabelText("To account")).toHaveValue("old");
      expect(screen.getByRole("option", { name: "Old bank (archived)" })).toBeInTheDocument();
    });

    it("offers a reactivated account again", () => {
      mockCurrencies();
      renderWithProviders(<Harness initial={initial()} accountList={[...accounts, { ...old, isArchived: false }]} />);
      expect(screen.getByRole("option", { name: "Old bank" })).toBeInTheDocument();
    });
  });

  it("a group on a new draft turns sharing on; on an existing transaction it does not", async () => {
    mockCurrencies();
    const user = userEvent.setup();
    const { unmount } = renderWithProviders(
      <Harness initial={initial({ amount: "10" })} />
    );
    await user.selectOptions(screen.getByLabelText("Group"), "g1");
    expect(values()).toMatchObject({ isShared: true });
    unmount();

    renderWithProviders(
      <Harness initial={initial({ amount: "10" })} isNew={false} />
    );
    await user.selectOptions(screen.getByLabelText("Group"), "g1");
    expect(values()).toMatchObject({
      groupId: "g1",
      isShared: false,
      participants: []
    });
  });

  it("marks only the edited field dirty", async () => {
    mockCurrencies();
    const user = userEvent.setup();
    renderWithProviders(<Harness initial={initial()} />);

    await user.type(screen.getByLabelText("Notes"), "x");

    expect(screen.getByTestId("dirty")).toHaveTextContent(/^notes$/);
  });

  it("shows the active time zone under the date-time input", () => {
    mockCurrencies();
    setProfileTimeZone("Pacific/Tongatapu");
    renderWithProviders(<Harness initial={initial()} />);
    expect(screen.getByText("Time zone: GMT+13")).toBeInTheDocument();
    setProfileTimeZone(null);
  });

  it("Reset to now writes the current local time", async () => {
    mockCurrencies();
    const user = userEvent.setup();
    renderWithProviders(
      <Harness initial={initial({ date: "2000-01-01T00:00" })} />
    );

    await user.click(screen.getByRole("button", { name: "Reset to now" }));

    expect(values().date).not.toBe("2000-01-01T00:00");
    expect(values().date).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  });

  it("shows the amount in the preferred currency only when it differs", () => {
    mockCurrencies();
    const tx = {
      executionCurrency: "EUR",
      amountInPreferredCurrency: 46,
      valueCurrency: "USD"
    } as Transaction;
    const { unmount } = renderWithProviders(
      <Harness
        initial={initial()}
        isNew={false}
        transaction={tx}
        preferredCurrency="USD"
      />
    );
    expect(screen.getByLabelText("Value in USD")).toBeInTheDocument();
    unmount();

    renderWithProviders(
      <Harness
        initial={initial()}
        isNew={false}
        transaction={tx}
        preferredCurrency="EUR"
      />
    );
    // A new preference never relabels the stored value.
    expect(screen.getByLabelText("Value in USD")).toBeInTheDocument();
    expect(screen.queryByLabelText("Value in EUR")).not.toBeInTheDocument();
  });

  it("shows the provider import date for an imported transaction only", () => {
    mockCurrencies();
    const imported = {
      executionCurrency: "USD",
      providerImportedTransaction: {
        transactionDate: "2026-05-31T12:00:00.000Z"
      }
    } as Transaction;
    const { unmount } = renderWithProviders(
      <Harness initial={initial()} isNew={false} transaction={imported} />
    );
    expect(screen.getByText("Imported from provider")).toBeInTheDocument();
    unmount();

    renderWithProviders(
      <Harness
        initial={initial()}
        isNew={false}
        transaction={{ executionCurrency: "USD" } as Transaction}
      />
    );
    expect(
      screen.queryByText("Imported from provider")
    ).not.toBeInTheDocument();
  });

  describe("card entry", () => {
    it("shows the income choices on a card, hides Category, and asks for the refunded category on refund", async () => {
      const user = userEvent.setup();
      mockCurrencies();
      renderWithProviders(
        <Harness initial={initial({ type: "income", accountId: "card" })} />
      );

      const entry = await screen.findByLabelText("Card entry");
      expect(
        within(entry).getAllByRole("option").map((option) => option.textContent)
      ).toEqual(["Payment", "Refund", "Cashback", "Other credit"]);
      expect(screen.queryByLabelText("Category")).not.toBeInTheDocument();

      await user.selectOptions(entry, "refund");
      await user.selectOptions(screen.getByLabelText("Refunded category"), "c1");
      expect(values()).toMatchObject({ creditCardKind: "refund", expenseOffsetCategoryId: "c1" });
    });

    it("shows Interest and Charge for a card expense", async () => {
      mockCurrencies();
      renderWithProviders(
        <Harness initial={initial({ type: "expense", accountId: "card" })} />
      );

      const entry = await screen.findByLabelText("Card entry");
      expect(
        within(entry).getAllByRole("option").map((option) => option.textContent)
      ).toEqual(["Interest", "Charge"]);
    });

    it("clears the classification when the account stops being a card", async () => {
      const user = userEvent.setup();
      mockCurrencies();
      renderWithProviders(
        <Harness initial={initial({ type: "income", accountId: "card", creditCardKind: "payment" })} />
      );

      await user.selectOptions(await screen.findByLabelText("Account"), "a1");

      expect(screen.queryByLabelText("Card entry")).not.toBeInTheDocument();
      expect(values().creditCardKind).toBe("");
    });

    it("clears the classification when the type becomes transfer", async () => {
      const user = userEvent.setup();
      mockCurrencies();
      renderWithProviders(
        <Harness initial={initial({ type: "income", accountId: "card", creditCardKind: "payment" })} />
      );

      await user.selectOptions(await screen.findByLabelText("Type"), "transfer");

      expect(screen.queryByLabelText("Card entry")).not.toBeInTheDocument();
      expect(values().creditCardKind).toBe("");
    });
  });
});

describe("TransactionDetailsFields settlement mark", () => {
  it("lets the owner set the mark on an unshared record", async () => {
    renderWithProviders(<Harness initial={newTransactionDraft("USD", "2026-01-01T10:00")} />);

    await userEvent.click(screen.getByRole("checkbox", { name: "Settlement, not counted" }));

    expect(screen.getByTestId("values")).toHaveTextContent('"isSettlement":true');
  });

  it("disables a mark set by a settlement and links to it", () => {
    const transaction = { id: "t1", settlementMarkLocked: true } as Transaction;
    renderWithProviders(
      <Harness initial={{ ...newTransactionDraft("USD", "2026-01-01T10:00"), isSettlement: true }} isNew={false} transaction={transaction} />
    );

    expect(screen.getByRole("checkbox", { name: "Settlement, not counted" })).toBeDisabled();
    expect(screen.getByRole("link", { name: "View the settlement" })).toBeInTheDocument();
  });

  it("does not let a marked record become a transfer, and says why", () => {
    mockCurrencies();
    renderWithProviders(<Harness initial={initial({ isSettlement: true })} />);
    expect(screen.getByRole("option", { name: "Transfer" })).toBeDisabled();
    expect(screen.getByText(/Unmark it to make it a transfer\./)).toBeInTheDocument();
  });
});
