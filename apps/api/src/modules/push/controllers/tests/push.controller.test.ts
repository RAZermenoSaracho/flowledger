import { describe, expect, it, vi } from "vitest";
import { mockRequest, mockResponse } from "../../../../tests/helpers/httpMocks.js";

vi.mock("../../services/create.service.js", () => ({ upsertPushSubscription: vi.fn() }));
vi.mock("../../services/delete.service.js", () => ({ deletePushSubscription: vi.fn() }));
vi.mock("../../services/read.service.js", () => ({ getPushConfig: vi.fn() }));

const { upsertPushSubscription } = await import("../../services/create.service.js");
const { deletePushSubscription } = await import("../../services/delete.service.js");
const { getPushConfig } = await import("../../services/read.service.js");
const { getConfig, subscribe, unsubscribe } = await import("../push.controller.js");

describe("push controller", () => {
  it("returns the push config", async () => {
    vi.mocked(getPushConfig).mockReturnValue({ enabled: false });
    const res = mockResponse();

    await getConfig(mockRequest(), res);

    expect(res.json).toHaveBeenCalledWith({ enabled: false });
  });

  it("subscribes the authenticated user", async () => {
    const body = { endpoint: "https://push.example/1", keys: { p256dh: "k", auth: "a" } };
    const res = mockResponse();

    await subscribe(mockRequest({ body }), res);

    expect(upsertPushSubscription).toHaveBeenCalledWith("user-1", body);
    expect(res.status).toHaveBeenCalledWith(201);
  });

  it("unsubscribes only for the authenticated user", async () => {
    const res = mockResponse();

    await unsubscribe(mockRequest({ body: { endpoint: "https://push.example/1" } }), res);

    expect(deletePushSubscription).toHaveBeenCalledWith("user-1", "https://push.example/1");
    expect(res.status).toHaveBeenCalledWith(204);
  });
});
