import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { FormDraft } from "../../../../types/common.types";
import type { Account } from "../../../../types/accounts.types";
import type { AccountDraft } from "../../types/accounts.types";
import { AccountGoalSection } from "../AccountGoalSection";

const draft = (values: Partial<AccountDraft>) =>
  ({
    values: { type: "savings", currency: "USD", goalAmount: "", goalDate: "", ...values },
    fieldErrors: {},
    changedKeys: [],
    setField: vi.fn(),
    revertField: vi.fn()
  }) as unknown as FormDraft<AccountDraft>;

const account = (overrides: Partial<Account> = {}) => ({ id: "a", type: "savings", currency: "USD", goalAmount: null, ...overrides }) as Account;

describe("AccountGoalSection", () => {
  it("offers a target amount and date", () => {
    render(<AccountGoalSection account={account()} draft={draft({})} />);
    expect(screen.getByLabelText("Target amount")).toBeInTheDocument();
    expect(screen.getByLabelText("Target date (optional)")).toHaveAttribute("type", "date");
  });

  it("is absent for a credit card draft", () => {
    const { container } = render(<AccountGoalSection account={account()} draft={draft({ type: "credit_card" })} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("warns that a currency change removes a stored goal", () => {
    render(<AccountGoalSection account={account({ goalAmount: "10" })} draft={draft({ currency: "MXN", goalAmount: "10" })} />);
    expect(screen.getByText(/Changing the currency removes the goal/)).toBeInTheDocument();
  });

  it("says before saving that a change to credit card removes the goal", () => {
    render(<AccountGoalSection account={account({ goalAmount: "10" })} draft={draft({ type: "credit_card" })} />);
    expect(screen.getByText("Changing to a credit card removes the savings goal.")).toBeInTheDocument();
    expect(screen.queryByLabelText("Target amount")).not.toBeInTheDocument();
  });

  it("explains that an archived account shows no progress", () => {
    render(<AccountGoalSection account={account({ isArchived: true, goalAmount: "10" })} draft={draft({ goalAmount: "10" })} />);
    expect(screen.getByText(/archived/i)).toBeInTheDocument();
  });
});
