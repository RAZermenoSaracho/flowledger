import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BudgetProgress } from "../BudgetProgress";

const figures = { currency: "USD", limit: "100", spent: "40", remaining: "60", percent: 40, partial: false };

describe("BudgetProgress", () => {
  it("states spent, limit, percent and remaining in text", () => {
    render(<BudgetProgress label="Food" figures={figures} />);
    expect(screen.getByText("$40.00 of $100.00 this month (40%)")).toBeInTheDocument();
    expect(screen.getByText("$60.00 remaining")).toBeInTheDocument();
    expect(screen.queryByText(/Partial/)).not.toBeInTheDocument();
  });

  it("clamps the bar for negative and over-limit spending while the text keeps the real figure", () => {
    const { rerender } = render(<BudgetProgress label="Food" figures={{ ...figures, spent: "-5", remaining: "105", percent: -5 }} />);
    expect(screen.getByRole("progressbar")).toHaveValue(0);
    rerender(<BudgetProgress label="Food" figures={{ ...figures, spent: "130", remaining: "-30", percent: 130 }} />);
    expect(screen.getByRole("progressbar")).toHaveValue(100);
    expect(screen.getByText("Over budget by $30.00")).toBeInTheDocument();
  });

  it("shows the API's note for a partial figure and keeps large amounts exact", () => {
    render(
      <BudgetProgress
        label="Food"
        figures={{ ...figures, limit: "12345678901234567.89", partial: true, note: "Partial figure: shared sentence." }}
      />
    );
    expect(screen.getByText("Partial figure: shared sentence.")).toBeInTheDocument();
    expect(screen.getByText(/\$12,345,678,901,234,567\.89/)).toBeInTheDocument();
  });
});
