import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import { server } from "../../../../tests/mocks/server";
import { renderWithProviders } from "../../../../tests/utils/renderWithProviders";
import { formatMoney } from "../../../../utils/currency";
import { setProfileTimeZone } from "../../../../utils/dateTime";
import type { SharedExpense } from "../../../../types/sharedExpenses.types";
import { SharedExpenseParticipantsTab } from "../SharedExpenseParticipantsTab";

const API_URL = "http://localhost:4000";

const line = { participantName: "Sam", currency: "USD", shareAmount: "10", paidAmount: "0", status: "pending", acceptance: "accepted" };
const sharedExpense = {
  id: "se-1",
  transaction: { type: "income", isRefund: true },
  participants: [
    { ...line, id: "mine", userId: "me", categoryId: "c-food" },
    { ...line, id: "other", userId: "u2", participantName: "Ana" }
  ]
} as unknown as SharedExpense;

describe("SharedExpenseParticipantsTab", () => {
  it("lets the viewer refile or clear only their own accepted share, with expense categories for a refund", async () => {
    const bodies: unknown[] = [];
    server.use(
      http.get(`${API_URL}/categories`, () =>
        HttpResponse.json({
          categories: [
            { id: "c-food", name: "Food", type: "expense" },
            { id: "c-pay", name: "Pay", type: "income" }
          ]
        })
      ),
      http.get(`${API_URL}/groups`, () => HttpResponse.json({ groups: [] })),
      http.post(`${API_URL}/shared-expenses/se-1/accept`, async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({});
      })
    );
    renderWithProviders(<SharedExpenseParticipantsTab sharedExpense={sharedExpense} currentUserId="me" />);

    await screen.findAllByRole("option", { name: "Food" });
    expect(screen.queryByRole("option", { name: "Pay" })).not.toBeInTheDocument();
    for (const select of screen.getAllByRole("combobox", { name: "Your category" })) expect(select).toHaveValue("c-food");
    await userEvent.selectOptions(screen.getAllByRole("combobox", { name: "Your category" })[0]!, "");
    await waitFor(() => expect(bodies).toEqual([{ participantId: "mine", categoryId: null }]));
  });

  it("shows a move with each amount in its own currency", () => {
    const corrections = [{ at: "2026-01-02T00:00:00.000Z", from: "50", fromCurrency: "USD", to: "900", currency: "MXN", ceiling: "0" }];
    const moved = { ...sharedExpense, participants: [{ ...line, id: "other", userId: "u2", corrections }] } as unknown as SharedExpense;
    renderWithProviders(<SharedExpenseParticipantsTab sharedExpense={moved} currentUserId="me" />);

    expect(screen.getAllByText((text) => text.includes(`${formatMoney("50", "USD")} → ${formatMoney("900", "MXN")}`), { normalizer: (t) => t })).not.toHaveLength(0);
  });

  it("shows recorded instants in the user's time zone", () => {
    setProfileTimeZone("America/Mexico_City");
    const at = "2026-12-31T04:00:00.000Z";
    const deleted = {
      ...sharedExpense,
      originTransactionDeleted: true,
      originDate: "2026-12-31T05:00:00.000Z",
      originTransactionDeletedAt: "2026-12-31T05:30:00.000Z",
      participants: [{ ...line, id: "other", userId: "u2", corrections: [{ at, from: "50", to: "90", currency: "USD", ceiling: "0" }] }]
    } as unknown as SharedExpense;
    renderWithProviders(<SharedExpenseParticipantsTab sharedExpense={deleted} currentUserId="me" />);

    const local = (iso: string) =>
      new Date(iso).toLocaleString(undefined, { year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Mexico_City" });
    expect(document.body.textContent).toContain(`${local(at)}: `);
    expect(document.body.textContent).toContain(`Original date: ${local(deleted.originDate!)}`);
    expect(document.body.textContent).toContain(local(deleted.originTransactionDeletedAt!));
    setProfileTimeZone(null);
  });
});
