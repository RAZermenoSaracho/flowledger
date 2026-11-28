import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

vi.mock("../apply.service.js", () => ({
  removeSharedExpense: vi.fn()
}));

const { removeSharedExpense } = await import("../apply.service.js");
const { deleteSharedExpense } = await import("../delete.service.js");

const D = (value: number) => new Prisma.Decimal(String(value));
const participant = (overrides: Record<string, unknown> = {}) => ({
  id: "p1",
  userId: "user-b",
  participantName: "@friend",
  acceptance: "proposed",
  paidAmount: D(0),
  settlementRequests: [],
  ...overrides
});

/** Runs the Serializable `$transaction` callback against `prismaMock` and records the options. */
function runTransactions() {
  const calls: unknown[] = [];
  (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)(
    (arg: unknown, options?: unknown) => {
      calls.push(options);
      return typeof arg === "function" ? (arg as (tx: unknown) => unknown)(prismaMock) : Promise.resolve(arg);
    }
  );
  return calls;
}

describe("deleteSharedExpense", () => {
  it("throws a 404 when not owned by the user", async () => {
    runTransactions();
    prismaMock.sharedExpense.findFirst.mockResolvedValue(null);

    await expect(deleteSharedExpense("user-1", "se-1")).rejects.toThrow("Shared expense not found");
    expect(prismaMock.sharedExpense.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "se-1", ownerUserId: "user-1" } })
    );
  });

  it.each(["proposed", "rejected"])("deletes and notifies when every share is %s, in a Serializable transaction", async (acceptance) => {
    const options = runTransactions();
    const existing = { id: "se-1", participants: [participant({ acceptance })] };
    prismaMock.sharedExpense.findFirst.mockResolvedValue(existing as never);

    await deleteSharedExpense("user-1", "se-1");

    expect(removeSharedExpense).toHaveBeenCalledWith(prismaMock, "user-1", existing);
    expect(options[0]).toEqual({ isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  });

  it.each([
    ["an accepted share", { acceptance: "accepted" }],
    ["a payment", { paidAmount: D(5) }],
    ["a pending settlement", { settlementRequests: [{ status: "pending", amount: D(5) }] }],
    ["an approved settlement", { settlementRequests: [{ status: "approved", amount: D(5) }] }]
  ])("is blocked with 409 by %s and changes nothing", async (_label, overrides) => {
    runTransactions();
    vi.mocked(removeSharedExpense).mockClear();
    prismaMock.sharedExpense.findFirst.mockResolvedValue({ id: "se-1", participants: [participant(overrides)] } as never);

    await expect(deleteSharedExpense("user-1", "se-1")).rejects.toMatchObject({
      statusCode: 409,
      message: expect.not.stringMatching(/se-1|p1|user-b/)
    });
    expect(removeSharedExpense).not.toHaveBeenCalled();
  });

  it("maps a serialization failure to 409", async () => {
    prismaMock.$transaction.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("conflict", { code: "P2034", clientVersion: "x" })
    );

    await expect(deleteSharedExpense("user-1", "se-1")).rejects.toMatchObject({ statusCode: 409 });
  });

  it("lets a failing delete roll back by propagating its error", async () => {
    runTransactions();
    prismaMock.sharedExpense.findFirst.mockResolvedValue({ id: "se-1", participants: [] } as never);
    vi.mocked(removeSharedExpense).mockRejectedValueOnce(new Error("boom"));

    await expect(deleteSharedExpense("user-1", "se-1")).rejects.toThrow("boom");
  });
});
