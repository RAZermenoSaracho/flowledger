import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { HighlightMissingNotice } from "../HighlightMissingNotice";

function renderAt(path: string, show: boolean) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <HighlightMissingNotice show={show} />
    </MemoryRouter>
  );
}

describe("HighlightMissingNotice", () => {
  it("renders nothing when hidden", () => {
    renderAt("/debts", false);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("links to the highlighted notification when the URL carries its id", () => {
    renderAt("/debts?debtId=d1&notificationId=n%201", true);
    expect(screen.getByRole("status").textContent).toContain("This item is no longer available.");
    expect(screen.getByRole("link").getAttribute("href")).toBe("/notifications?notificationId=n%201");
  });

  it("links to the plain notifications page otherwise", () => {
    renderAt("/debts?debtId=d1", true);
    expect(screen.getByRole("link").getAttribute("href")).toBe("/notifications");
  });
});
