import { LAST_GROUP_ADMIN_MESSAGE } from "@flowledger/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HttpError } from "../../../../utils/httpError.js";
import type { McpAuth } from "../../types/mcp.types.js";

vi.mock("../../../debts/services/create.service.js", () => ({ createSettlementRequest: vi.fn(), createBatchSettlementRequests: vi.fn() }));
vi.mock("../../../debts/services/reversal.service.js", () => ({
  approveSettlementReversal: vi.fn(),
  cancelSettlementReversal: vi.fn(),
  listSettlementReversals: vi.fn(),
  rejectSettlementReversal: vi.fn(),
  requestSettlementReversal: vi.fn()
}));
vi.mock("../../../debts/services/read.service.js", () => ({ getSettlementApprovalPreview: vi.fn() }));
vi.mock("../../../debts/services/update.service.js", () => ({
  approveBatchSettlements: vi.fn(),
  approveSettlement: vi.fn(),
  rejectSettlement: vi.fn(),
  settleDebtDirectly: vi.fn()
}));
vi.mock("../../../debts/services/hide.service.js", () => ({ hideSettlement: vi.fn() }));
vi.mock("../../../shared-expenses/services/delete.service.js", () => ({ deleteSharedExpense: vi.fn() }));
vi.mock("../../../groups/services/create.service.js", () => ({
  addGroupCategory: vi.fn(),
  addGroupMember: vi.fn(),
  createGroup: vi.fn()
}));
vi.mock("../../../users/services/read.service.js", () => ({ searchUsers: vi.fn(), listBlocks: vi.fn() }));
vi.mock("../../../groups/services/delete.service.js", () => ({ removeGroupMember: vi.fn() }));
vi.mock("../../../groups/services/read.service.js", () => ({ getMemberGroup: vi.fn(), listGroups: vi.fn() }));
vi.mock("../../../groups/services/update.service.js", () => ({
  archiveGroup: vi.fn(),
  restoreGroup: vi.fn(),
  updateGroup: vi.fn(),
  updateGroupMemberRole: vi.fn()
}));
vi.mock("../../../shared-expenses/services/create.service.js", () => ({ createSharedExpense: vi.fn() }));
vi.mock("../../../shared-expenses/services/read.service.js", () => ({
  getSharedExpenseById: vi.fn(),
  assertOwnedSharingTransaction: vi.fn(),
  listSharedExpenses: vi.fn()
}));
vi.mock("../../../shared-expenses/services/update.service.js", () => ({ respondToSharedExpense: vi.fn(), updateSharedExpense: vi.fn() }));
vi.mock("../../../users/services/create.service.js", () => ({ blockUser: vi.fn() }));
vi.mock("../../../users/services/delete.service.js", () => ({ unblockUser: vi.fn() }));
vi.mock("../../../../utils/auditLog.js", () => ({ auditLog: vi.fn() }));

const { createBatchSettlementRequests, createSettlementRequest } = await import("../../../debts/services/create.service.js");
const { approveSettlementReversal, cancelSettlementReversal, listSettlementReversals, rejectSettlementReversal, requestSettlementReversal } = await import("../../../debts/services/reversal.service.js");
const { getSettlementApprovalPreview } = await import("../../../debts/services/read.service.js");
const { approveBatchSettlements, approveSettlement, rejectSettlement, settleDebtDirectly } = await import("../../../debts/services/update.service.js");
const { hideSettlement } = await import("../../../debts/services/hide.service.js");
const { deleteSharedExpense } = await import("../../../shared-expenses/services/delete.service.js");
const { addGroupCategory, addGroupMember, createGroup } = await import("../../../groups/services/create.service.js");
const { listBlocks, searchUsers } = await import("../../../users/services/read.service.js");
const { removeGroupMember } = await import("../../../groups/services/delete.service.js");
const { getMemberGroup, listGroups } = await import("../../../groups/services/read.service.js");
const { archiveGroup, restoreGroup, updateGroup, updateGroupMemberRole } = await import("../../../groups/services/update.service.js");
const { createSharedExpense } = await import("../../../shared-expenses/services/create.service.js");
const { listSharedExpenses } = await import(
  "../../../shared-expenses/services/read.service.js"
);
const { respondToSharedExpense, updateSharedExpense } = await import("../../../shared-expenses/services/update.service.js");
const { blockUser } = await import("../../../users/services/create.service.js");
const { unblockUser } = await import("../../../users/services/delete.service.js");
const { auditLog } = await import("../../../../utils/auditLog.js");
const { registerGroupReadTools, registerGroupWriteTools } = await import("../tools.groups.controller.js");

