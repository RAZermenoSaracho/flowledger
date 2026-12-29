import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../../tests/utils/renderWithProviders";
import type { Account } from "../../../../types/accounts.types";
import type { Category } from "../../../../types/categories.types";
import type { ListSelection } from "../../../../types/common.types";
import type { Debt, PersonBalance } from "../../../../types/debts.types";
import { PersonDebtDetail } from "../PersonDebtDetail";

function makeAccount(overrides: Partial<Account> = {}): Account {
  return {
    id: "acc-1",
    name: "Checking",
    type: "checking",
    currency: "USD",
    initialBalance: "0",
    isArchived: false,
    createdAt: "",
    updatedAt: "",
    ...overrides
  };
}

function makeCategory(overrides: Partial<Category> = {}): Category {
  return {
    id: "cat-1",
    name: "General",
    type: "expense",
    isArchived: false,
    createdAt: "",
    updatedAt: "",
    ...overrides
  };
}

function makeDebt(overrides: Partial<Debt> = {}): Debt {
  return {
    id: "debt-1",
    userId: "user-2",
    participantName: "Friend",
    currency: "USD",
    shareAmount: "100",
    paidAmount: "40",
    status: "partial",
    sharedExpenseId: "se-1",
    debtorUserId: "user-2",
    creditorUserId: "user-1",
    outstandingAmount: "60",
    pendingSettlementAmount: "0",
    sharedExpense: {
      id: "se-1",
      transactionId: "tx-1",
      ownerUserId: "user-1",
      title: "Dinner split",
      totalAmount: "100",
      status: "open",
      participants: [],
      createdAt: "",
      updatedAt: ""
    },
    settlementRequests: [],
    ...overrides
  };
}

function makeBalance(overrides: Partial<PersonBalance> = {}): PersonBalance {
  return {
    key: "user-2",
    person: { id: "user-2", username: "sam", nickname: null, displayName: "Sam" },
    fallbackName: "Sam",
    theyOweMe: [makeDebt()],
    iOweThem: [],
    theyOweMeTotal: 60,
    iOweThemTotal: 0,
    netBalance: 60,
    ...overrides
  };
}

function makeSelection(selectedIds: string[] = []): ListSelection {
  return {
    count: selectedIds.length,
    allMatching: false,
    canSelectAllMatching: false,
    isSelected: (id) => selectedIds.includes(id),
    toggle: vi.fn(),
    setWindow: vi.fn(),
    selectAllMatching: vi.fn(),
    clear: vi.fn()
  };
}

function baseProps(overrides: Partial<Parameters<typeof PersonDebtDetail>[0]> = {}) {
  return {
    balance: makeBalance(),
    summaryCurrency: "USD",
    selection: makeSelection(),
    selectedIOweThem: [],
    selectedTheyOweMe: [],
    accounts: [makeAccount()],
    isActing: false,
    draftFor: (debt: Debt) => ({
      amount: String(debt.outstandingAmount),
      accountAmount: "",
      accountId: "acc-1",
      categoryId: "cat-1",
      note: "",
      paymentInfo: ""
    }),
    isSettlementDraftComplete: () => true,
    updateDraft: vi.fn(),
    categoryOptionsFor: () => [makeCategory()],
    onSubmitSettlement: vi.fn(async () => {}),
    onSubmitBatchSettlement: vi.fn(async () => {}),
    onSettleSelected: vi.fn(async () => {}),
    onTabChange: vi.fn(),
    ...overrides
  };
}

