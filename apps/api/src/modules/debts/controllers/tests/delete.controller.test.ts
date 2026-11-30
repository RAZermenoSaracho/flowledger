import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";

vi.mock("../../services/delete.service.js", () => ({ deleteSettlement: vi.fn() }));

const { deleteSettlement } = await import("../../services/delete.service.js");
const { deleteSettlementController } = await import("../delete.controller.js");

describe("deleteSettlementController", () => {
  it("deletes the settlement for the caller and returns the restored debt", async () => {
    vi.mocked(deleteSettlement).mockResolvedValue({ debt: { id: "p1" } } as never);
    const json = vi.fn();

    await deleteSettlementController({ user: { id: "u1" }, params: { id: "sr1" } } as unknown as Request, { json } as unknown as Response);

    expect(deleteSettlement).toHaveBeenCalledWith("u1", "sr1");
    expect(json).toHaveBeenCalledWith({ debt: { id: "p1" } });
  });
});