type Handler = (args: Record<string, unknown>) => Promise<{ isError?: boolean; structuredContent?: Record<string, any> }>; // eslint-disable-line @typescript-eslint/no-explicit-any

function register(scopes: string[]) {
  const auth = { token: "t", clientId: "k1", scopes, extra: { userId: "u1", kind: "apiKey" } } as McpAuth;
  const tools = new Map<string, { config: Record<string, any>; handler: Handler }>(); // eslint-disable-line @typescript-eslint/no-explicit-any
  const server = { registerTool: (n: string, config: Record<string, unknown>, handler: Handler) => tools.set(n, { config, handler }) };
  registerGroupReadTools(server as never, auth);
  if (scopes.includes("write")) registerGroupWriteTools(server as never, auth);
  return tools;
}
const tools = register(["read", "write"]);
const readOnly = register(["read"]);
const run = (name: string, args: Record<string, unknown>, set = tools) => set.get(name)!.handler(args);

beforeEach(() => vi.clearAllMocks());

describe("group tool registration", () => {
  it("registers six reads and twenty-six writes with the spec annotations and no group-delete tool", () => {
    expect([...tools.keys()]).toEqual([
      "list_groups", "list_shared_expenses", "preview_settlement_approval", "list_settlement_reversals", "list_blocked_users", "search_users", "accept_shared_expense", "reject_shared_expense", "block_user", "unblock_user", "create_group", "update_group", "set_group_archived",
      "remove_group_member", "update_group_member_role", "add_group_member", "create_group_category", "create_shared_expense", "request_settlement", "update_shared_expense", "request_settlements_batch", "approve_settlement", "approve_settlements_batch",
      "reject_settlement", "withdraw_settlement", "settle_debt_directly", "delete_settlement", "request_settlement_reversal", "approve_settlement_reversal", "reject_settlement_reversal", "cancel_settlement_reversal", "delete_shared_expense"
    ]);
    for (const name of ["request_settlement_reversal", "approve_settlement_reversal", "reject_settlement_reversal", "cancel_settlement_reversal"]) {
      expect(tools.get(name)!.config.annotations).toMatchObject({ destructiveHint: true });
    }
    expect(tools.get("request_settlement_reversal")!.config.description).toMatch(/at once/);
    expect(tools.get("list_settlement_reversals")!.config.annotations).toEqual({ readOnlyHint: true });
    expect(readOnly.has("list_settlement_reversals")).toBe(true);
    for (const name of ["request_settlement_reversal", "approve_settlement_reversal", "reject_settlement_reversal", "cancel_settlement_reversal"]) expect(readOnly.has(name)).toBe(false);
    expect(tools.get("preview_settlement_approval")!.config.annotations).toEqual({ readOnlyHint: true });
    for (const name of ["approve_settlement", "approve_settlements_batch", "reject_settlement", "settle_debt_directly"]) {
      expect(tools.get(name)!.config.annotations).toMatchObject({ destructiveHint: true });
      expect(tools.get(name)!.config.description).toMatch(/Affects another user|notif/);
    }
    for (const name of ["request_settlements_batch", "update_shared_expense"]) {
      expect(tools.get(name)!.config.annotations?.destructiveHint).toBeUndefined();
    }
    for (const name of ["approve_settlement", "approve_settlements_batch", "reject_settlement", "settle_debt_directly", "request_settlements_batch", "preview_settlement_approval"]) {
      expect(Object.keys(tools.get(name)!.config.inputSchema)).not.toContain("userId");
    }
    expect(readOnly.has("preview_settlement_approval")).toBe(true);
    for (const name of ["approve_settlement", "reject_settlement", "settle_debt_directly", "update_shared_expense"]) expect(readOnly.has(name)).toBe(false);
    expect(tools.get("list_groups")!.config.annotations).toEqual({ readOnlyHint: true });
    expect(tools.get("search_users")!.config.annotations).toEqual({ readOnlyHint: true });
    for (const name of ["remove_group_member", "delete_settlement", "delete_shared_expense"]) {
      expect(tools.get(name)!.config.annotations).toMatchObject({ destructiveHint: true });
    }
    expect(tools.get("delete_settlement")!.config.description).toMatch(/Hide a settlement/);
    expect(tools.get("delete_settlement")!.config.description).toMatch(/nobody is notified/);
    expect(tools.get("delete_shared_expense")!.config.description).toMatch(/notifies/);
    expect(tools.get("delete_shared_expense")!.config.description).toMatch(/Never creates, changes or deletes any transaction/);
    expect(tools.get("set_group_archived")!.config.annotations).toEqual({ idempotentHint: true });
    for (const name of ["create_shared_expense", "request_settlement", "remove_group_member", "update_group", "add_group_member", "create_group_category"]) {
      expect(tools.get(name)!.config.description).toMatch(/notif|Affects|access/i);
    }
  });
});

