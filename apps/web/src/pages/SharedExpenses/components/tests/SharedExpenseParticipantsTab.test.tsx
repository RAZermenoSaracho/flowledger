import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { describe, expect, it } from "vitest";
import { server } from "../../../../tests/mocks/server";
import { renderWithProviders } from "../../../../tests/utils/renderWithProviders";
import type { SharedExpense } from "../../../../types/sharedExpenses.types";
import { SharedExpenseParticipantsTab } from "../SharedExpenseParticipantsTab";

const API_URL = "http://localhost:4000";

const line = { participantName: "Sam", currency: "USD", shareAmount: "10", paidAmount: "0", status: "pending", acceptance: "accepted" };
const sharedExpense = {
  id: "se-1",
  transaction: { type: "income", expenseOffsetCategoryId: "their-food" },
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
});
