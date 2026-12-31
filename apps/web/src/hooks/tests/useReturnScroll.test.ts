import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useReturnScroll } from "../useReturnScroll";

const at = (top: number) => {
  Object.defineProperty(window, "scrollY", { configurable: true, value: top });
  window.dispatchEvent(new Event("scroll"));
};

afterEach(() => vi.restoreAllMocks());

describe("useReturnScroll", () => {
  it("scrolls back once, when the returning page has its content", () => {
    const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    const first = renderHook(() => useReturnScroll("page", { returning: false, ready: true }));
    at(640);
    first.unmount();
    at(0);
    expect(scrollTo).not.toHaveBeenCalled();

    const back = renderHook((ready: boolean) => useReturnScroll("page", { returning: true, ready }), { initialProps: false });
    expect(scrollTo).not.toHaveBeenCalled();
    back.rerender(true);
    back.rerender(false);
    back.rerender(true);

    expect(scrollTo.mock.calls).toEqual([[0, 640]]);
  });
});
