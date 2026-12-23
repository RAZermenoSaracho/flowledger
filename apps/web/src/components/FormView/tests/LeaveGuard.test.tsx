import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TestRouter, createTestRouter } from "../../../tests/utils/TestRouter";
import { discardState } from "../../../utils/discardState";
import { LeaveGuard } from "../LeaveGuard";

function renderGuard() {
  const router = createTestRouter(["/a"]);
  const onDiscard = vi.fn();
  render(
    <TestRouter router={router}>
      <LeaveGuard onDiscard={onDiscard} />
    </TestRouter>
  );
  return { router, onDiscard, go: (to: string, state?: unknown) => act(() => router.navigate(to, { state })) };
}

describe("LeaveGuard", () => {
  it.each([
    ["the same path with another query", "/a?tab=x", undefined],
    ["the sign-in redirect", "/login?redirect=%2Fa", undefined],
    ["a redirect that settled this draft", "/b", discardState("/a")]
  ])("lets through %s", async (_, to, state) => {
    const { router, go } = renderGuard();

    await go(to, state);

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(router.state.location.pathname).toBe(to.split("?")[0]);
  });

  it("discards only when the user says so", async () => {
    const actor = userEvent.setup();
    const { router, go, onDiscard } = renderGuard();

    await go("/b", discardState("/other"));
    await actor.click(screen.getByRole("button", { name: "Keep editing" }));
    expect(onDiscard).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toBe("/a");

    await go("/b");
    await actor.click(screen.getByRole("button", { name: "Discard changes" }));
    expect(onDiscard).toHaveBeenCalledOnce();
    expect(router.state.location.pathname).toBe("/b");
  });
});