describe("group read tools", () => {
  it("list_groups returns the list, or one group via the not-found-safe lookup", async () => {
    vi.mocked(listGroups).mockResolvedValue([{ id: "g1" }] as never);
    vi.mocked(getMemberGroup).mockResolvedValue({ id: "g1" } as never);

    expect((await run("list_groups", {}, readOnly)).structuredContent).toEqual({ groups: [{ id: "g1" }] });
    expect(listGroups).toHaveBeenCalledWith("u1", undefined);
    expect((await run("list_groups", { id: "g1" }, readOnly)).structuredContent).toEqual({ group: { id: "g1" } });
    expect(getMemberGroup).toHaveBeenCalledWith("u1", "g1");
  });

  it("list_shared_expenses caps at 100 rows with the full total", async () => {
    vi.mocked(listSharedExpenses).mockResolvedValue(Array.from({ length: 130 }, (_, i) => ({ id: String(i) })) as never);

    const result = await run("list_shared_expenses", {}, readOnly);

    expect(result.structuredContent!.sharedExpenses).toHaveLength(100);
    expect(result.structuredContent!.total).toBe(130);
  });

  it("maps a not-found service error to an error result", async () => {
    vi.mocked(getMemberGroup).mockRejectedValue(new HttpError(404, "Group not found"));
    expect((await run("list_groups", { id: "x" }, readOnly)).isError).toBe(true);
  });
});

