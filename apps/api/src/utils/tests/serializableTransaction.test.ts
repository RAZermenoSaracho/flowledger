import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { prismaMock } from "../../tests/helpers/prismaMock.js";
import { runSerializable } from "../serializableTransaction.js";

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
