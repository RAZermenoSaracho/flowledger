import { describe, expect, it, vi } from "vitest";
import { mockRequest, mockResponse } from "../../../../tests/helpers/httpMocks.js";

vi.mock("../../services/delete.service.js", () => ({
  deleteAccount: vi.fn()
}));

const { deleteAccount } = await import("../../services/delete.service.js");
const { deleteAccountHandler } = await import("../delete.controller.js");

describe("deleteAccountHandler", () => {
  it("deletes the account, forwards the parsed confirm flag and responds 204", async () => {
    vi.mocked(deleteAccount).mockResolvedValue(undefined);
    const res = mockResponse();

    await deleteAccountHandler(mockRequest({ params: { id: "acc-1" }, query: { confirm: true } as never }), res);

    expect(deleteAccount).toHaveBeenCalledWith("user-1", "acc-1", true);
    expect(res.status).toHaveBeenCalledWith(204);
  });
});
