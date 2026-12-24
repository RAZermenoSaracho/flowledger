import { screen, within } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { notificationModelHandlers } from "../../../../tests/mocks/handlers";
import { server } from "../../../../tests/mocks/server";
import { renderWithProviders } from "../../../../tests/utils/renderWithProviders";
import { NotificationModelDetailPage } from "../../NotificationModelDetailPage";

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
});
