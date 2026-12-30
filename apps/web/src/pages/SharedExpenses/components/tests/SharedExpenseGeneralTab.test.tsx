import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { SharedExpense } from "../../../../types/sharedExpenses.types";
import { SharedExpenseGeneralTab } from "../SharedExpenseGeneralTab";

const draft = { values: { title: "Dinner", status: "open" }, fieldErrors: {}, changedKeys: [] } as never;
const detached = (originDate: string | null) =>
  ({ status: "open", totalAmount: "100", transaction: null, originTransactionDeleted: true, originDate, participants: [] }) as unknown as SharedExpense;

describe("SharedExpenseGeneralTab", () => {
  it("shows the stored date of a deleted original, and says when it is unknown", () => {
    const { unmount } = render(<SharedExpenseGeneralTab sharedExpense={detached("2024-03-10T12:00:00.000Z")} draft={draft} readOnly currentUserId="u" />);
    expect(screen.getByText(/2024/)).toBeInTheDocument();
    unmount();

    render(<SharedExpenseGeneralTab sharedExpense={detached(null)} draft={draft} readOnly currentUserId="u" />);
    expect(screen.getByText("Unknown")).toBeInTheDocument();
  });
});
