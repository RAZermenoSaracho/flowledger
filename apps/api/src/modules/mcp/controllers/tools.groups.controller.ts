import type { z } from "zod";
import {
  addGroupMemberToolSchema,
  approveSettlementReversalSchema,
  approveSettlementReversalToolSchema,
  approveSettlementToolSchema,
  listSettlementReversalsToolSchema,
  requestSettlementReversalSchema,
  requestSettlementReversalToolSchema,
  settlementReversalIdToolSchema,
  batchSettlementApprovalSchema,
  batchSettlementRequestSchema,
  blockUserSchema,
  directSettlementSchema,
  previewSettlementApprovalToolSchema,
  settleDebtDirectlyToolSchema,
  settlementApprovalPreviewQuerySchema,
  settlementApprovalSchema,
  settlementIdToolSchema,
  updateSharedExpenseSchema,
  updateSharedExpenseToolSchema,
  acceptSharedExpenseToolSchema,
  respondSharedExpenseToolSchema,
  createGroupCategoryToolSchema,
  deleteSettlementToolSchema,
  deleteSharedExpenseToolSchema,
  groupCategorySchema,
  groupSchema,
  optionalIdToolSchema,
  removeGroupMemberToolSchema,
  searchUsersToolSchema,
  requestSettlementToolSchema,
  setArchivedToolSchema,
  settlementRequestSchema,
  sharedExpenseSchema,
  updateGroupMemberRoleToolSchema,
  updateGroupSchema,
  updateGroupToolSchema
} from "@flowledger/shared";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { capList } from "../../../utils/listCap.js";
import { createBatchSettlementRequests, createSettlementRequest } from "../../debts/services/create.service.js";
import { getSettlementApprovalPreview } from "../../debts/services/read.service.js";
import {
  approveBatchSettlements,
  approveSettlement,
  rejectSettlement,
  withdrawSettlement,
  settleDebtDirectly
} from "../../debts/services/update.service.js";
import { hideSettlement } from "../../debts/services/hide.service.js";
import {
  approveSettlementReversal,
  cancelSettlementReversal,
  listSettlementReversals,
  rejectSettlementReversal,
  requestSettlementReversal
} from "../../debts/services/reversal.service.js";
import { addGroupCategory, addGroupMember, createGroup } from "../../groups/services/create.service.js";
import { removeGroupMember } from "../../groups/services/delete.service.js";
import { getMemberGroup, listGroups } from "../../groups/services/read.service.js";
import { archiveGroup, restoreGroup, updateGroup, updateGroupMemberRole } from "../../groups/services/update.service.js";
import { createSharedExpense } from "../../shared-expenses/services/create.service.js";
import { deleteSharedExpense } from "../../shared-expenses/services/delete.service.js";
import {
  getSharedExpenseById,
  assertOwnedSharingTransaction,
  listSharedExpenses
} from "../../shared-expenses/services/read.service.js";
import { respondToSharedExpense, updateSharedExpense } from "../../shared-expenses/services/update.service.js";
import { blockUser } from "../../users/services/create.service.js";
import { unblockUser } from "../../users/services/delete.service.js";
import { listBlocks, searchUsers } from "../../users/services/read.service.js";
import type { McpAuth } from "../types/mcp.types.js";
import { runRead, runWrite } from "../utils/runTool.js";

const READ_ONLY = { readOnlyHint: true } as const;
const SHARED_EXPENSES_CAP = 100;
const RETRY_NOTE = " Not idempotent: retrying a failed or timed-out call may create a duplicate.";

