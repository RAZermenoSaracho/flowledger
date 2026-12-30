import { beforeEach, describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

vi.mock("../apply.service.js", () => ({
  applySharedExpenseToTransaction: vi.fn(),
  sharedExpenseResponseInclude: {}
}));

vi.mock("../read.service.js", () => ({
  getSharedExpenseById: vi.fn()
}));

vi.mock("../../../notifications/services/create.service.js", () => ({
  createDedupedNotifications: vi.fn()
}));

const { applySharedExpenseToTransaction } = await import("../apply.service.js");
const { getSharedExpenseById } = await import("../read.service.js");
const { createDedupedNotifications } = await import("../../../notifications/services/create.service.js");
const applyMock = vi.mocked(applySharedExpenseToTransaction);
const getByIdMock = vi.mocked(getSharedExpenseById);
const notifyMock = vi.mocked(createDedupedNotifications);

const { respondToSharedExpense, updateSharedExpense } = await import("../update.service.js");

const transaction = { id: "txn-1", type: "expense", groupId: null, executionCurrency: "USD" };
const existing = { id: "se-1", transactionId: "txn-1", status: "open", ownerUserId: "owner-1", transaction };

describe("updateSharedExpense", () => {
  beforeEach(() => {
    prismaMock.sharedExpense.findUniqueOrThrow.mockResolvedValue(existing as never);
    (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)((arg) =>
      typeof arg === "function" ? (arg as (tx: unknown) => unknown)(prismaMock) : Promise.resolve(arg)
    );
  });

  it("throws a 404 when not owned by the user", async () => {
    prismaMock.sharedExpense.findFirst.mockResolvedValue(null);

    await expect(updateSharedExpense("user-1", "se-1", {} as never)).rejects.toThrow("Shared expense not found");
    expect(prismaMock.sharedExpense.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "se-1", ownerUserId: "user-1" } })
    );
  });

  it("rejects moving the shared expense to another transaction", async () => {
    prismaMock.sharedExpense.findFirst.mockResolvedValue(existing as never);

    await expect(
      updateSharedExpense("owner-1", "se-1", { transactionId: "txn-2" } as never)
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it("applies the record as it is inside the transaction, not as first read", async () => {
    const moved = { ...transaction, executionCurrency: "MXN" };
    prismaMock.sharedExpense.findFirst.mockResolvedValue(existing as never);
    prismaMock.sharedExpense.findUniqueOrThrow.mockResolvedValue({ ...existing, transaction: moved } as never);
    applyMock.mockResolvedValue({ id: "se-1" } as never);

    await updateSharedExpense("owner-1", "se-1", { title: "Renamed" } as never);

    expect(applyMock.mock.calls.at(-1)![2]).toBe(moved);
  });

  it("leaves participants untouched when none are given", async () => {
    prismaMock.sharedExpense.findFirst.mockResolvedValue(existing as never);
    applyMock.mockResolvedValue({ id: "se-1" } as never);

    await updateSharedExpense("owner-1", "se-1", { title: "Renamed" } as never);

    expect(applyMock).toHaveBeenCalledWith(expect.anything(), "owner-1", transaction, "expense", {
      enabled: true,
      title: "Renamed",
      participants: undefined
    }, undefined);
  });

  it("returns the legacy status update with live participant labels", async () => {
    prismaMock.sharedExpense.findFirst.mockResolvedValue(existing as never);
    applyMock.mockResolvedValue({ id: "se-1" } as never);
    prismaMock.sharedExpense.update.mockResolvedValue({
      id: "se-1",
      participants: [
        {
          participantName: "Real Name",
          user: { id: "u2", username: "friend", name: "Real Name", identityVisibility: "username_only" }
        }
      ]
    } as never);
    (prismaMock.$transaction.mockImplementation as unknown as (fn: (arg: unknown) => unknown) => unknown)((arg) =>
      typeof arg === "function" ? (arg as (tx: unknown) => unknown)(prismaMock) : Promise.resolve(arg)
    );

    const result = await updateSharedExpense("owner-1", "se-1", { status: "settled" } as never);

    expect(result).toMatchObject({ participants: [{ participantName: "@friend" }] });
  });

  it("maps legacy participants to the diffing shape and ignores client payment fields", async () => {
    prismaMock.sharedExpense.findFirst.mockResolvedValue(existing as never);
    applyMock.mockResolvedValue({ id: "se-1" } as never);

    await updateSharedExpense("owner-1", "se-1", {
      participants: [{ userId: "user-2", participantName: "x", shareAmount: "30", paidAmount: "30", status: "paid" }]
    } as never);

    expect(applyMock.mock.calls[0]?.[4]).toEqual({
      enabled: true,
      title: undefined,
      participants: [{ userId: "user-2", share: "30" }]
    });
  });
});

describe("updateSharedExpense on a detached shared expense", () => {
  const detached = { id: "se-1", transactionId: null, status: "open", ownerUserId: "owner-1", transaction: null };

  it("returns a 409 without ids for participant edits and writes nothing", async () => {
    prismaMock.sharedExpense.findFirst.mockResolvedValue(detached as never);

    await expect(
      updateSharedExpense("owner-1", "se-1", { participants: [{ userId: "user-2", participantName: "x", shareAmount: "30" }] } as never)
    ).rejects.toMatchObject({
      statusCode: 409,
      message: "The original transaction was deleted; this shared expense can no longer be edited."
    });
    expect(applyMock).not.toHaveBeenCalled();
    expect(prismaMock.sharedExpense.update).not.toHaveBeenCalled();
  });

  it("still lets the owner change title and status from the snapshot", async () => {
    prismaMock.sharedExpense.findFirst.mockResolvedValue(detached as never);
    prismaMock.sharedExpense.update.mockResolvedValue({ id: "se-1", participants: [] } as never);

    await updateSharedExpense("owner-1", "se-1", { title: "Renamed", status: "settled" } as never);

    expect(prismaMock.sharedExpense.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "se-1" }, data: { title: "Renamed", status: "settled" } })
    );
    expect(applyMock).not.toHaveBeenCalled();
  });
});

