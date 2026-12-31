import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { OpeningBalanceHistory } from "../OpeningBalanceHistory";

describe("OpeningBalanceHistory", () => {
  it("shows each change with before and after values and links the imported transactions", () => {
    render(
      <MemoryRouter>
        <OpeningBalanceHistory
          account={{
            currency: "USD",
            openingBalance: {
              historyMayBeCountedTwice: false,
              balanceAsOf: "2026-03-10T12:00:00.000Z",
              changes: [
                { at: "2026-03-11T00:00:00.000Z", reason: "historical_import", before: "1000", after: "1050", transactionIds: ["t1"] }
              ]
            }
          }}
        />
      </MemoryRouter>
    );
    expect(screen.getByRole("listitem")).toHaveTextContent(/1,000.*to.*1,050/);
    expect(screen.getByRole("link", { name: "#1" })).toHaveAttribute("href", expect.stringContaining("t1"));
    expect(screen.getByText(/Bank balance fetched/)).toBeInTheDocument();
  });

  it("warns when the date of the bank balance is unknown", () => {
    render(
      <OpeningBalanceHistory
        account={{ currency: "USD", openingBalance: { balanceAsOf: null, historyMayBeCountedTwice: true, changes: [] } }}
      />
    );
    expect(screen.getByText(/may be counted twice/)).toBeInTheDocument();
  });

  it("renders nothing without a snapshot or edit", () => {
    const { container } = render(<OpeningBalanceHistory account={{ currency: "USD", openingBalance: null }} />);
    expect(container).toBeEmptyDOMElement();
  });
});
