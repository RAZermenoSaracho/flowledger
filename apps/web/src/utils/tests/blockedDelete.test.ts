import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../services/api.client";
import { deleteOrOfferArchive } from "../blockedDelete";

const MESSAGE = "Other members have records in this group. Archive it instead.";

afterEach(() => vi.restoreAllMocks());

describe("deleteOrOfferArchive", () => {
  it("does not offer Archive when the delete succeeds", async () => {
    const confirm = vi.spyOn(window, "confirm");
    const archive = vi.fn();

    await deleteOrOfferArchive(() => Promise.resolve(), archive);

    expect(confirm).not.toHaveBeenCalled();
    expect(archive).not.toHaveBeenCalled();
  });

  it("shows the 409 reason and archives when the user accepts", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const archive = vi.fn().mockResolvedValue(undefined);

    await deleteOrOfferArchive(() => Promise.reject(new ApiError(MESSAGE, undefined, 409)), archive);

    expect(confirm).toHaveBeenCalledWith(expect.stringContaining(MESSAGE));
    expect(archive).toHaveBeenCalledTimes(1);
  });

  it("does not archive when the user declines", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    const archive = vi.fn();

    await deleteOrOfferArchive(() => Promise.reject(new ApiError(MESSAGE, undefined, 409)), archive);

    expect(archive).not.toHaveBeenCalled();
  });

  it("rethrows errors other than 409", async () => {
    const archive = vi.fn();
    const error = new ApiError("Group not found", undefined, 404);

    await expect(deleteOrOfferArchive(() => Promise.reject(error), archive)).rejects.toBe(error);
    expect(archive).not.toHaveBeenCalled();
  });
});
