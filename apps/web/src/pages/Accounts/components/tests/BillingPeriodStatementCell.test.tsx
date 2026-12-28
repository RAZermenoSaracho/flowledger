import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import { makePeriod } from "../../../../tests/fixtures/creditCardBilling";
import { server } from "../../../../tests/mocks/server";
import { renderWithProviders } from "../../../../tests/utils/renderWithProviders";
import { BillingPeriodStatementCell } from "../BillingPeriodStatementCell";

const url = "http://localhost:4000/accounts/card-1/credit-card/periods/2027-02";
const enter = () => screen.getByRole("button", { name: /Enter bank amount for period 2027-02/ });
const input = () => screen.getByLabelText(/^Bank amount to avoid interest, period 2027-02/);

function capture(response: () => Response = () => HttpResponse.json(makePeriod())) {
  const bodies: unknown[] = [];
  server.use(
    http.patch(url, async ({ request }) => {
      bodies.push(await request.json());
      return response();
    })
  );
  return bodies;
}

const renderCell = (over: Parameters<typeof makePeriod>[0] = {}) =>
  renderWithProviders(<BillingPeriodStatementCell accountId="card-1" period={makePeriod(over)} currency="MXN" />);

const confirmed = { statementAmount: "10000", carriedForward: "-1000" };

describe("BillingPeriodStatementCell", () => {
  it("shows the calculated debt and offers entry for a closed period", () => {
    renderCell();
    expect(screen.getByText("MX$9,000.00")).toBeInTheDocument();
    expect(enter()).toBeInTheDocument();
    expect(screen.queryByText("Confirmed by you")).not.toBeInTheDocument();
  });

  it("offers nothing on the open period", () => {
    renderCell({ status: "open", closingDebt: null, remaining: null });
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("shows an amount stored on a period that is open again, as not applied, with a reset", async () => {
    const bodies = capture();
    renderCell({ status: "open", closingDebt: null, remaining: null, statementAmount: "10000" });
    expect(screen.getByText("MX$10,000.00")).toBeInTheDocument();
    expect(screen.getByText("Not applied until this period closes")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /(Edit|Enter) bank amount/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Reset bank amount for period 2027-02/ }));
    await waitFor(() => expect(bodies).toEqual([{ statementAmount: null }]));
  });

  it("words a positive difference as carried forward", () => {
    renderCell({ statementAmount: "8000", carriedForward: "1000" });
    expect(screen.getByText("MX$1,000.00").parentElement).toHaveTextContent("Difference carried forward MX$1,000.00");
  });

  it("saves the typed amount from the keyboard and returns focus, saying it is not the minimum payment", async () => {
    const bodies = capture();
    renderCell();
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    expect(input()).toHaveFocus();
    expect(screen.getByText(/not the minimum payment/i)).toHaveTextContent("payments dated after closing are subtracted automatically");
    await userEvent.type(input(), "10000.50{Enter}");

    await waitFor(() => expect(enter()).toHaveFocus());
    expect(bodies).toEqual([{ statementAmount: "10000.50" }]);
  });

  it.each(["1,000", "-5", "1.001"])("rejects %s without sending it", async (value) => {
    const bodies = capture();
    renderCell();
    await userEvent.click(enter());
    await userEvent.type(input(), `${value}{Enter}`);
    expect(screen.getByRole("alert")).toHaveTextContent("Enter an amount of 0 or more");
    expect(input()).toHaveAttribute("aria-invalid", "true");
    expect(bodies).toEqual([]);
  });

  it("sends nothing on Escape or an empty value", async () => {
    const bodies = capture();
    renderCell();
    await userEvent.click(enter());
    await userEvent.type(input(), "5{Escape}");
    await userEvent.click(enter());
    await userEvent.tab();
    expect(bodies).toEqual([]);
    expect(enter()).toBeInTheDocument();
  });

  it("shows the confirmed amount beside the calculated one and resets it with null", async () => {
    const bodies = capture();
    renderCell(confirmed);
    expect(screen.getByText("MX$9,000.00")).toBeInTheDocument();
    expect(screen.getByText("MX$10,000.00")).toBeInTheDocument();
    expect(screen.getByText("Confirmed by you")).toBeInTheDocument();
    expect(screen.getByText("MX$1,000.00").parentElement).toHaveTextContent("Bank asks MX$1,000.00 more than calculated");
    expect(screen.queryByText(/carried forward/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Reset bank amount for period 2027-02/ }));
    await waitFor(() => expect(bodies).toEqual([{ statementAmount: null }]));
  });

  it("keeps every amount on one line", () => {
    renderCell(confirmed);
    for (const amount of ["MX$9,000.00", "MX$10,000.00", "MX$1,000.00"]) {
      expect(screen.getByText(amount)).toHaveClass("whitespace-nowrap", "tabular-nums");
    }
  });

  it("shows the API error and keeps the typed value", async () => {
    capture(() => HttpResponse.json({ message: "Period is still open" }, { status: 400 }));
    renderCell();
    await userEvent.click(enter());
    await userEvent.type(input(), "100{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Period is still open");
    expect(input()).toHaveValue("100");
  });
});
