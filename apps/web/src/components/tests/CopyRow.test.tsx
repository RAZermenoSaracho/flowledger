import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CopyRow } from "../CopyRow";

describe("CopyRow", () => {
  it("shows the label, the value and a named copy button", () => {
    render(<CopyRow label="Endpoint" value="https://x/y" copyLabel="Copy endpoint" />);
    expect(screen.getByText("Endpoint")).toBeInTheDocument();
    expect(screen.getByText("https://x/y")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy endpoint" })).toBeInTheDocument();
  });

  it("keeps line breaks and stacks the button under the value below sm", () => {
    render(<CopyRow label="Example" value={"curl \\\n  -d x"} copyLabel="Copy example" />);
    const code = screen.getByText(/curl/);
    expect(code).toHaveClass("whitespace-pre-wrap", "w-full");
    expect(code.parentElement).toHaveClass("flex-col", "sm:flex-row");
  });
});
