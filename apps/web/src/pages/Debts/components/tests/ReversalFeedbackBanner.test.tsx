import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../../../tests/utils/renderWithProviders";
import { ReversalFeedbackBanner } from "../ReversalFeedbackBanner";

describe("ReversalFeedbackBanner", () => {
  it("renders nothing without feedback", () => {
    renderWithProviders(
      <ReversalFeedbackBanner feedback={null} onDismiss={vi.fn()} />
    );
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows a success as a focused status with its link and dismisses", async () => {
    const onDismiss = vi.fn();
    renderWithProviders(
      <ReversalFeedbackBanner
        feedback={{
          kind: "success",
          message: "Reversed.",
          link: { to: "/debts?tab=settled&settlementId=s", label: "View it" }
        }}
        onDismiss={onDismiss}
      />
    );
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Reversed.");
    expect(status).toHaveFocus();
    expect(screen.getByRole("link", { name: "View it" })).toHaveAttribute(
      "href",
      "/debts?tab=settled&settlementId=s"
    );
    await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onDismiss).toHaveBeenCalled();
  });

  it("shows an error as an alert", () => {
    renderWithProviders(
      <ReversalFeedbackBanner
        feedback={{ kind: "error", message: "Nope" }}
        onDismiss={vi.fn()}
      />
    );
    expect(screen.getByRole("alert")).toHaveTextContent("Nope");
  });
});
