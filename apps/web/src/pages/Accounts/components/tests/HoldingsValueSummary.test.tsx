import type { HoldingsValuation } from "@flowledger/shared";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { HoldingsValueSummary } from "../HoldingsValueSummary";

function valuation(overrides: Partial<HoldingsValuation> = {}): HoldingsValuation {
  return {
    status: "complete",
    currency: "USD",
    cash: "0.00",
    value: "1500",
    missingCount: 0,
    holdingCount: 2,
    outdatedAsOf: null,
    ...overrides
  };
}

describe("HoldingsValueSummary", () => {
  it("shows the cash in the total, and says when it is negative", () => {
    const { rerender } = render(<HoldingsValueSummary valuation={valuation({ cash: "300" })} />);
    expect(screen.getByText("Cash")).toBeInTheDocument();
    expect(screen.getByText("$300.00")).toBeInTheDocument();
    expect(screen.queryByText(/Negative cash/)).not.toBeInTheDocument();
    rerender(<HoldingsValueSummary valuation={valuation({ cash: "-100.00" })} />);
    expect(screen.getByText(/Negative cash/)).toBeInTheDocument();
  });

  it("renders only the total value", () => {
    render(<HoldingsValueSummary valuation={valuation()} />);
    expect(screen.getByText("Total value")).toBeInTheDocument();
    expect(screen.getByText("$1,500.00")).toBeInTheDocument();
    expect(screen.queryByText("Net deposited")).not.toBeInTheDocument();
    expect(screen.queryByText(/Partial|No holdings/)).not.toBeInTheDocument();
  });

  it("notes the holdings without a value when partial", () => {
    const { rerender } = render(
      <HoldingsValueSummary valuation={valuation({ status: "partial", missingCount: 2 })} />
    );
    expect(screen.getByText(/Partial.*2 holdings without a value/)).toBeInTheDocument();
    rerender(
      <HoldingsValueSummary valuation={valuation({ status: "partial", missingCount: 1 })} />
    );
    expect(screen.getByText(/1 holding without a value/)).toBeInTheDocument();
  });

  it("says when the total is not current, and only then", () => {
    const { rerender } = render(<HoldingsValueSummary valuation={valuation()} />);
    expect(screen.queryByText(/not current/)).not.toBeInTheDocument();
    rerender(<HoldingsValueSummary valuation={valuation({ outdatedAsOf: "2026-11-16T07:00:00Z" })} />);
    expect(screen.getByText(/price that is not current/)).toBeInTheDocument();
    expect(screen.getByText(/Prices as of 2026\/11\//)).toBeInTheDocument();
  });

  it("notes an empty account", () => {
    render(
      <HoldingsValueSummary
        valuation={valuation({ status: "empty", value: "0", holdingCount: 0 })}
      />
    );
    expect(screen.getAllByText("$0.00")).toHaveLength(2);
    expect(screen.getByText("No holdings yet")).toBeInTheDocument();
  });
});
