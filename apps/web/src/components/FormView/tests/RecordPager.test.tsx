import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { RecordPager } from "../RecordPager";

const config = { id: "b", path: (id: string) => `/r/${id}` };

function renderWith(state: unknown, disabled?: boolean) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: "/r/b", state }]}>
      <RecordPager config={config} disabled={disabled} />
    </MemoryRouter>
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

  it("disables both while the record is saving", () => {
    renderWith({ pager }, true);
    expect(screen.getByRole("button", { name: "Next record" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Previous record" })).toBeDisabled();
  });
});
