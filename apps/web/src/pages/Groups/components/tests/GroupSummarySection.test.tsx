import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "../../../../tests/utils/renderWithProviders";
import { GroupSummarySection } from "../GroupSummarySection";

describe("GroupSummarySection", () => {
  it("renders income, expenses, and a positive balance in the positive color", () => {
    renderWithProviders(
      <GroupSummarySection summary={{ totalIncome: 1000, totalExpenses: 400, balance: 600 }} currency="USD" />
    );

    expect(screen.getByText("$1,000.00")).toBeInTheDocument();
    expect(screen.getByText("$400.00")).toBeInTheDocument();
    expect(screen.getByText("$600.00")).toHaveClass("text-pine");
  });

  it("renders a negative balance in the negative color", () => {
    renderWithProviders(
      <GroupSummarySection summary={{ totalIncome: 100, totalExpenses: 400, balance: -300 }} currency="USD" />
    );

    expect(screen.getByText("-$300.00")).toHaveClass("text-coral");
  });

  it("shows net expenses, negative when refunds exceed expenses", () => {
    renderWithProviders(
      <GroupSummarySection summary={{ totalIncome: 0, totalExpenses: -200, balance: 200 }} currency="USD" />
    );

    expect(screen.getByText("Net expenses").nextElementSibling).toHaveTextContent("-$200.00");
  });

  it("formats in the given currency", () => {
    renderWithProviders(
      <GroupSummarySection summary={{ totalIncome: 1000, totalExpenses: 400, balance: 600 }} currency="MXN" />
    );

    expect(screen.getByText("MX$1,000.00")).toBeInTheDocument();
  });
});