describe("settlement tools", () => {
  it("preview_settlement_approval reads through the shared service as the caller", async () => {
    vi.mocked(getSettlementApprovalPreview).mockResolvedValue({ ready: false } as never);

    const result = await run("preview_settlement_approval", { id: "sr1", accountId: "a1" }, readOnly);

    expect(getSettlementApprovalPreview).toHaveBeenCalledWith("u1", "sr1", { accountId: "a1" });
    expect(result.structuredContent).toEqual({ preview: { ready: false } });
  });

  it("approve_settlement, reject_settlement and settle_debt_directly call the shared services as the caller and audit", async () => {
    vi.mocked(approveSettlement).mockResolvedValue({ settlementRequest: { id: "sr1" } } as never);
    vi.mocked(rejectSettlement).mockResolvedValue({ id: "sr2" } as never);
    vi.mocked(settleDebtDirectly).mockResolvedValue({ debt: { id: "d1" } } as never);

    const approved = await run("approve_settlement", { id: "sr1", accountId: "a1", categoryId: "c1", userId: "evil" });
    const rejected = await run("reject_settlement", { id: "sr2" });
    const settled = await run("settle_debt_directly", { debtId: "d1" });

    expect(approveSettlement).toHaveBeenCalledWith("u1", "sr1", { accountId: "a1", categoryId: "c1" });
    expect(rejectSettlement).toHaveBeenCalledWith("u1", "sr2");
    expect(settleDebtDirectly).toHaveBeenCalledWith("u1", "d1", {});
    expect(approved.structuredContent).toEqual({ settlementRequest: { id: "sr1" } });
    expect(rejected.structuredContent).toEqual({ settlementRequest: { id: "sr2" } });
    expect(settled.structuredContent).toEqual({ debt: { id: "d1" } });
    for (const op of ["approve_settlement", "reject_settlement", "settle_debt_directly"]) {
      expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ op: `mcp.${op}`, status: 200 }));
    }
  });

  it("approve_settlements_batch and request_settlements_batch pass the lists through and reject 51 entries", async () => {
    vi.mocked(approveBatchSettlements).mockResolvedValue([{ status: "approved" }] as never);
    vi.mocked(createBatchSettlementRequests).mockResolvedValue([{ id: "sr1" }] as never);
    const approval = { settlementRequestId: "sr1", accountId: "a1", categoryId: "c1" };
    const req = { debtId: "d1", amount: "5", accountId: "a1", categoryId: "c1" };

    expect((await run("approve_settlements_batch", { approvals: [approval] })).structuredContent).toEqual({ results: [{ status: "approved" }] });
    expect((await run("request_settlements_batch", { requests: [req] })).structuredContent).toEqual({ settlementRequests: [{ id: "sr1" }] });
    expect(approveBatchSettlements).toHaveBeenCalledWith("u1", [approval]);
    expect(createBatchSettlementRequests).toHaveBeenCalledWith("u1", [expect.objectContaining(req)]);

    expect((await run("approve_settlements_batch", { approvals: Array(51).fill(approval) })).isError).toBe(true);
    expect((await run("request_settlements_batch", { requests: Array(51).fill(req) })).isError).toBe(true);
    expect(approveBatchSettlements).toHaveBeenCalledTimes(1);
    expect(createBatchSettlementRequests).toHaveBeenCalledTimes(1);
  });

  it("maps a creditor-only not-found to an error result", async () => {
    vi.mocked(approveSettlement).mockRejectedValue(new HttpError(404, "Settlement request not found"));
    expect((await run("approve_settlement", { id: "x", accountId: "a", categoryId: "c" })).isError).toBe(true);
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ op: "mcp.approve_settlement", status: 404 }));
  });

  it("update_shared_expense calls the shared service as the caller", async () => {
    vi.mocked(updateSharedExpense).mockResolvedValue({ id: "se1" } as never);

    const result = await run("update_shared_expense", { id: "se1", title: "New" });

    expect(updateSharedExpense).toHaveBeenCalledWith("u1", "se1", { title: "New" });
    expect(result.structuredContent).toEqual({ sharedExpense: { id: "se1" } });
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ op: "mcp.update_shared_expense", status: 200 }));
  });
});

