import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { server } from "../../tests/mocks/server";
import { activeTimeZone } from "../../utils/dateTime";
import { ApiError } from "../api.client";
import { getFieldError, getTransactionsSummary, listTransactions } from "../transactions.client";

describe("getFieldError", () => {
  it("returns the first field-addressed validation error", () => {
    const error = new ApiError("Bad", { issues: { fieldErrors: { amount: ["Too low", "x"] } } }, 400);
    expect(getFieldError(error)).toEqual({ field: "amount", message: "Too low" });
  });

  it("returns null for errors that name no field", () => {
    expect(getFieldError(new ApiError("Bad", { issues: { fieldErrors: {} } }, 400))).toBeNull();
    expect(getFieldError(new ApiError("Bad", undefined, 500))).toBeNull();
    expect(getFieldError(new Error("net"))).toBeNull();
  });
});

describe("transaction list and summary", () => {
  it("send the active time zone, as the reports do", async () => {
    const zones: (string | null)[] = [];
    server.use(
      http.get("http://localhost:4000/transactions", ({ request }) => {
        zones.push(new URL(request.url).searchParams.get("timeZone"));
        return HttpResponse.json({ data: [], meta: {} });
      }),
      http.get("http://localhost:4000/transactions/summary", ({ request }) => {
        zones.push(new URL(request.url).searchParams.get("timeZone"));
        return HttpResponse.json({});
      })
    );

    await listTransactions();
    await getTransactionsSummary();

    expect(zones).toEqual([activeTimeZone(), activeTimeZone()]);
  });
});
