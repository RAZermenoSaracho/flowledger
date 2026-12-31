import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { prismaMock } from "../../../../tests/helpers/prismaMock.js";

vi.mock("../../utils/providerRegistry.js", () => ({
  getProvider: vi.fn()
}));

vi.mock("../../utils/institutionCatalog.js", () => ({
  findSelectedConnector: vi.fn(),
  findSelectedInstitution: vi.fn(),
  listAvailableConnectors: vi.fn().mockResolvedValue([]),
  listAvailableInstitutions: vi.fn().mockResolvedValue([])
}));

const { getProvider } = await import("../../utils/providerRegistry.js");
const {
  findSelectedConnector,
  findSelectedInstitution
} = await import("../../utils/institutionCatalog.js");

const getProviderMock = vi.mocked(getProvider);
const findSelectedConnectorMock = vi.mocked(findSelectedConnector);
const findSelectedInstitutionMock = vi.mocked(findSelectedInstitution);

const { confirmProviderAccounts, createConnection } = await import(
  "../providerConnections.create.service.js"
);

beforeEach(() => {
  prismaMock.providerAccount.updateMany.mockResolvedValue({ count: 1 });
});

describe("createConnection", () => {
  it("throws a 503 without starting a flow when the provider is unavailable", async () => {
    const createConnectionFlow = vi.fn();
    getProviderMock.mockReturnValue({
      isAvailable: () => false,
      createConnectionFlow
    } as never);

    await expect(
      createConnection("user-1", { provider: "syncfy" })
    ).rejects.toMatchObject({ statusCode: 503 });
    expect(createConnectionFlow).not.toHaveBeenCalled();
  });

  it("throws a 404 when the requested institution isn't available", async () => {
    findSelectedInstitutionMock.mockReturnValue(undefined);

    await expect(
      createConnection("user-1", { institutionId: "missing-inst" })
    ).rejects.toThrow("Institution is not available");
  });

  it("throws a 404 when neither institution nor connector match", async () => {
    findSelectedConnectorMock.mockReturnValue(undefined);
    getProviderMock.mockReturnValue({} as never);

    await expect(
      createConnection("user-1", { provider: "unknown-provider" })
    ).rejects.toThrow("Connector is not available");
  });

  it("throws a 501 when the provider has no connection flow or session support", async () => {
    findSelectedConnectorMock.mockReturnValue({
      provider: "syncfy",
      connectorId: "c1",
      title: "Syncfy"
    } as never);
    getProviderMock.mockReturnValue({} as never);

    await expect(
      createConnection("user-1", { provider: "syncfy" })
    ).rejects.toThrow("Institution connection is not configured");
  });

  it("uses createConnectionFlow for an institution-based connection", async () => {
    findSelectedInstitutionMock.mockReturnValue({
      provider: "syncfy",
      institutionId: "bbva",
      name: "BBVA"
    } as never);
    getProviderMock.mockReturnValue({
      createConnectionFlow: vi.fn().mockResolvedValue({
        provider: "syncfy",
        token: "tok-1",
        widget: { config: {} }
      })
    } as never);

    const result = await createConnection("user-1", { institutionId: "bbva" });

    expect(result).toMatchObject({
      provider: "syncfy",
      institutionId: "bbva",
      institutionName: "BBVA",
      token: "tok-1"
    });
  });

  it("falls back to createSession for a bare connector connection", async () => {
    findSelectedConnectorMock.mockReturnValue({
      provider: "syncfy",
      connectorId: "c1",
      title: "Syncfy México"
    } as never);
    getProviderMock.mockReturnValue({
      createSession: vi.fn().mockResolvedValue({ provider: "syncfy", token: "tok-2" })
    } as never);

    const result = await createConnection("user-1", { provider: "syncfy" });

    expect(result).toMatchObject({
      provider: "syncfy",
      connectorId: "c1",
      institutionName: "Syncfy México",
      token: "tok-2"
    });
  });
});

