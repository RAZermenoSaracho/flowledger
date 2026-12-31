import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import type { ReactNode } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { server } from "../../../../tests/mocks/server";
import type { Transaction } from "../../../../types/transactions.types";
import { draftFromTransaction, newTransactionDraft } from "../../utils/transactionDraft";
import { useTransactionForm } from "../useTransactionForm";

const API_URL = "http://localhost:4000";
const stored = {
  id: "tx-1",
  name: "Groceries",
  amount: "42.5",
  executionCurrency: "USD",
  type: "expense",
  date: "2026-05-31T21:33:15.979Z"
} as Transaction;

function Probe() {
  const location = useLocation();
  return <span>{location.pathname} {location.state?.from}</span>;
}

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[{ pathname: "/transactions/new", state: { from: "/debts" } }]}>
        <Routes>
          <Route path="*" element={<>{children}<Probe /></>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("useTransactionForm", () => {
  it("has an empty draft while loading", () => {
    const { result } = renderHook(() => useTransactionForm({ initial: null, original: null }), { wrapper });
    expect(result.current.values).toEqual({});
  });

  it("blocks save of an invalid new draft", async () => {
    let called = false;
    server.use(
      http.post(`${API_URL}/transactions`, () => {
        called = true;
        return HttpResponse.json({ transaction: stored });
      })
    );
    const initial = newTransactionDraft("USD", "2026-11-05T14:30");
    const { result } = renderHook(() => useTransactionForm({ initial, original: null }), { wrapper });

    act(() => result.current.setField("notes", "x"));
    await act(() => result.current.save());

    expect(called).toBe(false);
    expect(result.current.fieldErrors.name).toBeDefined();
  });

  it("saves a changed existing transaction with one PUT of the changed fields", async () => {
    let body: unknown;
    server.use(
      http.put(`${API_URL}/transactions/tx-1`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ transaction: stored });
      })
    );
    const initial = draftFromTransaction(stored);
    const { result } = renderHook(() => useTransactionForm({ initial, original: stored }), { wrapper });

    act(() => result.current.setField("notes", "hello"));
    await act(() => result.current.save());

    expect(body).toEqual({ notes: "hello" });
    await waitFor(() => expect(result.current.isDirty).toBe(false));
  });

  it("lands on the created transaction after saving a new draft", async () => {
    server.use(http.post(`${API_URL}/transactions`, () => HttpResponse.json({ transaction: { id: "tx-9" } })));
    const initial = newTransactionDraft("USD", "2026-11-05T14:30");
    const { result } = renderHook(() => useTransactionForm({ initial, original: null }), { wrapper });

    act(() => result.current.update((d) => ({ ...d, name: "Dinner", amount: "10" })));
    await act(() => result.current.save());

    await waitFor(() => expect(document.body).toHaveTextContent("/transactions/tx-9 /debts"));
  });

  it("puts a server field error on that field and keeps the draft", async () => {
    server.use(
      http.put(`${API_URL}/transactions/tx-1`, () =>
        HttpResponse.json({ message: "Too low", issues: { fieldErrors: { amount: ["Too low"] } } }, { status: 400 })
      )
    );
    const initial = draftFromTransaction(stored);
    const { result } = renderHook(() => useTransactionForm({ initial, original: stored }), { wrapper });

    act(() => result.current.setField("amount", "1"));
    await act(() => result.current.save());

    expect(result.current.fieldErrors.amount).toBe("Too low");
    expect(result.current.values.amount).toBe("1");
  });

  it("sends the re-entered shares after a currency change, even when the numbers are unchanged", async () => {
    let body: unknown;
    server.use(
      http.put(`${API_URL}/transactions/tx-1`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ transaction: stored });
      })
    );
    const shared = {
      ...stored,
      sharedExpense: {
        title: "Trip",
        participants: [{ id: "p1", userId: "u2", participantName: "F", shareAmount: "10", paidAmount: "0" }]
      }
    } as unknown as Transaction;
    const initial = draftFromTransaction(shared);
    const { result } = renderHook(() => useTransactionForm({ initial, original: shared }), { wrapper });

    act(() => result.current.update((current) => ({ ...current, executionCurrency: "MXN" })));
    expect(result.current.values.participants[0]!.shareAmount).toBe("");
    act(() => result.current.revertField("executionCurrency"));
    expect(result.current.values.participants[0]!.shareAmount).toBe("10");
    expect(result.current.isDirty).toBe(false);

    act(() => result.current.update((current) => ({ ...current, executionCurrency: "MXN" })));
    await act(() => result.current.save());
    expect(body).toBeUndefined();
    act(() =>
      result.current.update((current) => ({
        ...current,
        participants: current.participants.map((participant) => ({ ...participant, shareAmount: "10" }))
      }))
    );
    await act(() => result.current.save());

    expect(body).toEqual({
      executionCurrency: "MXN",
      sharedExpense: { enabled: true, title: "Trip", participants: [{ id: "p1", userId: "u2", share: "10" }] }
    });
  });

  const split = (paidAmount: string, extra: object = {}) =>
    ({
      ...stored,
      amount: "200",
      ...extra,
      sharedExpense: {
        title: "Trip",
        participants: [{ id: "p1", userId: "u2", participantName: "F", shareAmount: "100", paidAmount }]
      }
    }) as unknown as Transaction;

  it.each([
    ["paid", split("10")],
    ["requested", split("0", { relatedSettlements: [{ status: "pending", participantId: "p1" }] })]
  ])("keeps the shares and says why at once when they are already %s", (_, shared) => {
    const initial = draftFromTransaction(shared);
    const { result } = renderHook(() => useTransactionForm({ initial, original: shared }), { wrapper });

    act(() => result.current.update((current) => ({ ...current, executionCurrency: "MXN" })));

    expect(result.current.values.participants[0]!.shareAmount).toBe("100");
    expect(result.current.fieldErrors.executionCurrency).toContain("can't be changed");
  });

  it("moves an equal share back when the amount is reverted", () => {
    const shared = split("0");
    const initial = draftFromTransaction(shared);
    const { result } = renderHook(() => useTransactionForm({ initial, original: shared }), { wrapper });

    act(() => result.current.update((current) => ({ ...current, executionCurrency: "MXN" })));
    act(() => result.current.update((current) => ({ ...current, amount: "100" })));
    expect(result.current.values.participants[0]!.shareAmount).toBe("50.00");
    act(() => result.current.revertField("amount"));

    expect(result.current.values.participants[0]!.shareAmount).toBe("100.00");
    expect(result.current.fieldErrors.executionCurrency).toBeUndefined();
  });
});
