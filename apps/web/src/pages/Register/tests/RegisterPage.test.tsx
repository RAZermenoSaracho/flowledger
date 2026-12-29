import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { useLocation } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "../../../tests/utils/renderWithProviders";
import { server } from "../../../tests/mocks/server";
import { RegisterPage } from "../RegisterPage";

const API_URL = "http://localhost:4000";

function mockRefresh401() {
  server.use(http.post(`${API_URL}/auth/refresh`, () => new HttpResponse(null, { status: 401 })));
}

function LocationProbe() {
  const location = useLocation();
  return <span data-testid="location">{location.pathname}</span>;
}

describe("RegisterPage", () => {
  it("renders the name/email/password form and a link to login", () => {
    mockRefresh401();
    renderWithProviders(<RegisterPage />, { withAuth: true });

    expect(screen.getByLabelText("Name")).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
  });

  it("registers and navigates to the dashboard on success", async () => {
    mockRefresh401();
    server.use(
      http.post(`${API_URL}/auth/register`, () =>
        HttpResponse.json({
          token: "tok",
          user: {
            id: "user-1",
            name: "Jane",
            email: "jane@example.com",
            planType: "free",
            mobileSidebarSide: "left",
            createdAt: "2024-01-01T00:00:00.000Z",
            updatedAt: "2024-01-01T00:00:00.000Z"
          }
        })
      )
    );
    const user = userEvent.setup();
    renderWithProviders(
      <>
        <RegisterPage />
        <LocationProbe />
      </>,
      { withAuth: true, route: "/register" }
    );

    await user.type(screen.getByLabelText("Name"), "Jane Doe");
    await user.type(screen.getByLabelText("Email"), "jane@example.com");
    await user.type(screen.getByLabelText("Password"), "password123");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent(/^\/$/));
  });

  it("shows an error message when registration fails", async () => {
    mockRefresh401();
    server.use(
      http.post(`${API_URL}/auth/register`, () =>
        HttpResponse.json({ message: "Email already in use" }, { status: 409 })
      )
    );
    const user = userEvent.setup();
    renderWithProviders(<RegisterPage />, { withAuth: true });

    await user.type(screen.getByLabelText("Name"), "Jane Doe");
    await user.type(screen.getByLabelText("Email"), "jane@example.com");
    await user.type(screen.getByLabelText("Password"), "password123");
    await user.click(screen.getByRole("button", { name: "Create account" }));

    await waitFor(() => expect(screen.getByText("Email already in use")).toBeInTheDocument());
  });

  it("names its credential fields for password managers", async () => {
    mockRefresh401();
    renderWithProviders(<RegisterPage />, { withAuth: true });
    await screen.findByLabelText("Email");

    expect(screen.getByLabelText("Name")).toHaveAttribute("name", "name");
    expect(screen.getByLabelText("Name")).toHaveAttribute("autocomplete", "name");
    expect(screen.getByLabelText("Email")).toHaveAttribute("name", "email");
    expect(screen.getByLabelText("Email")).toHaveAttribute("autocomplete", "email");
    expect(screen.getByLabelText("Password")).toHaveAttribute("name", "password");
    expect(screen.getByLabelText("Password")).toHaveAttribute("autocomplete", "new-password");
  });

  it("submits once on Enter in the password field, and again only after the request fails", async () => {
    mockRefresh401();
    let requests = 0;
    let release = () => {};
    server.use(
      http.post(`${API_URL}/auth/register`, async () => {
        requests += 1;
        await new Promise<void>((resolve) => (release = resolve));
        return HttpResponse.json({ message: "Nope" }, { status: 400 });
      })
    );
    const user = userEvent.setup();
    renderWithProviders(<RegisterPage />, { withAuth: true });

    await user.type(screen.getByLabelText("Name"), "Jane Doe");
    await user.type(screen.getByLabelText("Email"), "jane@example.com");
    await user.type(screen.getByLabelText("Password"), "password123{Enter}");
    await waitFor(() => expect(requests).toBe(1));

    await user.type(screen.getByLabelText("Password"), "{Enter}");
    await user.click(screen.getByRole("button", { name: "Create account" }));
    const button = screen.getByRole("button", { name: "Create account" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toBeEnabled();
    expect(button).toHaveFocus();
    expect(requests).toBe(1);

    release();
    expect(await screen.findByText("Nope")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Password"), "{Enter}");
    await waitFor(() => expect(requests).toBe(2));
    release();
  });

  it.each(["Name", "Email", "Password"])("Enter in the %s field submits exactly once", async (label) => {
    mockRefresh401();
    let requests = 0;
    server.use(
      http.post(`${API_URL}/auth/register`, () => {
        requests += 1;
        return HttpResponse.json({ message: "Email taken" }, { status: 400 });
      })
    );
    const user = userEvent.setup();
    renderWithProviders(<RegisterPage />, { withAuth: true });

    await user.type(screen.getByLabelText("Name"), "Jane Doe");
    await user.type(screen.getByLabelText("Email"), "jane@example.com");
    await user.type(screen.getByLabelText("Password"), "password123");
    await user.type(screen.getByLabelText(label), "{Enter}");

    expect(await screen.findByText("Email taken")).toBeInTheDocument();
    expect(requests).toBe(1);
  });
});
