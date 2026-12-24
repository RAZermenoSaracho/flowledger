import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Category } from "../../../../types/categories.types";
import { useCategoryRecordActions } from "../useCategoryRecordActions";

const category = (id: string) => ({ id, name: id, isArchived: false }) as Category;

describe("useCategoryRecordActions", () => {
  it("keeps pending state and refusals to the category that asked", async () => {
    let refuse!: (error: Error) => void;
    const archive = { mutateAsync: vi.fn(() => new Promise((_resolve, reject) => (refuse = reject))) };
    const { result } = renderHook(() =>
      useCategoryRecordActions({ archive, restore: archive, remove: archive })
    );

    act(() => result.current.actionsFor(category("a")).onArchive());
    expect(result.current.actionsFor(category("a")).deletePending).toBe(true);
    expect(result.current.actionsFor(category("b")).deletePending).toBe(false);
    act(() => refuse(new Error("Refused")));

    await waitFor(() => expect(result.current.errorFor("a")).toBe("Refused"));
    expect(result.current.errorFor("b")).toBeUndefined();
  });
});