describe("PersonDebtDetail", () => {
  it("renders the net balance (the name lives in the page title), and they-owe-me/I-owe-them totals", () => {
    renderWithProviders(<PersonDebtDetail {...baseProps()} />);
    expect(screen.queryByText("Sam (@sam)")).not.toBeInTheDocument();
    expect(screen.getByText("Net balance $60.00")).toBeInTheDocument();
    expect(screen.getByText("They Owe Me")).toBeInTheDocument();
    expect(screen.getByText("I Owe Them")).toBeInTheDocument();
  });

  it("offers to record the money of a direct settlement as not counted", () => {
    renderWithProviders(<PersonDebtDetail {...baseProps({ bulkSettleResult: { settledIds: ["d1"], failures: [] } })} />);
    expect(screen.getByRole("link", { name: 'Add it as "Settlement, not counted"' })).toHaveAttribute(
      "href",
      "/transactions/new?type=income&settlement=1"
    );
  });

  it("shows the batch-settlement selected count and total", () => {
    const debt = makeDebt();
    renderWithProviders(
      <PersonDebtDetail
        {...baseProps({
          balance: makeBalance({ iOweThem: [debt], theyOweMe: [] }),
          selectedIOweThem: [debt]
        })}
      />
    );
    expect(screen.getByText("1 selected · $60.00")).toBeInTheDocument();
  });

  it("shows a validation message when a selected debt's draft is incomplete", () => {
    const debt = makeDebt();
    renderWithProviders(
      <PersonDebtDetail
        {...baseProps({
          balance: makeBalance({ iOweThem: [debt], theyOweMe: [] }),
          selectedIOweThem: [debt],
          isSettlementDraftComplete: () => false
        })}
      />
    );
    expect(
      screen.getByText(
        "Complete amount, account, and category for every selected debt before requesting settlement."
      )
    ).toBeInTheDocument();
  });

  it("shows a per-debt settlement request form for an I-owe-them debt with available amount", async () => {
    const debt = makeDebt();
    const user = userEvent.setup();
    const props = baseProps({ balance: makeBalance({ iOweThem: [debt], theyOweMe: [] }) });
    renderWithProviders(<PersonDebtDetail {...props} />);

    expect(screen.getByLabelText("Amount (USD)")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Request settlement" }));

    expect(props.onSubmitSettlement).toHaveBeenCalled();
  });

  it("explains inside the request form that approval automatically creates the transactions", () => {
    const props = baseProps({ balance: makeBalance({ iOweThem: [makeDebt()], theyOweMe: [] }) });
    renderWithProviders(<PersonDebtDetail {...props} />);
    expect(screen.getByText(/two real transactions are created automatically/)).toBeInTheDocument();
    expect(screen.getByText(/Nothing is created until they approve/)).toBeInTheDocument();
  });

  it("collapses each request form by default", () => {
    const props = baseProps({ balance: makeBalance({ iOweThem: [makeDebt()], theyOweMe: [] }) });
    const { container } = renderWithProviders(<PersonDebtDetail {...props} />);
    const details = container.querySelector("details")!;
    expect(details).not.toHaveAttribute("open");
    expect(within(details).getByText(/Request settlement · up to/)).toBeInTheDocument();
  });

  it("shows a partial pending request with its remainder and no form", () => {
    const debt = makeDebt({
      outstandingAmount: "60",
      pendingSettlementAmount: "20",
      settlementRequests: [
        { id: "req-1", status: "pending", amount: "20", createdAt: "2026-11-01T12:00:00.000Z" } as Debt["settlementRequests"][number]
      ]
    });
    renderWithProviders(
      <PersonDebtDetail {...baseProps({ balance: makeBalance({ iOweThem: [debt], theyOweMe: [] }) })} />
    );
    expect(screen.getByText(/Requested \$20\.00 on/)).toBeInTheDocument();
    expect(screen.getByText(/Partial: \$40\.00 still outstanding after approval/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Amount (USD)")).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /Select Dinner split/ })).toBeDisabled();
  });

  it("shows a full pending request as covering the whole balance", () => {
    const debt = makeDebt({
      outstandingAmount: "60",
      pendingSettlementAmount: "60",
      settlementRequests: [
        { id: "req-1", status: "pending", amount: "60", createdAt: "2026-11-01T12:00:00.000Z" } as Debt["settlementRequests"][number]
      ]
    });
    renderWithProviders(
      <PersonDebtDetail {...baseProps({ balance: makeBalance({ iOweThem: [debt], theyOweMe: [] }) })} />
    );
    expect(screen.getByText(/Covers the full outstanding balance/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Amount (USD)")).not.toBeInTheDocument();
  });

  it("offers one select toggle that selects only requestable debts, then clears", async () => {
    const availableDebt = makeDebt({ id: "debt-1" });
    const waitingDebt = makeDebt({
      id: "debt-2",
      outstandingAmount: "60",
      pendingSettlementAmount: "20",
      settlementRequests: [{ id: "req-2", status: "pending", amount: "20", createdAt: "" } as Debt["settlementRequests"][number]]
    });
    const user = userEvent.setup();
    const props = baseProps({
      balance: makeBalance({ iOweThem: [availableDebt, waitingDebt], theyOweMe: [] })
    });
    const { rerender } = renderWithProviders(<PersonDebtDetail {...props} />);

    expect(screen.getAllByRole("button", { name: /select all|clear selection/i })).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Select all" }));
    expect(props.selection.setWindow).toHaveBeenCalledWith([availableDebt.id], true);

    const selected = baseProps({
      balance: props.balance,
      selection: makeSelection([availableDebt.id])
    });
    rerender(<PersonDebtDetail {...selected} />);
    await user.click(screen.getByRole("button", { name: "Clear selection" }));
    expect(selected.selection.setWindow).toHaveBeenCalledWith([availableDebt.id], false);
  });

  it("announces a request confirmation and a server error", () => {
    renderWithProviders(
      <PersonDebtDetail
        {...baseProps({ requestMessage: "Settlement request sent.", requestError: "Boom" })}
      />
    );
    expect(screen.getByRole("status")).toHaveTextContent("Settlement request sent.");
    expect(screen.getByRole("alert")).toHaveTextContent("Boom");
  });

  it("links Outstanding Balances to the exact shared expense on both tabs", async () => {
    const owed = makeDebt({ id: "o1", sharedExpenseId: "se-owed" });
    const owe = makeDebt({ id: "o2", sharedExpenseId: "se-owe" });
    const user = userEvent.setup();
    renderWithProviders(
      <PersonDebtDetail
        {...baseProps({
          balance: makeBalance({ iOweThem: [owe], theyOweMe: [owed] })
        })}
      />
    );
    expect(
      screen.getByRole("link", { name: /^View shared expense/ })
    ).toHaveAttribute("href", "/debts/shared-expenses/se-owed");
    await user.click(screen.getByRole("tab", { name: /I Owe Them/ }));
    expect(
      screen.getByRole("link", { name: /^View shared expense/ })
    ).toHaveAttribute("href", "/debts/shared-expenses/se-owe");
  });

  it("lays out Request Selected with the same large-screen right-aligned grid as Settle Selected", () => {
    renderWithProviders(
      <PersonDebtDetail
        {...baseProps({
          balance: makeBalance({ iOweThem: [makeDebt({ id: "o2" })], theyOweMe: [] })
        })}
      />
    );
    expect(
      screen.getByRole("button", { name: "Request Selected" }).closest("form")
    ).toHaveClass("lg:ml-auto", "lg:grid-cols-1");
  });

  it("submits the batch-settlement form", async () => {
    const debt = makeDebt();
    const user = userEvent.setup();
    const props = baseProps({
      balance: makeBalance({ iOweThem: [debt], theyOweMe: [] }),
      selectedIOweThem: [debt]
    });
    renderWithProviders(<PersonDebtDetail {...props} />);

    await user.click(screen.getByRole("button", { name: "Request Selected" }));

    expect(props.onSubmitBatchSettlement).toHaveBeenCalled();
  });

  describe("tabs", () => {
    it("shows one table at a time and defaults to They Owe Me when it has debts", async () => {
      const user = userEvent.setup();
      const owed = makeDebt({ id: "debt-a" });
      const owing = makeDebt({
        id: "debt-b",
        sharedExpense: { ...makeDebt().sharedExpense, id: "se-2", title: "Taxi" }
      });
      renderWithProviders(
        <PersonDebtDetail
          {...baseProps({ balance: makeBalance({ theyOweMe: [owed], iOweThem: [owing] }) })}
        />
      );
      expect(screen.getByRole("tablist", { name: "Debt direction" })).toBeInTheDocument();
      expect(screen.getByRole("tab", { name: /They Owe Me/ })).toHaveAttribute("aria-selected", "true");
      expect(screen.getByText("Dinner split")).toBeInTheDocument();
      expect(screen.queryByText("Taxi")).not.toBeInTheDocument();

      await user.click(screen.getByRole("tab", { name: /I Owe Them/ }));
      expect(screen.getByText("Taxi")).toBeInTheDocument();
      expect(screen.queryByText("Dinner split")).not.toBeInTheDocument();
    });

    it("notifies the caller when the tab changes", async () => {
      const user = userEvent.setup();
      const props = baseProps({
        balance: makeBalance({ theyOweMe: [makeDebt()], iOweThem: [makeDebt({ id: "debt-b" })] })
      });
      renderWithProviders(<PersonDebtDetail {...props} />);
      await user.click(screen.getByRole("tab", { name: /I Owe Them/ }));
      expect(props.onTabChange).toHaveBeenCalled();
    });

    it("defaults to I Owe Them when only that side has debts", () => {
      renderWithProviders(
        <PersonDebtDetail
          {...baseProps({ balance: makeBalance({ theyOweMe: [], iOweThem: [makeDebt()] }) })}
        />
      );
      expect(screen.getByRole("tab", { name: /I Owe Them/ })).toHaveAttribute("aria-selected", "true");
    });
  });

  describe("settle selected (They Owe Me)", () => {
    it("select-all header checkbox selects only settlable rows", async () => {
      const user = userEvent.setup();
      const paid = makeDebt({ id: "debt-paid", outstandingAmount: "0" });
      const open = makeDebt({ id: "debt-open" });
      const props = baseProps({
        viewerUserId: "user-1",
        balance: makeBalance({ theyOweMe: [open, paid] })
      });
      renderWithProviders(<PersonDebtDetail {...props} />);

      await user.click(screen.getByRole("checkbox", { name: "Select all" }));
      expect(props.selection.setWindow).toHaveBeenCalledWith(["debt-open"], true);
    });

    it("hides row selection for the debtor", () => {
      renderWithProviders(<PersonDebtDetail {...baseProps({ viewerUserId: "user-2" })} />);
      expect(screen.getByRole("checkbox", { name: /Select Dinner split/ })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Settle Selected" })).toBeDisabled();
    });

    it("lists the selected debts in the confirmation and settles them on confirm", async () => {
      const user = userEvent.setup();
      const debt = makeDebt({
        pendingSettlementAmount: "20",
        settlementRequests: [
          { id: "req-1", status: "pending", amount: "20", createdAt: "2026-11-01T12:00:00.000Z" } as Debt["settlementRequests"][number]
        ]
      });
      const props = baseProps({
        viewerUserId: "user-1",
        balance: makeBalance({ theyOweMe: [debt] }),
        selection: makeSelection([debt.id]),
        selectedTheyOweMe: [debt]
      });
      renderWithProviders(<PersonDebtDetail {...props} />);

      expect(screen.getByText("1 selected · $60.00")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Settle Selected" }));
      expect(screen.getByText(/Record that these debts were paid to you\? No transactions are created\./)).toBeInTheDocument();
      expect(screen.getByText(/Pending settlement requests on them stay pending/)).toBeInTheDocument();
      expect(screen.getByText("Dinner split · $60.00")).toBeInTheDocument();
      expect(props.onSettleSelected).not.toHaveBeenCalled();

      await user.click(screen.getByRole("button", { name: "Confirm settlement" }));
      expect(props.onSettleSelected).toHaveBeenCalledWith([debt]);
    });

    it("cancel closes the dialog without settling", async () => {
      const user = userEvent.setup();
      const debt = makeDebt();
      const props = baseProps({
        viewerUserId: "user-1",
        selection: makeSelection([debt.id]),
        selectedTheyOweMe: [debt]
      });
      renderWithProviders(<PersonDebtDetail {...props} />);

      await user.click(screen.getByRole("button", { name: "Settle Selected" }));
      await user.click(screen.getByRole("button", { name: "Cancel" }));

      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(props.onSettleSelected).not.toHaveBeenCalled();
    });

    it("reports a partial run: settled count plus each failed debt with its message", () => {
      renderWithProviders(
        <PersonDebtDetail
          {...baseProps({
            bulkSettleResult: {
              settledIds: ["debt-1"],
              failures: [{ debtId: "debt-2", title: "Taxi", message: "No remaining balance" }]
            }
          })}
        />
      );
      expect(screen.getByText("1 settled, 1 failed")).toBeInTheDocument();
      expect(screen.getByText("Taxi: No remaining balance")).toBeInTheDocument();
      expect(screen.queryByText(/No transactions were created/)).not.toBeInTheDocument();
    });
  });
});

describe("PersonDebtDetail archived accounts", () => {
  it.each([
    ["archived account hidden", true, false],
    ["restored account offered again", false, true]
  ])("%s in the settlement account select", (_name, isArchived, offered) => {
    const props = baseProps({
      balance: makeBalance({ iOweThem: [makeDebt()], theyOweMe: [] }),
      accounts: [makeAccount(), makeAccount({ id: "acc-2", name: "Old", isArchived })]
    });
    renderWithProviders(<PersonDebtDetail {...props} />);
    const names = within(screen.getByLabelText("Account")).getAllByRole("option").map((o) => o.textContent);
    expect(names.includes("Old")).toBe(offered);
    expect(names).toContain("Checking");
  });

  it.each([
    ["I got it back", "Confirm", false],
    ["Keep it", "Keep it", true]
  ])("records money owed back with %s after confirming", async (action, confirm, keep) => {
    const owed = makeDebt({ shareAmount: "10", paidAmount: "40", outstandingAmount: "30" });
    const props = baseProps({ viewerUserId: "user-1", balance: makeBalance({ theyOweMe: [owed] }) });
    renderWithProviders(<PersonDebtDetail {...props} />);
    await userEvent.click(screen.getByRole("button", { name: `${action}: Dinner split` }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: confirm }));
    expect(props.onSettleSelected).toHaveBeenCalledWith(...(keep ? [[owed], true] : [[owed]]));
  });

  it("does not suggest recording a transaction for money that was kept", () => {
    const props = baseProps({ bulkSettleResult: { settledIds: ["debt-1"], failures: [], kept: true } });
    renderWithProviders(<PersonDebtDetail {...props} />);
    expect(screen.getByRole("status").textContent).toContain("No transactions were created.");
    expect(screen.queryByRole("link", { name: /Settlement, not counted/ })).toBeNull();
  });
});
