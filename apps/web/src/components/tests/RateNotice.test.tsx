import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RateNotice } from "../RateNotice";

describe("RateNotice", () => {
  it("lists each excluded currency once and says when a price is outdated", () => {
    render(<RateNotice notes={[{ excluded: ["XMR"] }, { excluded: ["XMR", "DAI"], disclosures: ["stale_prices"] }]} />);
    expect(screen.getByRole("status")).toHaveTextContent("Price unavailable: DAI, XMR");
    expect(screen.getByRole("status")).toHaveTextContent("not current");
  });

  it("says when the oldest price was fetched, also with nothing wrong", () => {
    render(<RateNotice notes={[{ pricesAsOf: "2026-12-20T10:05:00" }, { pricesAsOf: "2026-12-19T08:00:00" }]} />);
    expect(screen.getByText("Prices as of 2026/12/19 08:00")).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("renders nothing when the totals are complete and current", () => {
    const { container } = render(<RateNotice notes={[undefined, { excluded: [], disclosures: [] }]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
