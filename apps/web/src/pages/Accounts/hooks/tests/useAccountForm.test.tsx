import type { Holding } from "@flowledger/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { HttpResponse, http } from "msw";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { server } from "../../../../tests/mocks/server";
import type { Account } from "../../../../types/accounts.types";
import { listingPatch, newHoldingDraft } from "../../utils/holdingsDraft";
import { useAccountForm } from "../useAccountForm";

const API_URL = "http://localhost:4000";

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } }
  });
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

const account: Account = {
  id: "acc-1",
  name: "Checking",
  type: "checking",
  identifier: "1234",
  currency: "USD",
  initialBalance: "500",
  isArchived: false,
  createdAt: "2024-01-01T00:00:00.000Z",
  updatedAt: "2024-01-01T00:00:00.000Z"
};

describe("useAccountForm", () => {
  it("has an empty draft while the account is loading", () => {
    const { result } = renderHook(() => useAccountForm(null), { wrapper });
    expect(result.current.values).toEqual({});
    expect(result.current.isDirty).toBe(false);
  });

  it("loads values from the account and tracks dirty state", () => {
    const { result } = renderHook(() => useAccountForm(account), { wrapper });
    expect(result.current.values).toEqual({
      name: "Checking",
      type: "checking",
      identifier: "1234",
      currency: "USD",
      initialBalance: "500",
      acceptsCrypto: false,
      creditLimit: "",
      statementClosingDay: "",
      paymentDueRule: "",
      paymentDueValue: "",
      billingTimeZone: "",
      annualInterestRate: "",
      goalAmount: "",
      goalDate: "",
      holdings: []
    });

    act(() => result.current.setField("name", "Everyday"));
    expect(result.current.isDirty).toBe(true);
    expect(result.current.changedKeys).toEqual(["name"]);
  });

  it("blocks save and shows the error when the name is empty", async () => {
    let called = false;
    server.use(
      http.put(`${API_URL}/accounts/acc-1`, () => {
        called = true;
        return HttpResponse.json({ account });
      })
    );
    const { result } = renderHook(() => useAccountForm(account), { wrapper });

    act(() => result.current.setField("name", ""));
    await act(() => result.current.save());

    expect(called).toBe(false);
    expect(result.current.fieldErrors.name).toBeTruthy();
  });

  it("saves only the changed fields in one request, blank identifier as null", async () => {
    let body: unknown;
    server.use(
      http.put(`${API_URL}/accounts/acc-1`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ account });
      })
    );
    const { result } = renderHook(() => useAccountForm(account), { wrapper });

    act(() => {
      result.current.setField("name", "Everyday");
      result.current.setField("identifier", "");
      result.current.setField("initialBalance", "75.5");
    });
    await act(() => result.current.save());

    expect(body).toEqual({
      name: "Everyday",
      identifier: null,
      initialBalance: "75.5"
    });
    await waitFor(() => expect(result.current.isDirty).toBe(false));
  });

  it("keeps the draft and exposes the error when the server rejects", async () => {
    server.use(
      http.put(`${API_URL}/accounts/acc-1`, () =>
        HttpResponse.json({ error: { message: "Nope" } }, { status: 500 })
      )
    );
    const { result } = renderHook(() => useAccountForm(account), { wrapper });

    act(() => result.current.setField("name", "Everyday"));
    await act(() => result.current.save());

    expect(result.current.saveError).toBeTruthy();
    expect(result.current.values.name).toBe("Everyday");
    expect(result.current.isDirty).toBe(true);
  });

  it("coerces numeric card values from the API to strings and saves without throwing", async () => {
    const card = {
      ...account,
      type: "credit_card",
      creditLimit: 48000,
      annualInterestRate: 60
    } as unknown as Account;
    let body: unknown;
    server.use(
      http.put(`${API_URL}/accounts/acc-1`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ account: card });
      })
    );
    const { result } = renderHook(() => useAccountForm(card), { wrapper });

    expect(result.current.values.creditLimit).toBe("48000");
    expect(result.current.values.annualInterestRate).toBe("60");

    act(() => result.current.setField("name", "Card"));
    await act(() => result.current.save());

    expect(result.current.fieldErrors).toEqual({});
    expect(body).toEqual({ name: "Card" });
  });

  it("sends initialBalance for an investment account, its starting cash", async () => {
    let body: unknown;
    server.use(
      http.put(`${API_URL}/accounts/acc-1`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ account });
      })
    );
    const investment: Account = { ...account, type: "investment", initialBalance: "999" };
    const { result } = renderHook(() => useAccountForm(investment), { wrapper });

    act(() => {
      result.current.setField("name", "Brokerage");
      result.current.setField("initialBalance", "1");
    });
    await act(() => result.current.save());

    expect(body).toEqual({ name: "Brokerage", initialBalance: "1" });
  });

  it("removes the cash of the new currency in the account update itself", async () => {
    let body: unknown;
    server.use(
      http.put(`${API_URL}/accounts/acc-1`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json({ account });
      })
    );
    const euros = {
      id: "h-eur", accountId: "acc-1", kind: "fiat", code: "EUR", name: null, unit: null, quantity: "10",
      manualUnitPrice: null, manualPriceCurrency: null, manualPricedAt: null, exchange: null, quoteCurrency: null
    } as unknown as Holding;
    const saveHoldings = vi.fn();
    const investment: Account = { ...account, type: "investment" };
    const binding = { saved: [euros], save: saveHoldings };
    const { result } = renderHook(() => useAccountForm(investment, undefined, binding), { wrapper });

    act(() => {
      result.current.setField("currency", "EUR");
      result.current.setField("holdings", []);
    });
    await act(() => result.current.save());

    expect(body).toEqual({ currency: "EUR", removeHoldingIds: ["h-eur"] });
    expect(saveHoldings).not.toHaveBeenCalled();
  });

  describe("new account", () => {
    const created = { ...account, id: "acc-new", name: "Wallet" };

    function renderNew(onCreated = vi.fn()) {
      const rendered = renderHook(
        () => useAccountForm(null, { currency: "MXN", onCreated }),
        { wrapper }
      );
      return { ...rendered, onCreated };
    }

    it("starts with an empty draft in the given currency", () => {
      const { result } = renderNew();
      expect(result.current.values).toEqual({
        name: "",
        type: "checking",
        identifier: "",
        currency: "MXN",
        initialBalance: "0",
        acceptsCrypto: false,
        creditLimit: "",
        statementClosingDay: "",
        paymentDueRule: "",
        paymentDueValue: "",
        billingTimeZone: "",
        annualInterestRate: "",
        goalAmount: "",
        goalDate: "",
        holdings: []
      });
      expect(result.current.isDirty).toBe(false);
    });

    it("posts a checking account once with no card fields and reports the created account", async () => {
      const bodies: unknown[] = [];
      server.use(
        http.post(`${API_URL}/accounts`, async ({ request }) => {
          bodies.push(await request.json());
          return HttpResponse.json({ account: created }, { status: 201 });
        })
      );
      const { result, onCreated } = renderNew();

      act(() => {
        result.current.setField("name", " Wallet ");
        result.current.setField("initialBalance", "120.5");
      });
      await act(() => result.current.save());

      expect(bodies).toEqual([
        {
          name: "Wallet",
          type: "checking",
          identifier: null,
          currency: "MXN",
          initialBalance: "120.5"
        }
      ]);
      expect(onCreated).toHaveBeenCalledWith(created);
    });

    it("posts the initial balance of a crypto account, its starting cash", async () => {
      const bodies: Record<string, unknown>[] = [];
      server.use(
        http.post(`${API_URL}/accounts`, async ({ request }) => {
          bodies.push((await request.json()) as Record<string, unknown>);
          return HttpResponse.json({ account: created }, { status: 201 });
        })
      );
      const { result } = renderNew();

      act(() => {
        result.current.setField("name", "Wallet");
        result.current.setField("type", "crypto");
        result.current.setField("initialBalance", "250");
      });
      await act(() => result.current.save());

      expect(bodies[0]).toMatchObject({ type: "crypto", initialBalance: "250" });
    });

    it("posts the card settings for a credit card", async () => {
      let body: unknown;
      server.use(
        http.post(`${API_URL}/accounts`, async ({ request }) => {
          body = await request.json();
          return HttpResponse.json({ account: created }, { status: 201 });
        })
      );
      const { result } = renderNew();

      act(() => {
        result.current.setField("name", "Visa");
        result.current.setField("type", "credit_card");
        result.current.setField("creditLimit", "48000");
        result.current.setField("statementClosingDay", "15");
        result.current.setField("paymentDueRule", "days_after_closing");
        result.current.setField("paymentDueValue", "20");
        result.current.setField("billingTimeZone", "America/Mexico_City");
        result.current.setField("annualInterestRate", "60");
      });
      await act(() => result.current.save());

      expect(body).toMatchObject({
        type: "credit_card",
        creditLimit: "48000",
        statementClosingDay: 15,
        paymentDueRule: "days_after_closing",
        paymentDueValue: 20,
        billingTimeZone: "America/Mexico_City",
        annualInterestRate: "60"
      });
    });

    it("sends omitted optional card settings as null", async () => {
      let body: unknown;
      server.use(
        http.post(`${API_URL}/accounts`, async ({ request }) => {
          body = await request.json();
          return HttpResponse.json({ account: created }, { status: 201 });
        })
      );
      const { result } = renderNew();

      act(() => {
        result.current.setField("name", "Visa");
        result.current.setField("type", "credit_card");
      });
      await act(() => result.current.save());

      expect(body).toMatchObject({
        creditLimit: null,
        statementClosingDay: null,
        paymentDueRule: null,
        paymentDueValue: null,
        billingTimeZone: null,
        annualInterestRate: null
      });
    });

    it("does not post or call onCreated while the draft is invalid", async () => {
      let posted = false;
      server.use(
        http.post(`${API_URL}/accounts`, () => {
          posted = true;
          return HttpResponse.json({ account: created });
        })
      );
      const { result, onCreated } = renderNew();

      act(() => result.current.setField("identifier", "1234"));
      await act(() => result.current.save());

      expect(posted).toBe(false);
      expect(onCreated).not.toHaveBeenCalled();
      expect(result.current.fieldErrors.name).toBeTruthy();
    });
  });
});

