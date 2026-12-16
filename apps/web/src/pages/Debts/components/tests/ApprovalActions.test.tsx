import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it, vi } from "vitest";
import { server } from "../../../../tests/mocks/server";
import { renderWithProviders } from "../../../../tests/utils/renderWithProviders";
import type { Account } from "../../../../types/accounts.types";
import type { Category } from "../../../../types/categories.types";
import type { Debt, SettlementRequest } from "../../../../types/debts.types";
import { ApprovalActions } from "../ApprovalActions";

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
    name: "Reimbursements",
    type: "income",
    isArchived: false,
    createdAt: "",
    updatedAt: "",
    ...overrides
  };
}

function makeRequest(overrides: Partial<SettlementRequest> = {}): SettlementRequest {
  return {
    id: "sr-1",
    sharedExpenseParticipantId: "debt-1",
    debtorUserId: "user-2",
    creditorUserId: "user-1",
    amount: "50",
    status: "pending",
    sharedExpenseParticipant: {
      currency: "USD",
      sharedExpense: { transaction: { type: "expense" } }
    } as unknown as Debt,
    createdAt: "",
    updatedAt: "",
    ...overrides
  };
}

function baseProps(overrides: Partial<Parameters<typeof ApprovalActions>[0]> = {}) {
  return {
    request: makeRequest(),
    accounts: [makeAccount()],
    incomeCategories: [makeCategory()],
    expenseOffsetCategories: [makeCategory({ id: "cat-expense", type: "expense" })],
    draft: { accountAmount: "", accountId: "", categoryId: "", expenseOffsetCategoryId: "" },
    isActing: false,
    onDraftChange: vi.fn(),
    onApprove: vi.fn(),
    onReject: vi.fn(),
    ...overrides
  };
}

const API = "http://localhost:4000";

function previewBody(overrides: Record<string, unknown> = {}) {
  return {
    preview: {
      settlementRequestId: "sr-1",
      amount: "50",
      currency: "USD",
      own: {
        name: "Settlement: Dinner",
        amount: "50",
        currency: "USD",
        account: { id: "acc-1", name: "Checking", currency: "USD" },
        accountAmount: "50",
        category: { id: "cat-1", name: "Reimbursements" },
        expenseOffsetCategory: null
      },
      counterparty: { role: "debtor", user: { id: "user-2", username: "bob", nickname: null, displayName: null }, amount: "50", currency: "USD" },
      debt: { outstandingBefore: "100", outstandingAfter: "50", statusAfter: "partial" },
      blockers: [],
      ...overrides
    }
  };
}
const filledDraft = { accountAmount: "", accountId: "acc-1", categoryId: "cat-1", expenseOffsetCategoryId: "" };