/** Registers the group read tools (`list_groups`, `list_shared_expenses`, `search_users`, `list_blocked_users`); an optional `id` returns one record instead of the list. */
export function registerGroupReadTools(server: McpServer, auth: McpAuth) {
  const userId = auth.extra.userId;

  server.registerTool(
    "list_groups",
    {
      description:
        "List the groups the user belongs to, or pass `id` for one group with its members and categories. Only groups the user is a member of are visible.",
      inputSchema: optionalIdToolSchema.shape,
      annotations: READ_ONLY
    },
    ({ id }) =>
      runRead(async () =>
        id ? { group: await getMemberGroup(userId, id) } : { groups: await listGroups(userId, undefined) }
      )
  );

  server.registerTool(
    "list_shared_expenses",
    {
      description:
        "List shared expenses the user owns or participates in (at most 100 rows; `total` is the full count), or pass `id` for one.",
      inputSchema: optionalIdToolSchema.shape,
      annotations: READ_ONLY
    },
    ({ id }) =>
      runRead(async () => {
        if (id) return { sharedExpense: await getSharedExpenseById(userId, id) };
        const { data, total } = capList(await listSharedExpenses(userId, undefined), SHARED_EXPENSES_CAP);
        return { sharedExpenses: data, total };
      })
  );

  server.registerTool(
    "preview_settlement_approval",
    {
      description:
        "Preview, without writing anything, the transactions that approving a pending settlement request would create (creditor only; any other id is not found). All choice fields (accountId, accountAmount, categoryId, expenseOffsetCategoryId) are optional so a partial choice still reports what is missing. Call this before `approve_settlement`.",
      inputSchema: previewSettlementApprovalToolSchema.shape,
      annotations: READ_ONLY
    },
    (args) =>
      runRead(async () => {
        const { id, ...choices } = previewSettlementApprovalToolSchema.parse(args);
        return { preview: await getSettlementApprovalPreview(userId, id, settlementApprovalPreviewQuerySchema.parse(choices)) };
      })
  );

  server.registerTool(
    "list_settlement_reversals",
    {
      description:
        "List the user's settlement reversal attempts (as requester or counterparty), newest first, 50 per page; optional status filter. Shows only the user's own side of each outcome.",
      inputSchema: listSettlementReversalsToolSchema.shape,
      annotations: READ_ONLY
    },
    (args) => runRead(async () => ({ ...(await listSettlementReversals(userId, listSettlementReversalsToolSchema.parse(args))) }))
  );

  server.registerTool("list_blocked_users", {
    description: "List the caller's blocked users as public identities.",
    annotations: READ_ONLY
  }, () => runRead(async () => ({ blocks: await listBlocks(userId) })));

  server.registerTool(
    "search_users",
    {
      description:
        "Find other FlowLedger users by username (exact match first, then prefix; at least 3 characters, at most 10 results) to get the `userId` for `add_group_member`. Returns only id, username and displayName; the user themself and blocked users are excluded.",
      inputSchema: searchUsersToolSchema.shape,
      annotations: READ_ONLY
    },
    (args) =>
      runRead(async () => {
        const { q, limit } = searchUsersToolSchema.parse(args);
        return { users: await searchUsers(userId, q, limit) };
      })
  );
}

/**
 * Registers the group write tools. Callers register them only for credentials holding `write`; every handler
 * re-checks via `runWrite`. Group membership and admin rules are enforced by the services. There is deliberately
 * no tool to delete groups, and no tool accepts a user id to act as: every tool acts as the credential's user.
 */
