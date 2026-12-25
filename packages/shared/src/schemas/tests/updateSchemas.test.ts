import { describe, expect, it } from "vitest";
import * as shared from "../../index.js";

/** One minimal valid payload per partial-update schema (REST, `/v1` and MCP tools); each must come back with exactly the fields sent. */
const PAYLOADS: Record<string, Record<string, unknown>> = {
  updateAccountSchema: { name: "Cash" },
  updateAccountToolSchema: { id: "a1", name: "Cash" },
  updateBillingPeriodSchema: { closingDate: "2026-12-01" },
  updateCategorySchema: { name: "Food" },
  updateCategoryToolSchema: { id: "c1", name: "Food" },
  updateCreditCardPeriodToolSchema: { id: "a1", key: "2026-12", statementAmount: "1" },
  updateFromSourceSchema: { versionId: "v1" },
  updateGroupMemberRoleSchema: { role: "admin" },
  updateGroupMemberRoleToolSchema: { groupId: "g1", userId: "u1", role: "admin" },
  updateGroupSchema: { name: "Trip" },
  updateGroupToolSchema: { id: "g1", name: "Trip" },
  updateHoldingsToolSchema: { id: "a1" },
  updateImportedToolSchema: { id: "i1", categoryId: "c1" },
  updateNotificationModelFromSourceToolSchema: { id: "m1", versionId: "v1" },
  updateNotificationModelSchema: { name: "Bank" },
  updateNotificationModelToolObjectSchema: { id: "m1", name: "Bank" },
  updateNotificationModelToolSchema: { id: "m1", name: "Bank" },
  updateProviderImportedTransactionSchema: { categoryId: "c1" },
  updateSharedExpenseSchema: { title: "Dinner" },
  updateSharedExpenseToolSchema: { id: "s1", title: "Dinner" },
  updateTransactionSchema: { name: "Coffee" },
  updateTransactionSharedExpenseSchema: { enabled: false },
  updateTransactionToolSchema: { id: "t1", name: "Coffee" },
  updateUserEmailSchema: { email: "a@example.com", currentPassword: "Password123!" },
  updateUserPasswordSchema: { currentPassword: "Password123!", newPassword: "Password456!", confirmPassword: "Password456!" },
  updateUserPlanSchema: { planType: "free" },
  updateUserPreferencesSchema: { name: "Ana" },
  updateUserProfileSchema: { name: "Ana", email: "a@example.com" },
  updateUserSidebarSideSchema: { mobileSidebarSide: "left" },
  listSettlementReversalsToolSchema: {}
};

const isUpdateSchema = (name: string) => /^update[A-Za-z]*Schema$/.test(name) || name === "listSettlementReversalsToolSchema";

describe("partial-update schemas apply no defaults", () => {
  it("covers every exported update schema", () => {
    const exported = Object.keys(shared).filter(isUpdateSchema).sort();
    expect(Object.keys(PAYLOADS).sort()).toEqual(exported);
  });

  it.each(Object.entries(PAYLOADS))("%s returns only the fields sent", (name, payload) => {
    const schema = (shared as unknown as Record<string, { safeParse(v: unknown): { success: boolean; data?: unknown } }>)[name]!;
    const result = schema.safeParse(payload);
    expect(result.success).toBe(true);
    expect(Object.keys(result.data as object).sort()).toEqual(Object.keys(payload).sort());
  });

  it("keeps create defaults", () => {
    expect(shared.accountSchema.parse({ name: "Cash", type: "cash" })).toMatchObject({ currency: "USD", initialBalance: "0" });
    expect(shared.sharedExpenseSchema.parse({ transactionId: "t", title: "x" }).status).toBe("open");
    expect(shared.settlementReversalsQuerySchema.parse({}).page).toBe(1);
  });
});
