import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { HttpResponse, http } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { server } from "../../../../tests/mocks/server";
import { renderWithProviders } from "../../../../tests/utils/renderWithProviders";
import { API_URL, baseUser } from "../../tests/profileFixtures";
import { ChangePasswordDialog } from "../ChangePasswordDialog";

async function fill(current: string, next: string, confirm: string) {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Current password"), current);
  await user.type(screen.getByLabelText("New password"), next);
  await user.type(screen.getByLabelText("Confirm new password"), confirm);
  await user.click(screen.getByRole("button", { name: "Change password" }));
}

const key = { name: "k", hint: "fl_x", scopes: ["read"], revokedAt: null, expiresAt: null, lastUsedAt: null, createdAt: "2026-01-01T00:00:00Z" };

describe("ChangePasswordDialog", () => {
  beforeEach(() => {
    server.use(
      http.get(`${API_URL}/users/me/api-keys`, () =>
        HttpResponse.json({
          apiKeys: [
            { ...key, id: "1" },
            { ...key, id: "2", expiresAt: "2999-01-01T00:00:00Z" },
            { ...key, id: "3", revokedAt: "2026-01-02T00:00:00Z" },
            { ...key, id: "4", expiresAt: "2000-01-01T00:00:00Z" }
          ]
        })
      ),
      http.get(`${API_URL}/users/me/oauth-grants`, () => HttpResponse.json({ grants: [{ id: "g1" }] }))
    );
  });

  it("offers revocation unchecked, counting only active keys and apps", async () => {
    renderWithProviders(<ChangePasswordDialog onCancel={vi.fn()} onChanged={vi.fn()} />);
    const box = screen.getByRole("checkbox", { name: /revoke all API keys and connected apps/ });
    expect(box).not.toBeChecked();
    await waitFor(() => expect(box).toHaveAccessibleName(/\(2 keys, 1 app\)/));
    expect(box).toHaveAccessibleName(/notification ingest keys/);
  });

  it("shows no counts when they fail to load, and the checkbox still works", async () => {
    let failed = 0;
    let body: unknown;
    const fail = () => {
      failed += 1;
      return new HttpResponse(null, { status: 500 });
    };
    server.use(
      http.get(`${API_URL}/users/me/api-keys`, fail),
      http.get(`${API_URL}/users/me/oauth-grants`, fail),
      http.patch(`${API_URL}/auth/password`, async ({ request }) => {
        body = await request.json();
        return new HttpResponse(null, { status: 204 });
      })
    );
    const onChanged = vi.fn();
    renderWithProviders(<ChangePasswordDialog onCancel={vi.fn()} onChanged={onChanged} />);
    await waitFor(() => expect(failed).toBeGreaterThanOrEqual(2));
    const box = screen.getByRole("checkbox", { name: /connected apps\. Integrations/ });
    await userEvent.click(box);
    expect(box).toBeChecked();
    await fill("oldpassword", "newpassword123", "newpassword123");
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(body).toMatchObject({ revokeAccess: true });
  });

  it("shows zero counts when there is nothing to revoke", async () => {
    server.use(
      http.get(`${API_URL}/users/me/api-keys`, () => HttpResponse.json({ apiKeys: [] })),
      http.get(`${API_URL}/users/me/oauth-grants`, () => HttpResponse.json({ grants: [] }))
    );
    renderWithProviders(<ChangePasswordDialog onCancel={vi.fn()} onChanged={vi.fn()} />);
    const box = screen.getByRole("checkbox");
    await waitFor(() => expect(box).toHaveAccessibleName(/\(0 keys, 0 apps\)/));
  });

  it.each([false, true])("sends revokeAccess %s according to the checkbox", async (checked) => {
    let body: unknown;
    server.use(
      http.patch(`${API_URL}/auth/password`, async ({ request }) => {
        body = await request.json();
        return new HttpResponse(null, { status: 204 });
      })
    );
    const onChanged = vi.fn();
    renderWithProviders(<ChangePasswordDialog onCancel={vi.fn()} onChanged={onChanged} />);
    if (checked) await userEvent.click(screen.getByRole("checkbox"));
    await fill("oldpassword", "newpassword123", "newpassword123");
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(body).toMatchObject({ revokeAccess: checked });
  });

  it("opens modally with focus on the current password field", () => {
    renderWithProviders(<ChangePasswordDialog onCancel={vi.fn()} onChanged={vi.fn()} />);
    expect(screen.getByRole("dialog", { name: "Change password" })).toBeInTheDocument();
    expect(screen.getByLabelText("Current password")).toHaveFocus();
  });

  it("shows a mismatch error without calling the server", async () => {
    const onChanged = vi.fn();
    renderWithProviders(<ChangePasswordDialog onCancel={vi.fn()} onChanged={onChanged} />);
    await fill("oldpassword", "newpassword123", "different123");
    expect(screen.getByText("Passwords do not match")).toBeInTheDocument();
    expect(onChanged).not.toHaveBeenCalled();
  });

  it("shows the server error inline", async () => {
    server.use(
      http.patch(`${API_URL}/auth/password`, () =>
        HttpResponse.json({ message: "Current password is incorrect" }, { status: 401 })
      )
    );
    renderWithProviders(<ChangePasswordDialog onCancel={vi.fn()} onChanged={vi.fn()} />);
    await fill("wrong", "newpassword123", "newpassword123");
    expect(await screen.findByText("Current password is incorrect")).toBeInTheDocument();
  });

  it("calls onChanged on success", async () => {
    server.use(
      http.patch(`${API_URL}/auth/password`, () => HttpResponse.json({ user: baseUser }))
    );
    const onChanged = vi.fn();
    renderWithProviders(<ChangePasswordDialog onCancel={vi.fn()} onChanged={onChanged} />);
    await fill("oldpassword", "newpassword123", "newpassword123");
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });

  it("calls onCancel from the Cancel button", async () => {
    const onCancel = vi.fn();
    renderWithProviders(<ChangePasswordDialog onCancel={onCancel} onChanged={vi.fn()} />);
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalled();
  });
});
