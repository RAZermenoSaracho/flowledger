import { render, screen } from "@testing-library/react";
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

  it("labels 44px controls and shows the position", () => {
    renderWith({ pager });
    expect(screen.getByRole("navigation", { name: "Record navigation" })).toHaveTextContent("2 of 3");
    for (const name of ["Previous record", "Next record"]) {
      expect(screen.getByRole("button", { name })).toBeEnabled();
      expect(screen.getByRole("button", { name })).toHaveClass("h-11", "w-11");
    }
  });

  it("disables both while the record is saving", () => {
    renderWith({ pager }, true);
    expect(screen.getByRole("button", { name: "Next record" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Previous record" })).toBeDisabled();
  });
});