describe("confirmProviderAccounts", () => {
  it("throws a 404 when the provider account isn't owned by the user", async () => {
    prismaMock.providerAccount.findFirst.mockResolvedValue(null);

    await expect(
      confirmProviderAccounts("user-1", [{ providerAccountId: "pa-1" }])
    ).rejects.toThrow("Imported provider account was not found");
  });

  it("returns the summary unchanged when already linked", async () => {
    prismaMock.providerAccount.findFirst.mockResolvedValue({
      id: "pa-1",
      accountId: "acc-1",
      accountMetadata: {},
      account: { id: "acc-1" },
      connection: null
    } as never);

    const result = await confirmProviderAccounts("user-1", [
      { providerAccountId: "pa-1" }
    ]);

    expect(result).toHaveLength(1);
    expect(prismaMock.providerAccount.updateMany).not.toHaveBeenCalled();
  });

  it("links to an explicit accountId after verifying ownership", async () => {
    prismaMock.providerAccount.findFirst.mockResolvedValue({
      id: "pa-1",
      accountId: null,
      accountMetadata: {},
      account: null,
      connection: null
    } as never);
    prismaMock.account.findFirst.mockResolvedValue({ id: "acc-2" } as never);
    prismaMock.providerAccount.findFirstOrThrow.mockResolvedValue({
      id: "pa-1",
      accountId: "acc-2",
      accountMetadata: {},
      account: { id: "acc-2" },
      connection: null
    } as never);

    await confirmProviderAccounts("user-1", [
      { providerAccountId: "pa-1", accountId: "acc-2" }
    ]);

    expect(prismaMock.providerAccount.updateMany).toHaveBeenCalledWith(
      { where: { id: "pa-1", userId: "user-1", accountId: null }, data: { accountId: "acc-2", balanceAsOf: null } }
    );
  });

  it("throws a 404 when the explicit accountId isn't owned by the user", async () => {
    prismaMock.providerAccount.findFirst.mockResolvedValue({
      id: "pa-1",
      accountId: null,
      accountMetadata: {},
      account: null,
      connection: null
    } as never);
    prismaMock.account.findFirst.mockResolvedValue(null);

    await expect(
      confirmProviderAccounts("user-1", [
        { providerAccountId: "pa-1", accountId: "not-mine" }
      ])
    ).rejects.toThrow("FlowLedger account was not found");
  });

  it("rejects linking to an archived account with a 400, and links a restored one", async () => {
    const link = () =>
      confirmProviderAccounts("user-1", [{ providerAccountId: "pa-1", accountId: "acc-2" }]);
    prismaMock.providerAccount.findFirst.mockResolvedValue({
      id: "pa-1", accountId: null, accountMetadata: {}, account: null, connection: null
    } as never);
    prismaMock.account.findFirst.mockResolvedValue({ id: "acc-2", isArchived: true } as never);
    await expect(link()).rejects.toMatchObject({ statusCode: 400 });
    expect(prismaMock.providerAccount.updateMany).not.toHaveBeenCalled();

    prismaMock.account.findFirst.mockResolvedValue({ id: "acc-2", isArchived: false } as never);
    prismaMock.providerAccount.findFirstOrThrow.mockResolvedValue({ id: "pa-1", accountId: "acc-2", accountMetadata: {}, account: null, connection: null } as never);
    await link();
    expect(prismaMock.providerAccount.updateMany).toHaveBeenCalled();
  });

  it("creates a new account from provider metadata when no accountId is given", async () => {
    prismaMock.providerAccount.findFirst.mockResolvedValue({
      id: "pa-1",
      accountId: null,
      accountMetadata: { name: "Checking", type: "checking", currency: "usd", balance: "50" },
      account: null,
      connection: null
    } as never);
    prismaMock.account.create.mockResolvedValue({ id: "acc-new" } as never);
    prismaMock.providerAccount.findFirstOrThrow.mockResolvedValue({
      id: "pa-1",
      accountId: "acc-new",
      accountMetadata: {},
      account: { id: "acc-new" },
      connection: null
    } as never);

    await confirmProviderAccounts("user-1", [{ providerAccountId: "pa-1" }]);

    expect(prismaMock.account.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ userId: "user-1", currency: "USD", initialBalance: new Prisma.Decimal("50") })
      })
    );
  });

  it("keeps a high-precision balance exact and maps a non-numeric balance to 0", async () => {
    for (const [balance, expected] of [["0.123456789012345678", "0.123456789012345678"], ["n/a", "0"]]) {
      prismaMock.providerAccount.findFirst.mockResolvedValue({
        id: "pa-1",
        accountId: null,
        accountMetadata: { currency: "btc", balance },
        account: null,
        connection: null
      } as never);
      prismaMock.account.create.mockResolvedValue({ id: "acc-new" } as never);
      prismaMock.providerAccount.findFirstOrThrow.mockResolvedValue({} as never);

      await confirmProviderAccounts("user-1", [{ providerAccountId: "pa-1" }]);

      const data = prismaMock.account.create.mock.lastCall![0].data;
      expect(data.initialBalance!.toString()).toBe(expected);
    }
  });
});
