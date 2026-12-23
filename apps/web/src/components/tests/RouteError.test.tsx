import { render, screen } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { appRoutes } from "../../App";

afterEach(() => vi.restoreAllMocks());

describe("a page that throws", () => {
  it("shows a plain message without error details, and still logs the error", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    // The app without its providers: its first render throws.
    render(<RouterProvider router={createMemoryRouter(appRoutes)} />);

    expect(await screen.findByRole("heading", { name: "Something went wrong" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reload" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to the home page" })).toHaveAttribute("href", "/");
    expect(document.body).not.toHaveTextContent(/QueryClient|Unexpected Application Error| at /);
    expect(log.mock.calls.flat().some((value) => value instanceof Error)).toBe(true);
  });
});