describe("ApprovalActions", () => {
  it("states that approval automatically creates two real transactions", () => {
    renderWithProviders(<ApprovalActions {...baseProps()} />);
    expect(screen.getByText(/creates two real transactions automatically/i)).toBeInTheDocument();
  });

  it("previews the creditor's own income and only the requester's expense amount", async () => {
    server.use(http.get(`${API}/settlements/sr-1/approval-preview`, () => HttpResponse.json(previewBody())));
    renderWithProviders(<ApprovalActions {...baseProps({ draft: filledDraft })} />);

    expect(await screen.findByText(/Your income: \$50\.00 into Checking/)).toBeInTheDocument();
    expect(screen.getByText(/expense: \$50\.00 from their own account/)).toBeInTheDocument();
    expect(screen.getByText(/their account details are private/)).toBeInTheDocument();
  });

  it("shows blockers as alerts and disables approval while any exist", async () => {
    server.use(
      http.get(`${API}/settlements/sr-1/approval-preview`, () =>
        HttpResponse.json(previewBody({ own: null, blockers: [{ side: "requester", message: "The requester's source account is no longer available. Reject this request and ask them to submit a new one." }] }))
      )
    );
    renderWithProviders(<ApprovalActions {...baseProps({ draft: filledDraft })} />);

    expect(await screen.findByText(/source account is no longer available/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Approve and create transactions" })).toBeDisabled();
  });

  it("does not request a preview until an account and category are chosen", () => {
    renderWithProviders(<ApprovalActions {...baseProps()} />);
    expect(screen.queryByLabelText("Transactions created on approval")).not.toBeInTheDocument();
  });

  it("renders account/category selects with 'Select account'/'Select category' placeholders", () => {
    renderWithProviders(<ApprovalActions {...baseProps()} />);
    expect(screen.getByLabelText("Deposit account")).toBeInTheDocument();
    expect(screen.getByLabelText("Income category")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Checking" })).toBeInTheDocument();
  });

  it("enables the offset category select only for an expense-originated request", () => {
    renderWithProviders(<ApprovalActions {...baseProps()} />);
    expect(screen.getByLabelText("Offset category")).not.toBeDisabled();
  });

  it("disables the offset category select for a non-expense-originated request", () => {
    renderWithProviders(
      <ApprovalActions
        {...baseProps({
          request: makeRequest({
            sharedExpenseParticipant: {
              sharedExpense: { transaction: { type: "income" } }
            } as unknown as Debt
          })
        })}
      />
    );
    expect(screen.getByLabelText("Offset category")).toBeDisabled();
  });

  it("calls onDraftChange when a field changes", async () => {
    const user = userEvent.setup();
    const props = baseProps();
    renderWithProviders(<ApprovalActions {...props} />);

    await user.selectOptions(screen.getByLabelText("Deposit account"), "acc-1");

    expect(props.onDraftChange).toHaveBeenCalledWith("accountId", "acc-1");
  });

  it("disables Approve until both account and category are set", () => {
    renderWithProviders(<ApprovalActions {...baseProps()} />);
    expect(screen.getByRole("button", { name: "Approve and create transactions" })).toBeDisabled();
  });

  it("enables Approve once account and category are set, calling onApprove on submit", async () => {
    const user = userEvent.setup();
    server.use(http.get(`${API}/settlements/sr-1/approval-preview`, () => HttpResponse.json(previewBody())));
    const props = baseProps({ draft: filledDraft });
    renderWithProviders(<ApprovalActions {...props} />);
    await screen.findByLabelText("Transactions created on approval");

    expect(screen.getByRole("button", { name: "Approve and create transactions" })).not.toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Approve and create transactions" }));

    expect(props.onApprove).toHaveBeenCalled();
  });

  it("calls onReject when Reject is clicked", async () => {
    const user = userEvent.setup();
    const props = baseProps();
    renderWithProviders(<ApprovalActions {...props} />);

    await user.click(screen.getByRole("button", { name: "Reject" }));

    expect(props.onReject).toHaveBeenCalledOnce();
  });

  it("disables both actions while isActing", () => {
    renderWithProviders(<ApprovalActions {...baseProps({ isActing: true })} />);
    expect(screen.getByRole("button", { name: "Approve and create transactions" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Reject" })).toBeDisabled();
  });

  it("shows the server's approval error on the card", () => {
    renderWithProviders(
      <ApprovalActions {...baseProps({ error: "Settlement request exceeds the remaining balance of 10 USD" })} />
    );
    expect(screen.getByRole("alert")).toHaveTextContent("remaining balance of 10 USD");
  });

  it("shows no alert without an error", () => {
    renderWithProviders(<ApprovalActions {...baseProps()} />);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});

describe("ApprovalActions archived accounts", () => {
  it.each([
    ["archived account hidden", { isArchived: true }, false],
    ["restored account offered again", { isArchived: false }, true]
  ])("%s in the deposit account select", (_name, overrides, offered) => {
    renderWithProviders(
      <ApprovalActions {...baseProps({ accounts: [makeAccount(), makeAccount({ id: "acc-2", name: "Old", ...overrides })] })} />
    );
    const names = within(screen.getByLabelText("Deposit account")).getAllByRole("option").map((o) => o.textContent);
    expect(names.includes("Old")).toBe(offered);
    expect(names).toContain("Checking");
  });
});
