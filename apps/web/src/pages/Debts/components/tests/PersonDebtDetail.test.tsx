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
    onSettleDirectly: vi.fn(async () => {}),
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

  it("shows no selection controls for debts the person owes me", () => {
    renderWithProviders(<PersonDebtDetail {...baseProps({ balance: makeBalance() })} />);
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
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

  describe("settle directly", () => {
    it("confirms, then settles the creditor's debt without creating a transaction", async () => {
      const user = userEvent.setup();
      const props = baseProps({ viewerUserId: "user-1" });
      renderWithProviders(<PersonDebtDetail {...props} />);

      await user.click(screen.getByRole("button", { name: "Settle directly: Dinner split" }));
      expect(
        screen.getByText("Record that Sam (@sam) paid you $60.00 for Dinner split? No transaction is created.")
      ).toBeInTheDocument();
      expect(props.onSettleDirectly).not.toHaveBeenCalled();

      await user.click(screen.getByRole("button", { name: "Confirm settlement" }));
      expect(props.onSettleDirectly).toHaveBeenCalledWith(props.balance.theyOweMe[0]);
    });

    it("cancel closes the dialog without settling", async () => {
      const user = userEvent.setup();
      const props = baseProps({ viewerUserId: "user-1" });
      renderWithProviders(<PersonDebtDetail {...props} />);

      await user.click(screen.getByRole("button", { name: "Settle directly: Dinner split" }));
      await user.click(screen.getByRole("button", { name: "Cancel" }));

      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(props.onSettleDirectly).not.toHaveBeenCalled();
    });

    it("says a pending request stays pending", async () => {
      const user = userEvent.setup();
      const debt = makeDebt({
        pendingSettlementAmount: "20",
        settlementRequests: [
          { id: "req-1", status: "pending", amount: "20", createdAt: "2026-11-01T12:00:00.000Z" } as Debt["settlementRequests"][number]
        ]
      });
      renderWithProviders(
        <PersonDebtDetail
          {...baseProps({ viewerUserId: "user-1", balance: makeBalance({ theyOweMe: [debt] }) })}
        />
      );

      await user.click(screen.getByRole("button", { name: "Settle directly: Dinner split" }));
      expect(screen.getByText(/Their pending settlement request stays pending/)).toBeInTheDocument();
    });

    it("is hidden for the debtor and for a fully paid debt", () => {
      const { rerender } = renderWithProviders(<PersonDebtDetail {...baseProps({ viewerUserId: "user-2" })} />);
      expect(screen.queryByRole("button", { name: /Settle directly/ })).not.toBeInTheDocument();

      const paid = makeDebt({ outstandingAmount: "0" });
      rerender(
        <PersonDebtDetail
          {...baseProps({ viewerUserId: "user-1", balance: makeBalance({ theyOweMe: [paid] }) })}
        />
      );
      expect(screen.queryByRole("button", { name: /Settle directly/ })).not.toBeInTheDocument();
    });
  });
});