describe("respondToSharedExpense", () => {
  const participantRow = (acceptance = "proposed", id = "p1") => ({
    id,
    acceptance,
    sharedExpenseId: "se-1",
    sharedExpense: { ownerUserId: "owner-1", title: "Dinner", transactionId: "txn-1" },
    user: { id: "user-2", username: "friend", name: "Friend", identityVisibility: "username_only" }
  });
  const rows = (...found: ReturnType<typeof participantRow>[]) =>
    prismaMock.sharedExpenseParticipant.findMany.mockResolvedValue(found as never);

  beforeEach(() => {
    notifyMock.mockClear();
    prismaMock.sharedExpenseParticipant.updateMany.mockReset();
    getByIdMock.mockResolvedValue({ id: "se-1" } as never);
  });

  it("is scoped by sharedExpenseId and the caller, so the owner or a stranger gets 404", async () => {
    rows();

    await expect(respondToSharedExpense("owner-1", "se-1", "accepted")).rejects.toMatchObject({ statusCode: 404 });
    expect(prismaMock.sharedExpenseParticipant.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { sharedExpenseId: "se-1", userId: "owner-1" } })
    );
    expect(prismaMock.sharedExpenseParticipant.updateMany).not.toHaveBeenCalled();
  });

  it("accepts a proposed share and notifies the owner", async () => {
    rows(participantRow());
    prismaMock.sharedExpenseParticipant.updateMany.mockResolvedValue({ count: 1 });

    await respondToSharedExpense("user-2", "se-1", "accepted");

    expect(prismaMock.sharedExpenseParticipant.updateMany).toHaveBeenCalledWith({
      where: { id: "p1", userId: "user-2", acceptance: "proposed" },
      data: { acceptance: "accepted" }
    });
    expect(notifyMock.mock.calls[0]?.[1]).toMatchObject([
      { userId: "owner-1", senderUserId: "user-2", type: "shared_expense_accepted" }
    ]);
  });

  it("rejects a proposed share and notifies the owner", async () => {
    rows(participantRow());
    prismaMock.sharedExpenseParticipant.updateMany.mockResolvedValue({ count: 1 });

    await respondToSharedExpense("user-2", "se-1", "rejected");

    expect(notifyMock.mock.calls.at(-1)?.[1]).toMatchObject([{ type: "shared_expense_rejected" }]);
  });

  it("answers only the given participantId and leaves the caller's other rows alone", async () => {
    rows(participantRow("proposed", "p2"));
    prismaMock.sharedExpenseParticipant.updateMany.mockResolvedValue({ count: 1 });

    await respondToSharedExpense("user-2", "se-1", "rejected", "p2");

    expect(prismaMock.sharedExpenseParticipant.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { sharedExpenseId: "se-1", userId: "user-2", id: "p2" } })
    );
    expect(prismaMock.sharedExpenseParticipant.updateMany).toHaveBeenCalledTimes(1);
    expect(notifyMock.mock.calls[0]?.[1]).toMatchObject([{ metadata: { participantId: "p2" } }]);
  });

  it("without participantId answers every proposed row and skips the already answered ones", async () => {
    rows(participantRow("accepted", "p1"), participantRow("proposed", "p2"), participantRow("proposed", "p3"));
    prismaMock.sharedExpenseParticipant.updateMany.mockResolvedValue({ count: 1 });

    await respondToSharedExpense("user-2", "se-1", "accepted");

    expect(prismaMock.sharedExpenseParticipant.updateMany.mock.calls.map((call) => call[0].where)).toMatchObject([
      { id: "p2" },
      { id: "p3" }
    ]);
    expect(notifyMock.mock.calls[0]?.[1]).toHaveLength(2);
  });

  it.each(["accepted", "rejected"])("returns 400 and changes nothing when the share is already %s", async (state) => {
    rows(participantRow(state));
    prismaMock.sharedExpenseParticipant.updateMany.mockResolvedValue({ count: 0 });

    await expect(respondToSharedExpense("user-2", "se-1", "accepted")).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.sharedExpenseParticipant.updateMany).not.toHaveBeenCalled();
    await expect(respondToSharedExpense("user-2", "se-1", "accepted", "p1")).rejects.toMatchObject({ statusCode: 400 });
    expect(notifyMock).not.toHaveBeenCalled();
  });
});