export function registerGroupWriteTools(server: McpServer, auth: McpAuth) {
  const userId = auth.extra.userId;

  for (const [name, acceptance] of [["accept_shared_expense", "accepted"], ["reject_shared_expense", "rejected"]] as const) {
    const schema = acceptance === "accepted" ? acceptSharedExpenseToolSchema : respondSharedExpenseToolSchema;
    server.registerTool(name, {
      description: `${acceptance === "accepted" ? "Accept" : "Reject"} the caller's proposed share by shared expense id; pass participantId to answer one allocation only, otherwise every proposed allocation of the caller on it.${acceptance === "accepted" ? " categoryId files the share under one of the caller's categories of the record's type (personal or Group); on an accepted share it only changes the category, null clears it." : ""} Affects another user: notifies the owner.`,
      inputSchema: schema.shape
    }, (args) => runWrite(auth, `mcp.${name}`, args.id, async () => {
      // The reject schema has no `categoryId`, so it is stripped there.
      const { id, participantId, categoryId }: z.infer<typeof acceptSharedExpenseToolSchema> = schema.parse(args);
      const sharedExpense = await respondToSharedExpense(userId, id, acceptance, participantId, categoryId);
      return { data: { sharedExpense }, resourceId: id, status: 200 };
    }));
  }
  server.registerTool("block_user", {
    description: "Block another user. Affects that user: prevents invitations and notifications, hides discovery, and rejects their pending proposals to the caller.",
    inputSchema: blockUserSchema.shape
  }, (args) => runWrite(auth, "mcp.block_user", args.userId, async () => {
    const { userId: target } = blockUserSchema.parse(args);
    return { data: { block: await blockUser(userId, target) }, resourceId: target, status: 201 };
  }));
  server.registerTool("unblock_user", {
    description: "Unblock another user. Affects that user: permits discovery and future invitations without restoring rejected shares.",
    inputSchema: blockUserSchema.shape,
    annotations: { idempotentHint: true }
  }, (args) => runWrite(auth, "mcp.unblock_user", args.userId, async () => {
    const { userId: target } = blockUserSchema.parse(args);
    await unblockUser(userId, target);
    return { data: { unblocked: true }, resourceId: target, status: 200 };
  }));

  server.registerTool(
    "create_group",
    {
      description: `Create a group; the user becomes its admin.${RETRY_NOTE}`,
      inputSchema: groupSchema.shape
    },
    async (args) =>
      runWrite(auth, "mcp.create_group", null, async () => {
        const group = await createGroup(userId, groupSchema.parse(args));
        return { data: { group }, resourceId: group.id, status: 201 };
      })
  );

  server.registerTool(
    "update_group",
    {
      description:
        "Rename or re-describe a group by id, or set its currency (used for group budgets and group reports; no amount is converted, and budget limits stored in another currency stop counting until set again). Group admins only. Affects every member of the group.",
      inputSchema: updateGroupToolSchema.shape,
      annotations: { idempotentHint: true }
    },
    async (args) =>
      runWrite(auth, "mcp.update_group", args.id, async () => {
        const { id, ...rest } = args;
        const group = await updateGroup(userId, id, updateGroupSchema.parse(rest));
        return { data: { group }, resourceId: id, status: 200 };
      })
  );

  server.registerTool(
    "set_group_archived",
    {
      description:
        "Archive (`archived: true`) or restore (`archived: false`) a group. Group admins only. Affects every member of the group. Groups are never hard-deleted.",
      inputSchema: setArchivedToolSchema.shape,
      annotations: { idempotentHint: true }
    },
    async (args) =>
      runWrite(auth, "mcp.set_group_archived", args.id, async () => {
        const { id, archived } = setArchivedToolSchema.parse(args);
        const group = await (archived ? archiveGroup : restoreGroup)(userId, id);
        return { data: { group }, resourceId: id, status: 200 };
      })
  );

  server.registerTool(
    "remove_group_member",
    {
      description:
        "Remove a member from a group (omit `userId` to leave the group yourself; removing someone else requires being a group admin). Revokes the removed user's access to the group's categories; they lose access to the group. Affects another user. Confirm with the user before calling.",
      inputSchema: removeGroupMemberToolSchema.shape,
      annotations: { destructiveHint: true, idempotentHint: false }
    },
    async (args) =>
      runWrite(auth, "mcp.remove_group_member", args.groupId, async () => {
        const { groupId, userId: target = userId } = removeGroupMemberToolSchema.parse(args);
        await removeGroupMember(userId, groupId, target);
        return { data: { removed: true, groupId, userId: target }, resourceId: groupId, status: 200 };
      })
  );

  server.registerTool(
    "update_group_member_role",
    {
      description:
        "Promote a member to group admin (`role: \"admin\"`) or demote an admin to member (`role: \"member\"`). Group admins only. Affects another user's access to manage the group. The last remaining admin cannot be demoted. Confirm with the user before calling.",
      inputSchema: updateGroupMemberRoleToolSchema.shape,
      annotations: { idempotentHint: true }
    },
    async (args) =>
      runWrite(auth, "mcp.update_group_member_role", args.groupId, async () => {
        const { groupId, userId: target, role } = updateGroupMemberRoleToolSchema.parse(args);
        const member = await updateGroupMemberRole(userId, groupId, target, role);
        return { data: { member }, resourceId: groupId, status: 200 };
      })
  );

  server.registerTool(
    "add_group_member",
    {
      description: `Add another user (by \`userId\` from \`search_users\`) to a group the user administers. Group admins only. Affects another user: they are added immediately without consent, are notified, and gain access to the group's data and categories. Confirm with the user before calling.${RETRY_NOTE}`,
      inputSchema: addGroupMemberToolSchema.shape
    },
    async (args) =>
      runWrite(auth, "mcp.add_group_member", args.groupId, async () => {
        const { groupId, userId: target } = addGroupMemberToolSchema.parse(args);
        const member = await addGroupMember(userId, groupId, target);
        return { data: { member }, resourceId: groupId, status: 201 };
      })
  );

  server.registerTool(
    "create_group_category",
    {
      description: `Create a shared category in a group the user administers. Group admins only. Affects every member of the group, who all get access to the new category.${RETRY_NOTE}`,
      inputSchema: createGroupCategoryToolSchema.shape
    },
    async (args) =>
      runWrite(auth, "mcp.create_group_category", args.groupId, async () => {
        const { groupId, ...rest } = createGroupCategoryToolSchema.parse(args);
        const category = await addGroupCategory(userId, groupId, groupCategorySchema.parse(rest));
        return { data: { category }, resourceId: groupId, status: 201 };
      })
  );

  server.registerTool(
    "create_shared_expense",
    {
      description: `Share any owned non-transfer transaction with existing app users or manual participants, including users outside its group. Share amounts (shareAmount) are decimal strings in the transaction's currency and cannot sum to more than the amount. Notifies app users with proposals; only accepted shares count as debts.${RETRY_NOTE}`,
      inputSchema: sharedExpenseSchema.shape
    },
    async (args) =>
      runWrite(auth, "mcp.create_shared_expense", null, async () => {
        const body = sharedExpenseSchema.parse(args);
        await assertOwnedSharingTransaction(userId, body.transactionId);
        const sharedExpense = await createSharedExpense(userId, body);
        return { data: { sharedExpense }, resourceId: sharedExpense.id, status: 201 };
      })
  );

  server.registerTool(
    "request_settlement",
    {
      description: `Ask a creditor to confirm a payment for one of the user's debts (debtor only; the debt must be outstanding and have no pending request). Notifies the creditor, who must approve it themselves; nothing is moved until then. amount is a decimal string in the debt's currency, with at most that currency's decimals (e.g. "0.4" ETH).${RETRY_NOTE}`,
      inputSchema: requestSettlementToolSchema.shape
    },
    async (args) =>
      runWrite(auth, "mcp.request_settlement", args.debtId, async () => {
        const { debtId, ...rest } = requestSettlementToolSchema.parse(args);
        const settlementRequest = await createSettlementRequest(userId, debtId, settlementRequestSchema.parse(rest));
        return { data: { settlementRequest }, resourceId: settlementRequest.id, status: 201 };
      })
  );

  server.registerTool(
    "update_shared_expense",
    {
      description:
        "Update a shared expense by id (owner only; any other id is not found): title, status or the full participant list. Changing participants or shares notifies the affected users and can drop their accepted shares back to proposed. Lowering or removing what others owe fails with `confirmation_required`: show the listed consequences to the user and resend with `confirm` only after they approve. Pass only the fields to change. Confirm with the user before calling.",
      inputSchema: updateSharedExpenseToolSchema.shape,
      annotations: { idempotentHint: true }
    },
    async (args) =>
      runWrite(auth, "mcp.update_shared_expense", args.id, async () => {
        const { id, ...rest } = updateSharedExpenseToolSchema.parse(args);
        const sharedExpense = await updateSharedExpense(userId, id, updateSharedExpenseSchema.parse(rest));
        return { data: { sharedExpense }, resourceId: id, status: 200 };
      })
  );

  server.registerTool(
    "request_settlements_batch",
    {
      description: `Ask creditors to confirm payments for up to 50 of the user's debts in one call (same rules as \`request_settlement\` per entry; debtor only). Notifies each creditor, who must approve themselves; nothing is moved until then.${RETRY_NOTE}`,
      inputSchema: batchSettlementRequestSchema.shape
    },
    async (args) =>
      runWrite(auth, "mcp.request_settlements_batch", null, async () => {
        const { requests } = batchSettlementRequestSchema.parse(args);
        const settlementRequests = await createBatchSettlementRequests(userId, requests);
        return { data: { settlementRequests }, resourceId: "batch", status: 201 };
      })
  );

  server.registerTool(
    "approve_settlement",
    {
      description:
        "Approve a pending settlement request by id as its creditor (any other id is not found; the debtor cannot approve). Call `preview_settlement_approval` first. Affects another user: creates a linked expense transaction in the debtor's ledger and an income transaction in the user's account, marks the debt paid and notifies the debtor. Confirm the account and category with the user before calling.",
      inputSchema: approveSettlementToolSchema.shape,
      annotations: { destructiveHint: true, idempotentHint: false }
    },
    async (args) =>
      runWrite(auth, "mcp.approve_settlement", args.id, async () => {
        const { id, ...rest } = approveSettlementToolSchema.parse(args);
        const result = await approveSettlement(userId, id, settlementApprovalSchema.parse(rest));
        return { data: { ...result }, resourceId: id, status: 200 };
      })
  );

  server.registerTool(
    "approve_settlements_batch",
    {
      description:
        "Approve up to 50 pending settlement requests in one call as their creditor, each with its own account and category (same effects as `approve_settlement` per entry: transactions in both ledgers, debt marked paid, debtor notified). A failing entry is reported in its result and the rest still run. Confirm the choices with the user before calling.",
      inputSchema: batchSettlementApprovalSchema.shape,
      annotations: { destructiveHint: true, idempotentHint: false }
    },
    async (args) =>
      runWrite(auth, "mcp.approve_settlements_batch", null, async () => {
        const { approvals } = batchSettlementApprovalSchema.parse(args);
        return { data: { results: await approveBatchSettlements(userId, approvals) }, resourceId: "batch", status: 200 };
      })
  );

  server.registerTool(
    "reject_settlement",
    {
      description:
        "Reject a pending settlement request by id as its creditor (any other id is not found). Affects another user: the debtor's request is closed and they are notified; they may file a new one. Confirm with the user before calling.",
      inputSchema: settlementIdToolSchema.shape,
      annotations: { destructiveHint: true, idempotentHint: false }
    },
    async (args) =>
      runWrite(auth, "mcp.reject_settlement", args.id, async () => {
        const { id } = settlementIdToolSchema.parse(args);
        const settlementRequest = await rejectSettlement(userId, id);
        return { data: { settlementRequest }, resourceId: id, status: 200 };
      })
  );

  server.registerTool(
    "withdraw_settlement",
    {
      description:
        "Withdraw the user's own pending settlement request by id (only its sender; any other id is not found). Affects another user: the creditor is notified. No transaction or balance changes, and the amount can be requested again. Confirm with the user before calling.",
      inputSchema: settlementIdToolSchema.shape,
      annotations: { destructiveHint: true, idempotentHint: false }
    },
    async (args) =>
      runWrite(auth, "mcp.withdraw_settlement", args.id, async () => {
        const { id } = settlementIdToolSchema.parse(args);
        const settlementRequest = await withdrawSettlement(userId, id);
        return { data: { settlementRequest }, resourceId: id, status: 200 };
      })
  );

  server.registerTool(
    "settle_debt_directly",
    {
      description:
        "Mark a debt owed to the user as fully paid without a request from the debtor (creditor only; any other id is not found). If more was paid than the share, whoever paid is the creditor: this records the money as already returned, or with keep=true as kept by the user. Affects another user: the debtor is notified and no transaction is created in either ledger. Confirm with the user before calling.",
      inputSchema: settleDebtDirectlyToolSchema.shape,
      annotations: { destructiveHint: true, idempotentHint: false }
    },
    async (args) =>
      runWrite(auth, "mcp.settle_debt_directly", args.debtId, async () => {
        const { debtId, ...rest } = settleDebtDirectlyToolSchema.parse(args);
        const result = await settleDebtDirectly(userId, debtId, directSettlementSchema.parse(rest));
        return { data: { ...result }, resourceId: debtId, status: 200 };
      })
  );

  server.registerTool(
    "delete_settlement",
    {
      description:
        "Hide a settlement (approved, rejected, withdrawn or reversed) from the user's own history by id; the counterparty still sees it. Only the caller's view changes: the debt, balances and every transaction stay exactly as they are, nobody is notified and a settled debt stays settled. Idempotent. Refused while the settlement is pending or a reversal of it is pending. To undo a payment use `request_settlement_reversal` instead.",
      inputSchema: deleteSettlementToolSchema.shape,
      annotations: { destructiveHint: true, idempotentHint: true }
    },
    async (args) =>
      runWrite(auth, "mcp.delete_settlement", args.id, async () => {
        const { id } = deleteSettlementToolSchema.parse(args);
        const result = await hideSettlement(userId, id);
        return { data: { hidden: true, id, ...result }, resourceId: id, status: 200 };
      })
  );

  server.registerTool(
    "request_settlement_reversal",
    {
      description: `Ask the other party to reverse an applied settlement the user is a party of (debtor or creditor). The creditor of a direct settlement reverses it at once, without approval: a destructive, immediate change (unless money is owed back to the other person, which needs their approval). Otherwise nothing changes until the other person approves; once reversed the debt balance is restored and the settlement is marked reversed. Set removeMyTransaction=true only if the user wants their own settlement transaction deleted too (it is removed only if it is still untouched). Notifies the other party. Confirm the choice with the user before calling.${RETRY_NOTE}`,
      inputSchema: requestSettlementReversalToolSchema.shape,
      annotations: { destructiveHint: true, idempotentHint: false }
    },
    async (args) =>
      runWrite(auth, "mcp.request_settlement_reversal", args.id, async () => {
        const { id, ...rest } = requestSettlementReversalToolSchema.parse(args);
        const result = await requestSettlementReversal(userId, id, requestSettlementReversalSchema.parse(rest));
        return { data: { ...result }, resourceId: result.reversal.id, status: 201 };
      })
  );

  server.registerTool(
    "approve_settlement_reversal",
    {
      description:
        "Approve a pending settlement reversal request addressed to the user (counterparty only; any other id is not found, including the requester's own). Affects another user and the ledger: the settlement becomes reversed, the debt balance is restored, and transactions are removed only when verified untouched and consented. removeMyTransaction chooses whether the user's own settlement transaction is also deleted; when true, ownTransactionUpdatedAt (the transaction's updatedAt the user was shown) is required. Confirm the choice with the user before calling.",
      inputSchema: approveSettlementReversalToolSchema.shape,
      annotations: { destructiveHint: true, idempotentHint: false }
    },
    async (args) =>
      runWrite(auth, "mcp.approve_settlement_reversal", args.id, async () => {
        const { id, ...rest } = approveSettlementReversalToolSchema.parse(args);
        const result = await approveSettlementReversal(userId, id, approveSettlementReversalSchema.parse(rest));
        return { data: { ...result }, resourceId: id, status: 200 };
      })
  );

  for (const [name, action, service, effect] of [
    ["reject_settlement_reversal", "Reject", rejectSettlementReversal, "the settlement stays as it is and the requester is notified"],
    ["cancel_settlement_reversal", "Cancel", cancelSettlementReversal, "the settlement stays as it is and the other party is notified"]
  ] as const) {
    server.registerTool(
      name,
      {
        description: `${action} an open settlement reversal request by id (${name === "reject_settlement_reversal" ? "counterparty" : "requester"} only; any other id is not found). Affects another user: ${effect}. Confirm with the user before calling.`,
        inputSchema: settlementReversalIdToolSchema.shape,
        annotations: { destructiveHint: true, idempotentHint: false }
      },
      async (args) =>
        runWrite(auth, `mcp.${name}`, args.id, async () => {
          const { id } = settlementReversalIdToolSchema.parse(args);
          return { data: { ...(await service(userId, id)) }, resourceId: id, status: 200 };
        })
    );
  }

  server.registerTool(
    "delete_shared_expense",
    {
      description:
        "Delete a shared expense by id (owner only; any other id is not found). Accepted or paid shares are cancelled and kept with their history; anything paid is owed back. Affects other users: notifies every participant. Never creates, changes or deletes any transaction, the owner's included. When others are affected the call fails with `confirmation_required`, listing the consequences and a `confirm` hash: show them to the user and resend with `confirm` only after they approve.",
      inputSchema: deleteSharedExpenseToolSchema.shape,
      annotations: { destructiveHint: true, idempotentHint: false }
    },
    async (args) =>
      runWrite(auth, "mcp.delete_shared_expense", args.id, async () => {
        const { id, confirm } = deleteSharedExpenseToolSchema.parse(args);
        await deleteSharedExpense(userId, id, confirm);
        return { data: { deleted: true, id }, resourceId: id, status: 200 };
      })
  );
}
