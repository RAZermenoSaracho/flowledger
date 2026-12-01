import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../services/hide.service.js", () => ({ hideSettlement: vi.fn() }));

const { hideSettlement } = await import("../../services/hide.service.js");
const { deleteSettlementController } = await import("../delete.controller.js");

describe("deleteSettlementController", () => {
  it("hides the settlement for the caller and returns the debt as they see it", async () => {
    vi.mocked(hideSettlement).mockResolvedValue({ debt: { id: "p1" } } as never);
    const json = vi.fn();

    await deleteSettlementController({ user: { id: "u1" }, params: { id: "sr1" } } as unknown as Request, { json } as unknown as Response);

    expect(hideSettlement).toHaveBeenCalledWith("u1", "sr1");
    expect(json).toHaveBeenCalledWith({ debt: { id: "p1" } });
  });
});