describe("settlement reversal tools", () => {
  it("call the shared reversal services as the caller and refuse an acting-user key", async () => {
    vi.mocked(requestSettlementReversal).mockResolvedValue({ reversal: { id: "r1" } } as never);
    vi.mocked(approveSettlementReversal).mockResolvedValue({ reversal: { id: "r1" } } as never);
    vi.mocked(rejectSettlementReversal).mockResolvedValue({ reversal: { id: "r1" } } as never);
    vi.mocked(cancelSettlementReversal).mockResolvedValue({ reversal: { id: "r1" } } as never);

    const requested = await run("request_settlement_reversal", { id: "sr1", removeMyTransaction: true });
    await run("approve_settlement_reversal", { id: "r1", removeMyTransaction: true, ownTransactionUpdatedAt: "2024-01-01T00:00:00.000Z" });
    await run("reject_settlement_reversal", { id: "r1" });
    await run("cancel_settlement_reversal", { id: "r1" });

    expect(requestSettlementReversal).toHaveBeenCalledWith("u1", "sr1", { removeMyTransaction: true });
    expect(approveSettlementReversal).toHaveBeenCalledWith("u1", "r1", { removeMyTransaction: true, ownTransactionUpdatedAt: "2024-01-01T00:00:00.000Z" });
    expect(rejectSettlementReversal).toHaveBeenCalledWith("u1", "r1");
    expect(cancelSettlementReversal).toHaveBeenCalledWith("u1", "r1");
    expect(requested.structuredContent).toEqual({ reversal: { id: "r1" } });
    for (const op of ["request", "approve", "reject", "cancel"]) {
      expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ op: `mcp.${op}_settlement_reversal` }));
    }
  });

  it("rejects an acting-user parameter instead of using it", async () => {
    expect((await run("request_settlement_reversal", { id: "sr1", removeMyTransaction: false, userId: "evil" })).isError).toBe(true);
    expect(requestSettlementReversal).not.toHaveBeenCalled();
  });

  it("requires the explicit consent choice and the shown version when consenting", async () => {
    expect((await run("request_settlement_reversal", { id: "sr1" })).isError).toBe(true);
    expect((await run("approve_settlement_reversal", { id: "r1", removeMyTransaction: true })).isError).toBe(true);
    expect(requestSettlementReversal).not.toHaveBeenCalled();
    expect(approveSettlementReversal).not.toHaveBeenCalled();
  });

  it("maps a wrong-party not-found to an error and lists as the caller", async () => {
    vi.mocked(approveSettlementReversal).mockRejectedValue(new HttpError(404, "Settlement reversal not found"));
    expect((await run("approve_settlement_reversal", { id: "r1", removeMyTransaction: false })).isError).toBe(true);
    vi.mocked(listSettlementReversals).mockResolvedValue({ reversals: [], total: 0, page: 1, pageSize: 50 } as never);
    expect((await run("list_settlement_reversals", { status: "requested" }, readOnly)).structuredContent).toMatchObject({ total: 0 });
    expect(listSettlementReversals).toHaveBeenCalledWith("u1", { status: "requested" });
  });
});

describe("search_users", () => {
  it("searches as the credential user with the default limit and rejects short queries and big limits", async () => {
    vi.mocked(searchUsers).mockResolvedValue([{ id: "u2" }] as never);

    expect((await run("search_users", { q: " bob " }, readOnly)).structuredContent).toEqual({ users: [{ id: "u2" }] });
    expect(searchUsers).toHaveBeenCalledWith("u1", "bob", 10);
    expect((await run("search_users", { q: "bo" }, readOnly)).isError).toBe(true);
    expect((await run("search_users", { q: "bob", limit: 11 }, readOnly)).isError).toBe(true);
    expect(searchUsers).toHaveBeenCalledTimes(1);
  });
});

