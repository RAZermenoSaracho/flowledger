import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useReversalFeedback } from "../useReversalFeedback";

describe("useReversalFeedback", () => {
  it("holds the latest outcome until dismissed", () => {
    const { result } = renderHook(() => useReversalFeedback());
    expect(result.current.feedback).toBeNull();
    act(() => result.current.show({ kind: "success", message: "one" }));
    act(() => result.current.show({ kind: "error", message: "two" }));
    expect(result.current.feedback).toEqual({ kind: "error", message: "two" });
    act(() => result.current.dismiss());
    expect(result.current.feedback).toBeNull();
  });
});
