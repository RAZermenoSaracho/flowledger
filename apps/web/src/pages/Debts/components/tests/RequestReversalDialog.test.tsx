import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { server } from "../../../../tests/mocks/server";
import { renderWithProviders } from "../../../../tests/utils/renderWithProviders";
import { RequestReversalDialog } from "../RequestReversalDialog";
import { settlement, ownTransaction } from "./reversalFixtures";

const API = "http://localhost:4000";

describe("RequestReversalDialog", () => {
  it.each([false, true])(
    "sends explicit transaction consent %s",
    async (checked) => {
      let body: unknown;
      const close = vi.fn();
      server.use(
        http.get(`${API}/transactions/tx-own`, () =>
          HttpResponse.json({ transaction: ownTransaction })
        ),
        http.post(`${API}/settlements/sr-1/reversal`, async ({ request }) => {
          body = await request.json();
          return HttpResponse.json({ reversal: {} }, { status: 201 });
        })
      );
      renderWithProviders(
        <RequestReversalDialog
          request={settlement()}
          viewerUserId="creditor"
          onClose={close}
        />
      );
      expect(
        screen.getByText("Nothing changes until the other person approves the reversal.")
      ).toBeInTheDocument();
      expect(
        await screen.findByText(/Your transaction: Dinner payment/)
      ).toHaveTextContent("40.00");
      const checkbox = screen.getByRole("checkbox");
      expect(checkbox).not.toBeChecked();
      if (checked) await userEvent.click(checkbox);
      await userEvent.click(
        screen.getByRole("button", { name: "Request reversal" })
      );
      await waitFor(() =>
        expect(body).toEqual({ removeMyTransaction: checked })
      );
      await waitFor(() => expect(close).toHaveBeenCalled());
    }
  );

  it("hides consent without an own transaction and shows server errors inline", async () => {
    server.use(
      http.post(`${API}/settlements/sr-1/reversal`, () =>
        HttpResponse.json(
          { message: "A reversal is already pending" },
          { status: 409 }
        )
      )
    );
    renderWithProviders(
      <RequestReversalDialog
        request={settlement()}
        viewerUserId="debtor"
        onClose={() => {}}
      />
    );
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.getByText(/No linked transaction/)).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: "Request reversal" })
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "A reversal is already pending"
    );
  });
});
