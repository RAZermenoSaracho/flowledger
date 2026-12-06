import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { prismaMock } from "../../tests/helpers/prismaMock.js";
import { runSerializable, SERIALIZABLE_MAX_ATTEMPTS } from "../serializableTransaction.js";

describe("runSerializable", () => {
  it("runs the callback in a Serializable transaction and returns its result", async () => {
    prismaMock.$transaction.mockImplementation((async (fn: (tx: unknown) => unknown) => fn("tx")) as never);

    await expect(runSerializable(async (tx) => `ran ${String(tx)}`, "Retry")).resolves.toBe("ran tx");
    expect(prismaMock.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable
    });
  });

  it("maps a serialization failure to a 409 with the caller's message", async () => {
    prismaMock.$transaction.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("conflict", { code: "P2034", clientVersion: "x" })
    );

    await expect(runSerializable(async () => 1, "Try again")).rejects.toMatchObject({ statusCode: 409, message: "Try again" });
  });

  it("retries a serialization failure and returns the later success", async () => {
    prismaMock.$transaction
      .mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("conflict", { code: "P2034", clientVersion: "x" }))
      .mockResolvedValueOnce("ok" as never);

    await expect(runSerializable(async () => 1, "Try again")).resolves.toBe("ok");
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(2);
  });

  it("gives up with a 409 after the maximum attempts", async () => {
    prismaMock.$transaction.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("conflict", { code: "P2034", clientVersion: "x" })
    );

    await expect(runSerializable(async () => 1, "Try again")).rejects.toMatchObject({ statusCode: 409 });
    expect(prismaMock.$transaction).toHaveBeenCalledTimes(SERIALIZABLE_MAX_ATTEMPTS);
  });

  it("maps a deadlock abort to the same 409", async () => {
    prismaMock.$transaction.mockRejectedValue(
      new Prisma.PrismaClientUnknownRequestError('PostgresError { code: "40P01", message: "deadlock detected" }', { clientVersion: "x" })
    );

    await expect(runSerializable(async () => 1, "Try again")).rejects.toMatchObject({ statusCode: 409, message: "Try again" });
  });

  it("passes any other error through", async () => {
    const unique = new Prisma.PrismaClientKnownRequestError("unique", { code: "P2002", clientVersion: "x" });
    prismaMock.$transaction.mockRejectedValue(unique);

    await expect(runSerializable(async () => 1, "Retry")).rejects.toBe(unique);
  });
});
