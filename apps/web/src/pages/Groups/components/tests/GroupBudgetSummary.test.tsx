import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { GroupBudgetSummary } from "../GroupBudgetSummary";

const empty = { month: "2026-12", timeZone: "America/Mexico_City", currency: null, budgets: [], total: null, unbudgeted: null, spending: null, pending: [] };

describe("GroupBudgetSummary", () => {
  it("words the missing currency for a member without asking them to set it", () => {
    render(<GroupBudgetSummary data={empty} failed={false} canManage={false} />);

    expect(screen.getByText(/which a group admin has not set yet/)).toBeInTheDocument();
  });

  it("says which time zone the month follows", () => {
    render(<GroupBudgetSummary data={{ ...empty, currency: "MXN" }} failed={false} canManage />);

    expect(screen.getByText(/America\/Mexico_City/)).toBeInTheDocument();
  });

  it("says when the figures could not be loaded", () => {
    render(<GroupBudgetSummary failed canManage />);

    expect(screen.getByRole("alert")).toHaveTextContent("Budget progress is unavailable.");
  });

  it("shows spending with its partial note when no category has a limit", () => {
    const figures = { currency: "MXN", spent: "250", partial: true, note: "Partial figure." };
    render(<GroupBudgetSummary data={{ ...empty, currency: "MXN", unbudgeted: figures }} failed={false} canManage />);

    expect(screen.getByText("No category has a limit yet.")).toBeInTheDocument();
    expect(screen.getByText(/Outside budget limits:/)).toHaveTextContent("250");
    expect(screen.getByText("Partial figure.")).toBeInTheDocument();
  });
});