describe("group write tools", () => {
  it("are absent from a read-only registration's write set and refuse without the write scope", async () => {
    const auth = { token: "t", clientId: "k1", scopes: ["read"], extra: { userId: "u1", kind: "apiKey" } } as McpAuth;
    const forced = new Map<string, Handler>();
    registerGroupWriteTools({ registerTool: (n: string, _c: unknown, h: Handler) => forced.set(n, h) } as never, auth);

    const result = await forced.get("request_settlement")!({ debtId: "d", amount: "5", accountId: "a", categoryId: "c" });

    expect(result.isError).toBe(true);
    expect(createSettlementRequest).not.toHaveBeenCalled();
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ op: "mcp.request_settlement", status: 403, resourceId: "d" }));
  });

  it("create_group and update_group act as the credential user and strip unknown keys", async () => {
    vi.mocked(createGroup).mockResolvedValue({ id: "g1" } as never);
    vi.mocked(updateGroup).mockResolvedValue({ id: "g1" } as never);

    await run("create_group", { name: "Trip", ownerUserId: "evil" });
    await run("update_group", { id: "g1", name: "New", ownerUserId: "evil" });

    expect(createGroup).toHaveBeenCalledWith("u1", { name: "Trip" });
    expect(updateGroup).toHaveBeenCalledWith("u1", "g1", { name: "New" });
    expect(auditLog).toHaveBeenCalledTimes(2);
  });

  it.each([[true, archiveGroup], [false, restoreGroup]])("set_group_archived archived=%s", async (archived, service) => {
    vi.mocked(service).mockResolvedValue({ id: "g1" } as never);
    await run("set_group_archived", { id: "g1", archived });
    expect(service).toHaveBeenCalledWith("u1", "g1");
  });

  it("delete_settlement (hide) and delete_shared_expense call the shared services with the caller and the id", async () => {
    vi.mocked(hideSettlement).mockResolvedValue({ debt: { id: "p1" } } as never);
    vi.mocked(deleteSharedExpense).mockResolvedValue(undefined);

    const settlement = await run("delete_settlement", { id: "sr1" });
    const expense = await run("delete_shared_expense", { id: "se1" });

    expect(hideSettlement).toHaveBeenCalledWith("u1", "sr1");
    expect(deleteSharedExpense).toHaveBeenCalledWith("u1", "se1", undefined);
    expect(settlement.structuredContent).toMatchObject({ hidden: true, id: "sr1", debt: { id: "p1" } });
    expect(expense.structuredContent).toMatchObject({ deleted: true, id: "se1" });
  });

  it("delete tools surface a not-found as a tool error and are absent for read-only credentials", async () => {
    vi.mocked(hideSettlement).mockRejectedValue(new HttpError(404, "Settlement request not found"));

    expect((await run("delete_settlement", { id: "x" })).isError).toBe(true);
    expect(readOnly.has("delete_settlement")).toBe(false);
    expect(readOnly.has("delete_shared_expense")).toBe(false);
  });

  it("remove_group_member defaults to the caller and passes an explicit member through", async () => {
    await run("remove_group_member", { groupId: "g1" });
    await run("remove_group_member", { groupId: "g1", userId: "u2" });

    expect(removeGroupMember).toHaveBeenNthCalledWith(1, "u1", "g1", "u1");
    expect(removeGroupMember).toHaveBeenNthCalledWith(2, "u1", "g1", "u2");
  });

  it("create_shared_expense propagates ownership errors and audits a refusal", async () => {
    vi.mocked(createSharedExpense).mockRejectedValueOnce(new HttpError(404, "Transaction not found"));

    const result = await run("create_shared_expense", { transactionId: "t1", title: "x" });

    expect(result.isError).toBe(true);
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ op: "mcp.create_shared_expense", status: 404 }));
  });

  it("create_shared_expense uses the universal web service", async () => {
    vi.mocked(createSharedExpense).mockResolvedValue({ id: "s1" } as never);

    await run("create_shared_expense", { transactionId: "t1", title: "x" });

    expect(createSharedExpense).toHaveBeenCalledWith("u1", expect.objectContaining({ transactionId: "t1" }));
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ resourceId: "s1", status: 201 }));
  });

  it("request_settlement splits the debt id from the body", async () => {
    vi.mocked(createSettlementRequest).mockResolvedValue({ id: "r1" } as never);

    await run("request_settlement", { debtId: "d1", amount: "5", accountId: "a", categoryId: "c" });

    expect(createSettlementRequest).toHaveBeenCalledWith("u1", "d1", { amount: "5", accountId: "a", categoryId: "c" });
  });

  it("add_group_member adds the picked user as the credential user and audits the group", async () => {
    vi.mocked(addGroupMember).mockResolvedValue({ id: "m1" } as never);

    const result = await run("add_group_member", { groupId: "g1", userId: "u2" });

    expect(addGroupMember).toHaveBeenCalledWith("u1", "g1", "u2");
    expect(result.structuredContent).toEqual({ member: { id: "m1" } });
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ op: "mcp.add_group_member", resourceId: "g1", status: 201 }));
    expect((await run("add_group_member", { groupId: "g1", userId: "u2", role: "admin" })).isError).toBe(true);
  });

  it("add_group_member surfaces a service refusal and audits its status", async () => {
    vi.mocked(addGroupMember).mockRejectedValue(new HttpError(404, "Group not found"));
    expect((await run("add_group_member", { groupId: "g1", userId: "u2" })).isError).toBe(true);
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ op: "mcp.add_group_member", status: 404 }));
  });

  it("update_group_member_role sets the role as the credential user, audits it and surfaces the last-admin 409", async () => {
    vi.mocked(updateGroupMemberRole).mockResolvedValueOnce({ id: "m1", role: "admin" } as never);

    const result = await run("update_group_member_role", { groupId: "g1", userId: "u2", role: "admin" });

    expect(updateGroupMemberRole).toHaveBeenCalledWith("u1", "g1", "u2", "admin");
    expect(result.structuredContent).toEqual({ member: { id: "m1", role: "admin" } });
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ op: "mcp.update_group_member_role", resourceId: "g1", status: 200 }));
    expect((await run("update_group_member_role", { groupId: "g1", userId: "u2", role: "owner" })).isError).toBe(true);

    vi.mocked(updateGroupMemberRole).mockRejectedValueOnce(new HttpError(409, LAST_GROUP_ADMIN_MESSAGE));
    const refused = await run("update_group_member_role", { groupId: "g1", userId: "u1", role: "member" });
    expect(refused.isError).toBe(true);
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ op: "mcp.update_group_member_role", status: 409 }));
  });

  it("create_group_category splits the group id from the category body", async () => {
    vi.mocked(addGroupCategory).mockResolvedValue({ id: "c1" } as never);

    await run("create_group_category", { groupId: "g1", name: "Rent", type: "expense" });

    expect(addGroupCategory).toHaveBeenCalledWith("u1", "g1", { name: "Rent", type: "expense" });
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ op: "mcp.create_group_category", resourceId: "g1", status: 201 }));
  });
});

