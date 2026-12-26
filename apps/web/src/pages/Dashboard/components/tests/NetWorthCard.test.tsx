import type { UseQueryResult } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import type { FinancialOverview } from "@flowledger/shared";
import { describe, expect, it } from "vitest";
import { NetWorthCard } from "../NetWorthCard";

const query = (value: Partial<UseQueryResult<FinancialOverview>>) =>
  ({ isError: false, data: undefined, ...value }) as UseQueryResult<FinancialOverview>;

describe("NetWorthCard", () => {
  it("shows no figure while loading or after an error", () => {
    const { rerender } = render(<NetWorthCard query={query({})} />);
    expect(screen.getByText("Loading...")).toBeInTheDocument();

    rerender(<NetWorthCard query={query({ isError: true })} />);
    expect(screen.getByText("Net worth could not be loaded.")).toBeInTheDocument();
    expect(screen.queryByText(/\$/)).not.toBeInTheDocument();
  });

  it.each([
    [["stale_prices"], true],
    [[], false]
  ] as const)("says net worth includes an outdated price only with %j", (disclosures, shown) => {
    const data = {
      currency: "USD",
      netWorth: { status: "ok", total: 10, accounts: 10, owedToMe: 0, iOwe: 0, partial: false, excluded: [], awaitingAcceptance: 0 },
      savingsRate: { status: "no_data", month: "2026-10" },
      disclosures: [...disclosures]
    } as FinancialOverview;
    render(<NetWorthCard query={query({ data })} />);
    expect(screen.queryByText(/outdated price/) !== null).toBe(shown);
  });
});
