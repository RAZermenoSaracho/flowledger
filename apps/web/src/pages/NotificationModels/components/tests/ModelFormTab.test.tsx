import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { makeNotificationModel, notificationModelHandlers } from "../../../../tests/mocks/handlers";
import { server } from "../../../../tests/mocks/server";
import { renderWithProviders } from "../../../../tests/utils/renderWithProviders";
import { NotificationModelDetailPage } from "../../NotificationModelDetailPage";

const API = "http://localhost:4000";

describe("ModelFormTab", () => {
  it("groups Name, Active, Library and a growing Description, in that order, in a General block", async () => {
    server.use(...notificationModelHandlers());
    renderWithProviders(
      <Routes>
        <Route path="/notification-models/:id" element={<NotificationModelDetailPage />} />
      </Routes>,
      { route: "/notification-models/nm-1" }
    );

    const general = await screen.findByRole("region", { name: "General" });
    const description = within(general).getByLabelText("Description");
    const inOrder = [
      within(general).getByLabelText("Name"),
      within(general).getByLabelText("Active"),
      within(general).getByText("Library"),
      description
    ];
    inOrder.slice(1).forEach((element, index) => {
      expect(inOrder[index]!.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
    expect(description).toHaveAttribute("rows", "4");
    expect(description).toHaveClass("[field-sizing:content]", "min-h-24");
  });

  it("offers the three notification settings above Description and saves only the changed one", async () => {
    let body: unknown;
    server.use(
      ...notificationModelHandlers(),
      http.put(`${API}/notification-models/nm-1`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ model: makeNotificationModel() });
      })
    );
    renderWithProviders(
      <Routes>
        <Route path="/notification-models/:id" element={<NotificationModelDetailPage />} />
      </Routes>,
      { route: "/notification-models/nm-1" }
    );

    const general = await screen.findByRole("region", { name: "General" });
    const description = within(general).getByLabelText("Description");
    const boxes = ["Notify on success", "Notify on failure", "Notify on skip"].map((name) => within(general).getByRole("checkbox", { name }));
    expect(boxes.map((box) => (box as HTMLInputElement).checked)).toEqual([false, true, false]);
    boxes.forEach((box) => expect(box.compareDocumentPosition(description) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy());

    expect(within(general).getByText(/per clock hour\. Skipped includes messages that match no rule/)).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(boxes[2]!);
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(body).toEqual({ notifyOnSkip: true }));
  });
});
