import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import type { Account } from "../../../../types/accounts.types";
import { AccountListItem } from "../AccountListItem";

function makeAccount(overrides: Partial<Account> = {}): Account {
  return {
    id: "acc-1",
    name: "Checking",
    type: "checking",
    currency: "USD",
    initialBalance: "500",
    currentBalance: "500",
    isArchived: false,
    source: "manual",
    createdAt: "2024-01-01T00:00:00.000Z",
    updatedAt: "2024-01-01T00:00:00.000Z",
    ...overrides
  };
}

function renderItem(account: Account, preferredCurrency: string | null = null) {
  return render(
    <MemoryRouter>
      <AccountListItem
        account={account}
        preferredCurrency={preferredCurrency}
      />
    </MemoryRouter>
  );
}

describe("AccountListItem", () => {
  it("links to the account view", () => {
    renderItem(makeAccount());
    expect(screen.getByRole("link")).toHaveAttribute("href", "/accounts/acc-1");
  });

  it("renders name, source badge, type label/currency, and FlowLedger balance", () => {
    renderItem(makeAccount());
    expect(screen.getByText("Checking")).toBeInTheDocument();
    expect(screen.getByText("Manual")).toBeInTheDocument();
    expect(screen.getByText(/Checking \/ debit · USD/)).toBeInTheDocument();
    expect(screen.getByText(/FlowLedger balance/)).toHaveTextContent("FlowLedger balance $500.00");
    expect(screen.getByText("$500.00")).toHaveClass("whitespace-nowrap");
  });

  it("shows 'Synced' badge and 'Archived' badge appropriately", () => {
    renderItem(makeAccount({ source: "synced", isArchived: true }));
    expect(screen.getByText("Synced")).toBeInTheDocument();
    expect(screen.getByText("Archived")).toBeInTheDocument();
  });

  it("shows a negative balance in the negative color", () => {
    renderItem(makeAccount({ currentBalance: "-50" }));
    expect(screen.getByText(/FlowLedger balance/)).toHaveClass("text-coral");
    expect(screen.getByText(/FlowLedger balance/)).toHaveTextContent("FlowLedger balance -$50.00");
  });

  it("shows the identifier when present", () => {
    renderItem(makeAccount({ identifier: "****1234" }));
    expect(screen.getByText("****1234")).toBeInTheDocument();
  });

  it("shows the preferred-currency balance only when currencies differ and a converted value exists", () => {
    renderItem(makeAccount({ currentBalanceInPreferredCurrency: 450 }), "EUR");
    expect(screen.getByText("€450.00")).toBeInTheDocument();
  });

  it("says when the converted value is unavailable or uses a price that is not current", () => {
    const base = { name: "Coins", currency: "XMR", currentBalance: "2", source: "manual", id: "a1", type: "cash" };
    renderItem({ ...base, currentBalanceInPreferredCurrency: null, rateStatus: "unavailable" } as never, "USD");
    renderItem({ ...base, currentBalanceInPreferredCurrency: 30, rateStatus: "outdated", rateAsOf: "2026-12-20T10:05:00" } as never, "USD");

    expect(screen.getByText("Price unavailable (USD)")).toBeInTheDocument();
    expect(screen.getByText(/30\.00 \(not current, price from 2026\/12\/20 10:05\)/)).toBeInTheDocument();
  });

  it("omits the preferred-currency balance when it matches the account currency", () => {
    renderItem(makeAccount({ currentBalanceInPreferredCurrency: 450 }), "USD");
    expect(screen.queryByText("$450.00")).not.toBeInTheDocument();
  });
});

describe("AccountListItem holdings value", () => {
  const valuation = {
    currency: "USD",
    cash: "0.00",
    value: "1600",
    status: "complete" as const,
    missingCount: 0,
    holdingCount: 2,
    outdatedAsOf: null
  };

  it("says when the account's cash is negative", () => {
    renderItem(makeAccount({ holdingsValuation: { ...valuation, cash: "-100.00" } }));
    expect(screen.getByText(/Negative cash: -\$100\.00/)).toBeInTheDocument();
  });

  it("shows only the total value, not the ledger balance, for a holdings account", () => {
    renderItem(
      makeAccount({
        type: "investment",
        holdingsValuation: valuation,
        currentBalanceInPreferredCurrency: 450
      }),
      "EUR"
    );
    expect(screen.getByText(/Total value/)).toHaveTextContent("Total value $1,600.00");
    expect(screen.queryByText(/FlowLedger balance/)).not.toBeInTheDocument();
    expect(screen.queryByText(/450/)).not.toBeInTheDocument();
  });

  it("says when the total is not current, and only then", () => {
    const { unmount } = renderItem(makeAccount({ holdingsValuation: valuation }));
    expect(screen.queryByText(/not current/)).not.toBeInTheDocument();
    unmount();
    renderItem(makeAccount({ holdingsValuation: { ...valuation, outdatedAsOf: "2026-11-16T07:00:00Z" } }));
    expect(screen.getByText(/price that is not current/)).toBeInTheDocument();
    expect(screen.getByText(/Prices as of 2026\/11\//)).toBeInTheDocument();
  });

  it("labels a partial value and an empty account", () => {
    const { unmount } = renderItem(
      makeAccount({ holdingsValuation: { ...valuation, status: "partial", missingCount: 1 } })
    );
    expect(screen.getByText("Partial")).toBeInTheDocument();
    unmount();
    renderItem(
      makeAccount({
        holdingsValuation: { ...valuation, value: "0", status: "empty", holdingCount: 0 }
      })
    );
    expect(screen.getByText(/Total value/)).toHaveTextContent("$0.00");
    expect(screen.getByText("No holdings yet")).toBeInTheDocument();
  });

  it("renders the ledger balance without holdings", () => {
    renderItem(makeAccount({ holdingsValuation: null }));
    expect(screen.getByText(/FlowLedger balance/)).toBeInTheDocument();
    expect(screen.queryByText(/Total value/)).not.toBeInTheDocument();
  });

  it("shows savings goal progress only when the account has a goal", () => {
    const { unmount } = renderItem(makeAccount({ goal: null }));
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    unmount();

    renderItem(
      makeAccount({
        goal: {
          target: "1000", targetDate: null, current: "500", remaining: "500", percent: 50,
          requiredPerMonth: null, reached: false, overdue: false, partial: false
        }
      })
    );
    expect(screen.getByRole("progressbar").parentElement).toHaveTextContent("Goal: $500.00 of $1,000.00 (50%)");
  });
});
