import { HttpResponse, http } from "msw";
import { describe, expect, it, vi } from "vitest";
import { server } from "../../tests/mocks/server";

vi.mock("../pushDevice", () => ({ unsubscribeThisDevice: vi.fn() }));

const { unsubscribeThisDevice } = await import("../pushDevice");
const { revokeThisDevicePush } = await import("../pushRevoke");

const API_URL = "http://localhost:4000";

describe("revokeThisDevicePush", () => {
  it("deletes the server subscription for this device's endpoint", async () => {
    vi.mocked(unsubscribeThisDevice).mockResolvedValue("https://push.example/1");
    let body: unknown;
    server.use(
      http.delete(`${API_URL}/push/subscriptions`, async ({ request }) => {
        body = await request.json();
        return new HttpResponse(null, { status: 204 });
      })
    );

    await revokeThisDevicePush();

    expect(body).toEqual({ endpoint: "https://push.example/1" });
  });

  it("does nothing when the device has no subscription", async () => {
    vi.mocked(unsubscribeThisDevice).mockResolvedValue(null);

    await expect(revokeThisDevicePush()).resolves.toBeUndefined();
  });

  it("never throws when cleanup fails", async () => {
    vi.mocked(unsubscribeThisDevice).mockRejectedValue(new Error("boom"));

    await expect(revokeThisDevicePush()).resolves.toBeUndefined();
  });
});
