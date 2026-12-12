import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../../tests/utils/renderWithProviders";
import type { ListSelection } from "../../../../types/common.types";
import type { Debt } from "../../../../types/debts.types";
import { DebtTable } from "../DebtTable";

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

function baseProps(overrides: Partial<Parameters<typeof DebtTable>[0]> = {}) {
  return {
    title: "They Owe Me",
    debts: [makeDebt()],
    selection: makeSelection(),
    emptyText: "Nothing here.",
    ...overrides
  };
}

describe("DebtTable", () => {
  it("renders the title and each debt's title/amount/status", () => {
    renderWithProviders(<DebtTable {...baseProps()} />);
    expect(screen.getByText("They Owe Me")).toBeInTheDocument();
    expect(screen.getByText("Dinner split")).toBeInTheDocument();
    expect(screen.getByText("$60.00")).toBeInTheDocument();
    expect(screen.getByText("Partial")).toBeInTheDocument();
  });

  it("shows emptyText when there are no debts", () => {
    renderWithProviders(<DebtTable {...baseProps({ debts: [] })} />);
    expect(screen.getByText("Nothing here.")).toBeInTheDocument();
  });

  it("toggles the selection when a row's checkbox is clicked", async () => {
    const user = userEvent.setup();
    const props = baseProps();
    renderWithProviders(<DebtTable {...props} />);

    await user.click(screen.getByRole("checkbox", { name: "Select Dinner split" }));

    expect(props.selection.toggle).toHaveBeenCalledWith("debt-1", ["debt-1"]);
  });

  it("passes every visible row id as the toggle window", async () => {
    const props = baseProps({ debts: [makeDebt({ id: "a" }), makeDebt({ id: "b" })] });
    renderWithProviders(<DebtTable {...props} />);

    await userEvent.click(screen.getAllByRole("checkbox")[2]!);

    expect(props.selection.toggle).toHaveBeenCalledWith("b", ["a", "b"]);
  });

  it("selects only the selectable rows from the select-all header checkbox", async () => {
    const props = baseProps({
      debts: [makeDebt({ id: "a" }), makeDebt({ id: "b" })],
      selectableDebts: [makeDebt({ id: "a" })]
    });
    renderWithProviders(<DebtTable {...props} />);

    await userEvent.click(screen.getByRole("checkbox", { name: "Select all" }));

    expect(props.selection.setWindow).toHaveBeenCalledWith(["a"], true);
  });

  it("shows the select-all checkbox as checked or indeterminate from the selection", () => {
    const debts = [makeDebt({ id: "a" }), makeDebt({ id: "b" })];
    const { rerender } = renderWithProviders(
      <DebtTable {...baseProps({ debts, selection: makeSelection(["a"]) })} />
    );
    const header = screen.getByRole("checkbox", { name: "Select all" }) as HTMLInputElement;
    expect(header.checked).toBe(false);
    expect(header.indeterminate).toBe(true);

    rerender(<DebtTable {...baseProps({ debts, selection: makeSelection(["a", "b"]) })} />);
    expect(header.checked).toBe(true);
    expect(header.indeterminate).toBe(false);
  });

  it("disables a debt's checkbox when it isn't in selectableDebts", () => {
    renderWithProviders(<DebtTable {...baseProps({ selectableDebts: [] })} />);
    expect(screen.getByRole("checkbox", { name: "Select Dinner split" })).toBeDisabled();
  });

  it("renders no checkboxes or selection column without a selection", () => {
    renderWithProviders(<DebtTable {...baseProps({ selection: undefined })} />);
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Select" })).not.toBeInTheDocument();
  });

  it("has no table-level select toggle", () => {
    renderWithProviders(<DebtTable {...baseProps()} />);
    expect(screen.queryByRole("button", { name: /select all|clear selection/i })).not.toBeInTheDocument();
  });

  it("links a creditor row with a pending request to the approvals sub-tab", () => {
    const debt = makeDebt({
      pendingSettlementAmount: "20",
      settlementRequests: [{ id: "req-1", status: "pending", amount: "20" } as Debt["settlementRequests"][number]]
    });
    renderWithProviders(
      <DebtTable {...baseProps({ debts: [debt], selection: undefined, viewerUserId: "user-1" })} />
    );
    expect(screen.getByRole("link", { name: "Awaiting your approval" })).toHaveAttribute(
      "href",
      "/debts?tab=settlementRequests&settlementSub=forMe&settlementId=req-1"
    );
  });

  it("highlights the row matching highlightedDebtId", () => {
    renderWithProviders(<DebtTable {...baseProps({ highlightedDebtId: "debt-1" })} />);
    expect(document.getElementById("debt-debt-1")).toHaveClass("border-pine");
  });

  it("renders a Settlement column and per-row action only when renderAction is provided", () => {
    renderWithProviders(
      <DebtTable {...baseProps({ renderAction: () => <button>Request settlement</button> })} />
    );
    expect(screen.getAllByText("Settlement").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Request settlement" })).toBeInTheDocument();
  });

  it("omits the Settlement column when renderAction is not provided", () => {
    renderWithProviders(<DebtTable {...baseProps()} />);
    expect(screen.queryByText("Settlement")).not.toBeInTheDocument();
  });

  it("links each debt to its shared expense by id", () => {
    renderWithProviders(
      <DebtTable
        {...baseProps({
          debts: [
            makeDebt({ id: "d1", sharedExpenseId: "se-real-1" }),
            makeDebt({ id: "d2", sharedExpenseId: "se-real-2" })
          ]
        })}
      />
    );
    const links = screen.getAllByRole("link", { name: /^View shared expense/ });
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/debts/shared-expenses/se-real-1",
      "/debts/shared-expenses/se-real-2"
    ]);
  });

  it("omits the shared expense link when the debt has no id", () => {
    renderWithProviders(
      <DebtTable {...baseProps({ debts: [makeDebt({ sharedExpenseId: "" })] })} />
    );
    expect(
      screen.queryByRole("link", { name: /^View shared expense/ })
    ).not.toBeInTheDocument();
  });
});
