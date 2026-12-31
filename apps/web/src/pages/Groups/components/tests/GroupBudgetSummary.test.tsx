import { render, screen } from "@testing-library/react";
import { renderWithProviders } from "../../../../tests/utils/renderWithProviders";
import { describe, expect, it } from "vitest";
import { GroupBudgetSummary } from "../GroupBudgetSummary";

const empty = { month: "2026-12", timeZone: "America/Mexico_City", currency: null, budgets: [], total: null, unbudgeted: null, spending: null, pending: [] };

describe("GroupBudgetSummary", () => {
  it("words the missing currency for a member without asking them to set it", () => {
    render(<GroupBudgetSummary groupId="group-1" data={empty} failed={false} canManage={false} />);

    expect(screen.getByText(/which a group admin has not set yet/)).toBeInTheDocument();
  });

  it("says when the figures lost a deleted account's currency", () => {
    render(<GroupBudgetSummary groupId="group-1" data={{ ...empty, currency: "MXN", disclosures: ["deleted_account_currency_unknown"] }} failed={false} canManage />);

    expect(screen.getByText(/came from a deleted account whose currency was not kept/)).toBeInTheDocument();
  });

  it("says which time zone the month follows", () => {
    render(<GroupBudgetSummary groupId="group-1" data={{ ...empty, currency: "MXN" }} failed={false} canManage />);

    expect(screen.getByText(/America\/Mexico_City/)).toBeInTheDocument();
  });

  it("says when the figures could not be loaded", () => {
    render(<GroupBudgetSummary groupId="group-1" failed canManage />);

    expect(screen.getByRole("alert")).toHaveTextContent("Budget progress is unavailable.");
  });

  it("shows spending with its partial note when no category has a limit", () => {
    const figures = { currency: "MXN", spent: "250", partial: true, note: "Partial figure." };
    renderWithProviders(<GroupBudgetSummary groupId="group-1" data={{ ...empty, currency: "MXN", unbudgeted: figures }} failed={false} canManage />);

    expect(screen.getByText("No category has a limit yet.")).toBeInTheDocument();
    expect(screen.getByText(/Outside budget limits:/)).toHaveTextContent("250");
    expect(screen.getByText("Partial figure.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "How is Outside budget limits calculated?" })).toBeInTheDocument();
  });

  it("says unknown, never zero or unspent, when nothing could be converted", () => {
    const figures = { currency: "MXN", spent: null, partial: true };
    const total = { ...figures, limit: "5000", remaining: null, percent: null };
    renderWithProviders(<GroupBudgetSummary groupId="group-1" data={{ ...empty, currency: "MXN", total, spending: figures }} failed={false} canManage />);

    expect(screen.getByText(/All group spending:/)).toHaveTextContent("Unknown");
    expect(screen.getByText(/of .* this month/)).toHaveTextContent(/^Unknown of/);
    expect(screen.queryByText(/remaining/)).not.toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(screen.getByText(/The sum of the category cards below/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "How is All group spending calculated?" })).toBeInTheDocument();
  });
});
