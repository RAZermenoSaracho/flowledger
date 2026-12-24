import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useRecordRequests } from "../useRecordRequests";

describe("useRecordRequests", () => {
  it("tracks pending state and errors per record", async () => {
    const { result } = renderHook(() => useRecordRequests());
    let fail!: (error: Error) => void;
    let first!: Promise<boolean>;

    act(() => {
      first = result.current.run(
        "a",
        () => new Promise((_resolve, reject) => (fail = reject))
      );
    });
    await act(async () => {
      expect(await result.current.run("b", async () => undefined)).toBe(true);
    });
    expect(result.current.isBusy("a")).toBe(true);
    expect(result.current.isBusy("b")).toBe(false);

    await act(async () => {
      fail(new Error("Nope"));
      expect(await first).toBe(false);
    });
    expect(result.current.isBusy("a")).toBe(false);
    expect(result.current.errorOf("a")).toBe("Nope");
    expect(result.current.errorOf("b")).toBeUndefined();

    act(() => result.current.clearError("a"));
    expect(result.current.errorOf("a")).toBeUndefined();
  });
});
