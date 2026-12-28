import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { RecordPager } from "../RecordPager";
import { TestRouter } from "../../../tests/utils/TestRouter";

const config = { id: "b", path: (id: string) => `/r/${id}` };

function renderWith(state: unknown, disabled?: boolean) {
  return render(
    <TestRouter initialEntries={[{ pathname: "/r/b", state }]}>
      <RecordPager config={config} disabled={disabled} />
    </TestRouter>
  );
}

const pager = { ids: ["a", "b", "c"], offset: 0, total: 3 };

describe("RecordPager", () => {
  it("renders nothing for a record opened without a list", () => {
    expect(renderWith(null).container).toBeEmptyDOMElement();
  });

  it("sizes the controls like the options menu and shows the position", () => {
    renderWith({ pager });
    expect(screen.getByRole("navigation", { name: "Record navigation" })).toHaveTextContent("2 of 3");
    for (const name of ["Previous record", "Next record"]) {
      expect(screen.getByRole("button", { name })).toBeEnabled();
      expect(screen.getByRole("button", { name })).toHaveClass("h-9", "w-9");
    }
  });

  it("focuses the other button when the used one becomes disabled", async () => {
    function Routed() {
      const id = useLocation().pathname.slice(3);
      return <RecordPager config={{ ...config, id }} />;
    }
    render(
      <MemoryRouter initialEntries={[{ pathname: "/r/b", state: { pager: { ids: ["b", "c"], offset: 0, total: 5 } } }]}>
        <Routed />
      </MemoryRouter>
    );
    await userEvent.click(screen.getByRole("button", { name: "Next record" }));
    expect(screen.getByRole("button", { name: "Previous record" })).toHaveFocus();
  });

  it("hides the position only visually on a phone while compact", () => {
    render(
      <MemoryRouter initialEntries={[{ pathname: "/r/b", state: { pager } }]}>
        <RecordPager config={config} compact />
      </MemoryRouter>
    );
    expect(screen.getByText("2 of 3")).toHaveClass("max-sm:sr-only");
    expect(screen.getByRole("button", { name: "Next record" })).toHaveAccessibleDescription("2 of 3");
  });

  it.each([
    [3, ""],
    [1, "Only one record in this list."]
  ])("announces politely only when a list of %i leaves nowhere to step", (total, message) => {
    renderWith({ pager: { ids: ["b"], offset: 0, total } });
    expect(screen.getByTestId("pager-announcement")).toHaveTextContent(message, { normalizeWhitespace: true });
    expect(screen.getByTestId("pager-announcement")).toHaveAttribute("aria-live", "polite");
    expect(screen.getByTestId("pager-announcement").textContent).toBe(message);
  });

  it("disables both while the record is saving", () => {
    renderWith({ pager }, true);
    expect(screen.getByRole("button", { name: "Next record" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Previous record" })).toBeDisabled();
  });
});