describe("consent and blocking tools", () => {
  it.each([["accept_shared_expense", "accepted"], ["reject_shared_expense", "rejected"]])("%s uses the caller and audits once", async (name, acceptance) => {
    vi.mocked(respondToSharedExpense).mockResolvedValue({ id: "s1" } as never);
    expect((await run(name, { id: "s1" })).structuredContent).toEqual({ sharedExpense: { id: "s1" } });
    expect(respondToSharedExpense).toHaveBeenCalledWith("u1", "s1", acceptance, undefined, undefined);
    expect(auditLog).toHaveBeenCalledTimes(1);
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ op: `mcp.${name}`, status: 200 }));
    expect(readOnly.has(name)).toBe(false);
    expect(respondToSharedExpense).toHaveBeenCalledTimes(1);
  });
  it("passes the optional participantId through to a single allocation", async () => {
    vi.mocked(respondToSharedExpense).mockClear();
    vi.mocked(respondToSharedExpense).mockResolvedValue({ id: "s1" } as never);
    await run("accept_shared_expense", { id: "s1", participantId: "p2" });
    expect(respondToSharedExpense).toHaveBeenCalledWith("u1", "s1", "accepted", "p2", undefined);
  });
  it.each(["accept_shared_expense", "reject_shared_expense", "block_user", "unblock_user"])("%s refuses a forced read-only call and audits once", async (name) => {
    const handlers = new Map<string, Handler>();
    const auth = { token: "t", clientId: "k1", scopes: ["read"], extra: { userId: "u1", kind: "apiKey" } } as McpAuth;
    registerGroupWriteTools({ registerTool: (n: string, _c: unknown, h: Handler) => handlers.set(n, h) } as never, auth);
    expect((await handlers.get(name)!({ id: "s1", userId: "u2" })).isError).toBe(true);
    expect(respondToSharedExpense).not.toHaveBeenCalled();
    expect(blockUser).not.toHaveBeenCalled();
    expect(unblockUser).not.toHaveBeenCalled();
    expect(auditLog).toHaveBeenCalledTimes(1);
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ op: `mcp.${name}`, status: 403 }));
  });
  it("lists, blocks and unblocks through the same caller-scoped services", async () => {
    vi.mocked(listBlocks).mockResolvedValue([]);
    vi.mocked(blockUser).mockResolvedValue({ id: "block" } as never);
    expect((await run("list_blocked_users", {}, readOnly)).structuredContent).toEqual({ blocks: [] });
    await run("block_user", { userId: "u2" });
    await run("unblock_user", { userId: "u2" });
    expect(listBlocks).toHaveBeenCalledWith("u1");
    expect(blockUser).toHaveBeenCalledWith("u1", "u2");
    expect(unblockUser).toHaveBeenCalledWith("u1", "u2");
    expect(auditLog).toHaveBeenCalledTimes(2);
    for (const name of ["block_user", "unblock_user"]) expect(readOnly.has(name)).toBe(false);
  });
});
