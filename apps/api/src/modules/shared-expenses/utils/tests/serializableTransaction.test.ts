import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";
import { runSerializable } from "../serializableTransaction.js";

describe("runSerializable", () => {
  it("runs the callback in a Serializable transaction and returns its result", async () => {
    prismaMock.$transaction.mockImplementation((async (fn: (tx: unknown) => unknown) => fn("tx")) as never);

    await expect(runSerializable(async (tx) => `ran ${String(tx)}`)).resolves.toBe("ran tx");
    expect(prismaMock.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.Serializable
    });
  });

  it("maps a serialization failure to a retryable 409", async () => {
    prismaMock.$transaction.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError("conflict", { code: "P2034", clientVersion: "x" })
    );

    await expect(runSerializable(async () => 1)).rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining("retry") });
  });

  it("passes any other error through", async () => {
    prismaMock.$transaction.mockRejectedValue(new Error("boom"));

    await expect(runSerializable(async () => 1)).rejects.toThrow("boom");
  });
});
