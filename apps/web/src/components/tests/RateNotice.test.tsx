import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RateNotice } from "../RateNotice";

describe("RateNotice", () => {
  it("lists each excluded currency once and says when a price is outdated", () => {
    render(<RateNotice notes={[{ excluded: ["XMR"] }, { excluded: ["XMR", "DAI"], disclosures: ["stale_prices"] }]} />);
    expect(screen.getByRole("status")).toHaveTextContent("missing price or exchange rate: DAI, XMR");
    expect(screen.getByRole("status")).toHaveTextContent("outdated price");
  });

  it("renders nothing when the totals are complete and current", () => {
    const { container } = render(<RateNotice notes={[undefined, { excluded: [], disclosures: [] }]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
