import { act, renderHook } from "@testing-library/react";
import { flushSync } from "react-dom";
import { describe, expect, it, vi } from "vitest";
import type { UseFormDraftOptions } from "../../types/common.types";
import { useFormDraft } from "../useFormDraft";

type Order = { title: string; qty: number; tags: { name: string }[] };
const base: Order = { title: "Tea", qty: 1, tags: [{ name: "a" }] };

function setup(overrides: Partial<UseFormDraftOptions<Order>> = {}) {
  const save = vi.fn().mockResolvedValue(undefined);
  const validate = (v: Order): Record<string, string> => (v.title.trim() ? {} : { title: "Title is required" });
  const hook = renderHook(
    (props: { initial: Order | null }) =>
      useFormDraft<Order>({ validate, save, ...overrides, initial: props.initial }),
    { initialProps: { initial: base as Order | null } }
  );
  return { ...hook, save };
}

describe("useFormDraft", () => {
  it("gives a generic consumer draft values, dirty state and cancel", () => {
    const { result } = setup();
    expect(result.current.isDirty).toBe(false);
    act(() => result.current.setField("title", "Coffee"));
    expect(result.current.values.title).toBe("Coffee");
    expect(result.current.changedKeys).toEqual(["title"]);
    act(() => result.current.cancel());
    expect(result.current.values.title).toBe("Tea");
    expect(result.current.isDirty).toBe(false);
  });

  it("is clean and empty while initial is null", () => {
    const { result } = setup();
    const { result: loading } = renderHook(() =>
      useFormDraft<Order>({ initial: null, validate: () => ({}), save: async () => {} })
    );
    expect(loading.current.values).toEqual({});
    expect(loading.current.isDirty).toBe(false);
    expect(result.current.isDirty).toBe(false);
  });

  it("turns a key clean again when its saved value is retyped, including nested copies", () => {
    const { result } = setup();
    act(() => result.current.setField("qty", 2));
    expect(result.current.isDirty).toBe(true);
    act(() => result.current.setField("qty", 1));
    expect(result.current.isDirty).toBe(false);
    act(() => result.current.setField("tags", [{ name: "a" }]));
    expect(result.current.changedKeys).toEqual([]);
    act(() => result.current.setField("tags", [{ name: "b" }]));
    expect(result.current.changedKeys).toEqual(["tags"]);
  });

  it("applies coupled changes with update and reverts one field", () => {
    const { result } = setup();
    act(() => result.current.update((d) => ({ ...d, title: "X", qty: 5 })));
    expect(result.current.changedKeys).toEqual(["title", "qty"]);
    act(() => result.current.revertField("qty"));
    expect(result.current.changedKeys).toEqual(["title"]);
  });

  it("blocks an invalid save and shows the error only for touched fields", async () => {
    const { result, save } = setup();
    act(() => result.current.setField("title", " "));
    expect(result.current.fieldErrors).toEqual({ title: "Title is required" });
    await act(() => result.current.save());
    expect(save).not.toHaveBeenCalled();

    const untouched = setup({ validate: () => ({ qty: "bad" }) });
    expect(untouched.result.current.fieldErrors).toEqual({});
    act(() => untouched.result.current.setField("title", "Y"));
    expect(untouched.result.current.fieldErrors).toEqual({});
    await act(() => untouched.result.current.save());
    expect(untouched.result.current.fieldErrors).toEqual({ qty: "bad" });
  });

  it("sets a blocked-save message that the next edit clears", async () => {
    const { result, save } = setup({ validate: () => ({ qty: "bad" }) });
    act(() => result.current.setField("title", "Y"));
    await act(() => result.current.save());
    expect(save).not.toHaveBeenCalled();
    expect(result.current.saveError).toBe("Fix the highlighted fields to save");

    act(() => result.current.update((d) => ({ ...d, title: "Z" })));
    expect(result.current.saveError).toBeNull();

    await act(() => result.current.save());
    expect(result.current.saveError).toBe("Fix the highlighted fields to save");
    act(() => result.current.setField("title", "W"));
    expect(result.current.saveError).toBeNull();
  });

  it("keeps a server save error through an edit", async () => {
    const { result, save } = setup();
    save.mockRejectedValueOnce(new Error("Taken"));
    act(() => result.current.setField("title", "Coffee"));
    await act(() => result.current.save());
    act(() => result.current.setField("title", "Latte"));
    expect(result.current.saveError).toBe("Taken");
  });

  it("saves changed keys, then stays clean showing the saved values", async () => {
    const { result, save } = setup();
    act(() => result.current.setField("title", "Coffee"));
    await act(() => result.current.save());
    expect(save).toHaveBeenCalledWith({ ...base, title: "Coffee" }, ["title"], new Set(["title"]));
    expect(result.current.isDirty).toBe(false);
    expect(result.current.values.title).toBe("Coffee");
    expect(result.current.saveError).toBeNull();
  });

  it("keeps the draft on failure, sets saveError and maps a field-named error", async () => {
    const error = Object.assign(new Error("Taken"), { field: "title" });
    const { result, save } = setup();
    save.mockRejectedValueOnce(error);
    act(() => result.current.setField("title", "Coffee"));
    await act(() => result.current.save());
    expect(result.current.isDirty).toBe(true);
    expect(result.current.saveError).toBe("Taken");
    expect(result.current.fieldErrors).toEqual({ title: "Taken" });
    save.mockRejectedValueOnce("boom");
    act(() => result.current.setField("title", "Latte"));
    await act(() => result.current.save());
    expect(result.current.saveError).toBe("Changes could not be saved");
    expect(result.current.fieldErrors).toEqual({});
  });

  it("ignores a second save while one is running", async () => {
    let finish!: () => void;
    const { result, save } = setup();
    save.mockReturnValueOnce(new Promise<void>((resolve) => (finish = resolve)));
    act(() => result.current.setField("qty", 3));
    let first!: Promise<void>;
    act(() => {
      first = result.current.save();
      void result.current.save();
    });
    expect(result.current.isSaving).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
    await act(async () => {
      finish();
      await first;
    });
    expect(result.current.isSaving).toBe(false);
  });

  it("does not call save when nothing changed", async () => {
    const { result, save } = setup();
    await act(() => result.current.save());
    expect(save).not.toHaveBeenCalled();
  });

  it("rebases onto a changed initial fully when clean and under the edited keys when dirty", () => {
    const { result, rerender } = setup();
    rerender({ initial: { ...base, title: "Server" } });
    expect(result.current.values.title).toBe("Server");

    act(() => result.current.setField("qty", 9));
    rerender({ initial: { ...base, title: "Server2" } });
    expect(result.current.values.qty).toBe(9);
    expect(result.current.values.title).toBe("Server2");
    expect(result.current.changedKeys).toEqual(["qty"]);
  });

  it("adopts a fresher initial that arrived while the save ran", async () => {
    const refreshed: Order = { ...base, title: "Coffee", tags: [{ name: "a" }, { name: "server" }] };
    let rerender: (props: { initial: Order | null }) => void = () => {};
    const save = vi.fn(async () => rerender({ initial: refreshed }));
    const hook = setup({ save });
    rerender = hook.rerender;

    act(() => hook.result.current.setField("title", "Coffee"));
    await act(() => hook.result.current.save());

    expect(hook.result.current.values).toEqual(refreshed);
    expect(hook.result.current.isDirty).toBe(false);
  });

  it("registers beforeunload only while dirty", () => {
    const add = vi.spyOn(window, "addEventListener");
    const remove = vi.spyOn(window, "removeEventListener");
    const { result } = setup();
    expect(add.mock.calls.some(([t]) => t === "beforeunload")).toBe(false);
    act(() => result.current.setField("qty", 2));
    expect(add.mock.calls.some(([t]) => t === "beforeunload")).toBe(true);
    act(() => result.current.cancel());
    expect(remove.mock.calls.some(([t]) => t === "beforeunload")).toBe(true);
    add.mockRestore();
    remove.mockRestore();
  });

  it("keeps only the user's edited keys when initial changes under a dirty draft", () => {
    const { result, rerender } = setup();
    act(() => result.current.setField("title", "Mine"));
    rerender({ initial: { ...base, qty: 9, title: "Server" } });
    expect(result.current.values).toEqual({ ...base, qty: 9, title: "Mine" });
    expect(result.current.changedKeys).toEqual(["title"]);
  });

  it("keeps keys edited during a save when a fresher initial arrives mid-save", async () => {
    let release: () => void = () => {};
    const { result, rerender } = setup({ save: () => new Promise<void>((r) => (release = r)) });
    act(() => result.current.setField("title", "Saved"));
    let pending: Promise<void> = Promise.resolve();
    act(() => {
      pending = result.current.save();
    });
    act(() => result.current.setField("qty", 7));
    rerender({ initial: { ...base, title: "Saved", tags: [{ name: "z" }] } });
    await act(async () => {
      release();
      await pending;
    });
    expect(result.current.values).toEqual({ title: "Saved", qty: 7, tags: [{ name: "z" }] });
    expect(result.current.changedKeys).toEqual(["qty"]);
  });

  it("lets a refetch that lands right after a save replace the saved keys", async () => {
    let release: () => void = () => {};
    const { result, rerender } = setup({ save: () => new Promise<void>((r) => (release = r)) });
    act(() => result.current.setField("tags", [{ name: "mine" }]));
    let pending: Promise<void> = Promise.resolve();
    act(() => {
      pending = result.current.save();
    });
    await act(async () => {
      release();
      await pending;
      flushSync(() => rerender({ initial: { ...base, tags: [{ name: "server" }] } }));
    });
    expect(result.current.values.tags).toEqual([{ name: "server" }]);
    expect(result.current.isDirty).toBe(false);
  });

  it("forgets the keys entered on one record when the form moves to another", async () => {
    const { result, rerender, save } = setup();
    act(() => result.current.setField("title", "X"));
    act(() => result.current.setField("title", base.title));
    rerender({ initial: { ...base, title: "Other" } });
    act(() => result.current.setField("qty", 2));
    await act(() => result.current.save());
    expect(save.mock.calls[0]![2]).toEqual(new Set(["qty"]));
  });

  it("no longer reports a reverted key as entered", async () => {
    const { result, save } = setup();
    act(() => result.current.setField("title", "X"));
    act(() => result.current.setField("qty", 2));
    act(() => result.current.revertField("title"));
    await act(() => result.current.save());
    expect(save.mock.calls[0]![2]).toEqual(new Set(["qty"]));
  });
});
