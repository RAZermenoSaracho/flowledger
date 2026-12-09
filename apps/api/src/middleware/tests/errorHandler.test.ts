import { ParseError, QueryValidationError } from "datasieve";
import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { mockResponse } from "../../tests/helpers/httpMocks.js";
import { HttpError } from "../../utils/httpError.js";
import { errorHandler } from "../errorHandler.js";

describe("errorHandler", () => {
  it("logs an unexpected error without its message and keeps the 500 response", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = mockResponse();
    const req = { method: "POST", baseUrl: "/users", route: { path: "/:id" }, url: "/users/42?email=a@b.io" };

    errorHandler(new Error("Unique constraint on alice@example.com"), req as never, res, vi.fn());

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ message: "Internal server error" });
    const logged = JSON.stringify(spy.mock.calls);
    expect(logged).toContain("POST /users/:id");
    expect(logged).not.toContain("alice@example.com");
    expect(logged).not.toContain("a@b.io");
    spy.mockRestore();
  });

  it.each([
    ["entity.parse.failed", 400],
    ["entity.too.large", 413],
    ["encoding.unsupported", 415],
    ["charset.unsupported", 415]
  ])("maps body-parser error %s to %i without logging it as unhandled", (type, status) => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = mockResponse();

    errorHandler(Object.assign(new SyntaxError("Unexpected token"), { type, status }), {} as never, res, vi.fn());

    expect(res.status).toHaveBeenCalledWith(status);
    expect(res.json).toHaveBeenCalledWith({ message: expect.any(String) });
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("maps a ZodError to a 400 with flattened issues", () => {
    const res = mockResponse();
    const result = z.object({ name: z.string() }).safeParse({ name: 1 });

    errorHandler(result.error, {} as never, res, vi.fn());

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      message: "Validation failed",
      issues: expect.objectContaining({ fieldErrors: expect.anything() })
    });
  });

  it("maps a datasieve ParseError to a 400 with its issues", () => {
    const res = mockResponse();
    const error = new ParseError("bad filter", [{ path: "amount" }] as never);

    errorHandler(error, {} as never, res, vi.fn());

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      message: "bad filter",
      issues: [{ path: "amount" }]
    });
  });

  it("maps a datasieve QueryValidationError to a 400 with its issues", () => {
    const res = mockResponse();
    const error = new QueryValidationError("invalid query", [
      { path: "sort" }
    ] as never);

    errorHandler(error, {} as never, res, vi.fn());

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      message: "invalid query",
      issues: [{ path: "sort" }]
    });
  });

  it("maps an HttpError to its status code and message", () => {
    const res = mockResponse();
    const error = new HttpError(404, "Thing not found");

    errorHandler(error, {} as never, res, vi.fn());

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({ message: "Thing not found" });
  });

  it("spreads object HttpError details into the response body", () => {
    const res = mockResponse();
    const error = new HttpError(400, "Batch failed", { failedIds: ["a", "b"] });

    errorHandler(error, {} as never, res, vi.fn());

    expect(res.json).toHaveBeenCalledWith({
      message: "Batch failed",
      failedIds: ["a", "b"]
    });
  });

  it("omits non-object HttpError details from the response body", () => {
    const res = mockResponse();
    const error = new HttpError(400, "Bad input", "not an object");

    errorHandler(error, {} as never, res, vi.fn());

    expect(res.json).toHaveBeenCalledWith({ message: "Bad input" });
  });

  it("logs and returns a 500 for an unrecognized error", () => {
    const res = mockResponse();
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const error = new Error("boom");

    errorHandler(error, { method: "GET", baseUrl: "" } as never, res, vi.fn());

    expect(consoleSpy).toHaveBeenCalledWith("Unhandled error", expect.objectContaining({ name: "Error" }));
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ message: "Internal server error" });
    consoleSpy.mockRestore();
  });

  it("returns 400 for a malformed JSON body and 413 for an oversized one through a real json parser", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const app = express();
    app.use(express.json({ limit: "1kb" }));
    app.post("/echo", (_req, res) => res.json({ ok: true }));
    app.use(errorHandler);

    const bad = await request(app).post("/echo").set("Content-Type", "application/json").send("{bad");
    const big = await request(app).post("/echo").send({ blob: "x".repeat(2000) });

    expect(bad.status).toBe(400);
    expect(bad.body).toEqual({ message: "Invalid request body" });
    expect(big.status).toBe(413);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
