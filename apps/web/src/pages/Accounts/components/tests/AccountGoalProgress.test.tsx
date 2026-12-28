import { render, screen } from "@testing-library/react";
import type { SavingsGoalProgress } from "@flowledger/shared";
import { describe, expect, it } from "vitest";
import { AccountGoalProgress } from "../AccountGoalProgress";

const goal: SavingsGoalProgress = {
  target: "1000",
  targetDate: "2028-03-15",
  current: "250",
  remaining: "750",
  percent: 25,
  requiredPerMonth: "50",
  reached: false,
  overdue: false,
  partial: false,
};

const show = (overrides: Partial<SavingsGoalProgress> = {}) =>
  render(<AccountGoalProgress goal={{ ...goal, ...overrides }} currency="USD" />);

describe("AccountGoalProgress", () => {
  it("states saved, target, percent, remaining and the monthly amount", () => {
    const { container } = show();
    expect(container).toHaveTextContent("Goal: $250.00 of $1,000.00 (25%)");
    expect(container).toHaveTextContent(/\$750\.00 to go · needs \$50\.00 per month until .*2028/);
    expect(screen.getByText("$1,000.00")).toHaveClass("whitespace-nowrap");
    expect(screen.getByRole("progressbar", { name: "Savings goal progress" })).toHaveValue(25);
    expect(screen.queryByText(/Partial|Outdated/)).not.toBeInTheDocument();
  });

  it("says when the goal is reached and caps the bar", () => {
    show({ current: "1500", remaining: "0", percent: 150, requiredPerMonth: null, reached: true });
    expect(screen.getByText("Goal reached")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveValue(100);
  });

  it("says in words that the date passed", () => {
    const { container } = show({ targetDate: "2020-01-01", requiredPerMonth: null, overdue: true });
    expect(container).toHaveTextContent(/\$750\.00 to go · the target date .*2020 has passed/);
  });

  it("labels partial and outdated values", () => {
    render(<AccountGoalProgress goal={{ ...goal, partial: true }} currency="USD" outdatedAsOf="2026-11-16T07:00:00Z" />);
    expect(screen.getByText(/Partial:/)).toBeInTheDocument();
    expect(screen.getByText(/price that is not current/)).toBeInTheDocument();
    expect(screen.getByText(/Prices as of 2026\/11\//)).toBeInTheDocument();
  });
});
