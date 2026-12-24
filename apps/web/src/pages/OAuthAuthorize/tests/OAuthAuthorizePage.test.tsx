import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { server } from "../../../tests/mocks/server";
import { renderWithProviders } from "../../../tests/utils/renderWithProviders";
import { OAuthAuthorizePage } from "../OAuthAuthorizePage";

const API = "http://localhost:4000";

function mockContext(requested: ("read" | "write")[] = ["read"]) {
  server.use(
    http.post(`${API}/auth/refresh`, () => new HttpResponse(null, { status: 401 })),
    http.get(`${API}/oauth/authorize/context`, () =>
      HttpResponse.json({
        client: { name: "Claude Code", redirectHost: "localhost" },
        scopes: { requested },
        user: { email: "jane@example.com" }
      })
    )
  );
}

function renderPage(search = "?req=signed") {
  return renderWithProviders(<OAuthAuthorizePage />, { withAuth: true, route: `/oauth/authorize${search}` });
}

afterEach(() => vi.unstubAllGlobals());

describe("OAuthAuthorizePage", () => {
  it("shows the app, signed-in user and read-only permission with 1 month default", async () => {
    mockContext();
    renderPage();

    expect(await screen.findByText("Claude Code")).toBeInTheDocument();
    expect(screen.getByText(/Signed in as jane@example.com/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Read your FlowLedger data/)).toBeDisabled();
    expect(screen.queryByLabelText(/^Also make changes/)).not.toBeInTheDocument();
    expect(screen.getByLabelText("1 month")).toBeChecked();
  });

  it("describes everything the read and write scopes allow", async () => {
    mockContext(["read", "write"]);
    renderPage();

    const read = await screen.findByRole("checkbox", { name: /^Read your/ });
    for (const item of [/categories/, /bank imports/, /debts/, /groups/, /blocked users/, /notification models, including the message text they captured/, /other users by username/]) {
      expect(read).toHaveAccessibleName(item);
    }
    const write = screen.getByRole("checkbox", { name: /^Also/ });
    for (const item of [/create, edit and permanently delete your records and accounts/, /share expenses and request, approve or reverse settlements/, /affect other people's balances/, /manage groups and blocked users/, /create, install, publish and delete notification models/]) {
      expect(write).toHaveAccessibleName(item);
    }
  });

  it("shows an error and stays on the page when 'Not you?' sign-out fails", async () => {
    mockContext();
    server.use(http.post(`${API}/auth/logout`, () => new HttpResponse(null, { status: 500 })));
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: "Not you?" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sign-out did not complete");
    expect(screen.getByText("Claude Code")).toBeInTheDocument();
  });

  it("warns on Never lifetime", async () => {
    mockContext();
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByLabelText("Never"));
    expect(screen.getByText(/keeps access until you revoke it in Profile › Security & API\./)).toBeInTheDocument();
  });

  it("sends the decision with allowWrite and redirects the browser", async () => {
    mockContext(["read", "write"]);
    let body: unknown;
    server.use(
      http.post(`${API}/oauth/authorize/decision`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ redirectUrl: "http://localhost:9/cb?code=1" });
      })
    );
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByLabelText(/^Also make changes/));
    await user.click(screen.getByLabelText("1 year"));
    await user.click(screen.getByRole("button", { name: "Allow" }));

    await waitFor(() => expect(assign).toHaveBeenCalledWith("http://localhost:9/cb?code=1"));
    expect(body).toEqual({ req: "signed", approve: true, allowWrite: true, lifetime: "1y" });
    expect(screen.getByRole("button", { name: "Allow" })).toBeDisabled();
  });

  it("denies without write", async () => {
    mockContext(["read", "write"]);
    let body: { approve?: boolean; allowWrite?: boolean } = {};
    server.use(
      http.post(`${API}/oauth/authorize/decision`, async ({ request }) => {
        body = (await request.json()) as typeof body;
        return HttpResponse.json({ redirectUrl: "http://localhost:9/cb?error=access_denied" });
      })
    );
    vi.stubGlobal("location", { ...window.location, assign: vi.fn() });
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByLabelText(/^Also make changes/));
    await user.click(screen.getByRole("button", { name: "Deny" }));
    await waitFor(() => expect(body.approve).toBe(false));
    expect(body.allowWrite).toBe(false);
  });

  it("shows an error for an invalid or expired request", async () => {
    server.use(
      http.post(`${API}/auth/refresh`, () => new HttpResponse(null, { status: 401 })),
      http.get(`${API}/oauth/authorize/context`, () => HttpResponse.json({ message: "expired" }, { status: 400 }))
    );
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent(/invalid or has expired/);
    expect(screen.queryByRole("button", { name: "Allow" })).not.toBeInTheDocument();
  });

  it("shows an error when req is missing", async () => {
    server.use(http.post(`${API}/auth/refresh`, () => new HttpResponse(null, { status: 401 })));
    renderPage("");
    expect(await screen.findByRole("alert")).toHaveTextContent(/invalid or has expired/);
  });

  it("hides the actions when framed", async () => {
    mockContext();
    vi.stubGlobal("top", {});
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent(/inside a frame/);
    expect(screen.queryByRole("button", { name: "Allow" })).not.toBeInTheDocument();
  });
});
