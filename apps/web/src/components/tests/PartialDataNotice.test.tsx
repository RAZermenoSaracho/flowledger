import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PartialDataNotice } from "../PartialDataNotice";

describe("PartialDataNotice", () => {
  it("renders nothing when hidden", () => {
    render(<PartialDataNotice show={false} />);
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("says the data is partial when shown", () => {
    render(<PartialDataNotice show />);
    expect(screen.getByRole("status")).toHaveTextContent(/partial data/i);
  });
});