describe("useAccountForm holdings conflicts", () => {
  const investment: Account = { ...account, type: "investment" };
  const holding = { kind: "stock", code: "AAPL", exchange: "XNGS" };

  function conflictError(identity = holding) {
    return Object.assign(new Error("Already there"), { duplicateHolding: identity });
  }

  function setup(error: Error) {
    const save = vi.fn().mockRejectedValue(error);
    const hook = renderHook(() => useAccountForm(investment, undefined, { saved: [], save }), { wrapper });
    act(() =>
      hook.result.current.setField("holdings", [
        {
          ...newHoldingDraft("stock", "USD"),
          ...listingPatch({ symbol: "AAPL", name: "Apple Inc", exchange: "NASDAQ", micCode: "XNGS", country: "US", currency: "USD", type: "stock" }),
          quantity: "2"
        }
      ])
    );
    return { ...hook, save };
  }

  it("puts a duplicate_holding error on the code field of the row that adds it and keeps the rows", async () => {
    const { result, save } = setup(conflictError());
    await act(() => result.current.save());

    expect(save).toHaveBeenCalledTimes(1);
    expect(result.current.fieldErrors["holdings.0.code"]).toBe("Already there");
    expect(result.current.saveError).toBe("Already there");
    expect(result.current.values.holdings).toHaveLength(1);
    expect(result.current.isDirty).toBe(true);
  });

  it("rethrows as a plain save error when no row matches or the error is not a conflict", async () => {
    const unmatched = setup(conflictError({ kind: "stock", code: "MSFT", exchange: "XNGS" }));
    await act(() => unmatched.result.current.save());
    expect(unmatched.result.current.saveError).toBe("Already there");
    expect(unmatched.result.current.fieldErrors["holdings.0.code"]).toBeUndefined();

    const plain = setup(new Error("Boom"));
    await act(() => plain.result.current.save());
    expect(plain.result.current.saveError).toBe("Boom");
    expect(plain.result.current.fieldErrors["holdings.0.code"]).toBeUndefined();
  });
});

describe("useAccountForm savings goal on a currency change", () => {
  const stored = { ...account, currency: "MXN", goalAmount: "100.5", goalDate: "2027-01-31" };
  const save = async (edit: (form: ReturnType<typeof useAccountForm>) => void) => {
    const bodies: unknown[] = [];
    server.use(
      http.put(`${API_URL}/accounts/acc-1`, async ({ request }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ account });
      })
    );
    const { result } = renderHook(() => useAccountForm(stored), { wrapper });
    act(() => edit(result.current));
    await act(() => result.current.save());
    return bodies;
  };

  it("sends an amount retyped as the stored one, so the goal is kept", async () => {
    expect(
      await save((form) => {
        form.setField("currency", "USD");
        form.setField("goalAmount", "1");
        form.setField("goalAmount", "100.5");
      })
    ).toEqual([{ currency: "USD", goalAmount: "100.5" }]);
  });

  it("does not let an untouched stored amount block a currency with fewer decimals", async () => {
    expect(await save((form) => form.setField("currency", "JPY"))).toEqual([{ currency: "JPY" }]);
  });
});
