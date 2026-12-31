import type { Account } from "../../src/types/accounts.types";
import type { Category } from "../../src/types/categories.types";
import type { Debt, DebtsResponse, ProjectedReversal, SettlementRequest } from "../../src/types/debts.types";
import type { Notification } from "../../src/types/notifications.types";
import type { Group } from "../../src/types/groups.types";
import type { SharedExpense } from "../../src/types/sharedExpenses.types";
import type { Transaction } from "../../src/types/transactions.types";
import type { PublicUser, User } from "../../src/types/users.types";

/** An unbroken string with no break opportunities, the worst case for text layout. */
export const UNBROKEN = "Supercalifragilisticexpialidocious".repeat(4);
/** A long multi-word sentence that wraps over many lines. */
export const LONG_SENTENCE =
  "Quarterly reimbursement for the extended team offsite including accommodation, ground transport, catering and the venue deposit that was split across several people";
/** A long URL-like token without spaces. */
export const LONG_URL = `https://payments.example.com/pay/${"a1b2c3d4".repeat(16)}`;

const T0 = "2026-11-01T10:00:00.000Z";
const T1 = "2026-11-10T15:30:00.000Z";

/** The signed-in fixture user. */
export const ME: User = {
  id: "user-me",
  name: "Ricardo Alejandro Zermeno-Saracho de la Fuente",
  email: `ricardo.with.a.very.long.address.${"x".repeat(30)}@example.com`,
  username: "razs_long_username_here_x",
  nickname: null,
  identityVisibility: "username_and_name",
  avatarUrl: null,
  planType: "flowledger_one",
  preferredCurrency: "MXN",
  mobileSidebarSide: "left",
  createdAt: T0,
  updatedAt: T0
};

const publicUser = (id: string, username: string, displayName: string | null): PublicUser => ({
  id,
  username,
  nickname: null,
  displayName
});

export const ME_PUBLIC = publicUser(ME.id, ME.username, ME.name);
export const ANA = publicUser("user-ana", "ana_maria_fernanda_gonzalez_x", "Ana Maria Fernanda Gonzalez-Montgomery de los Angeles");
export const BOB = publicUser("user-bob", "bob", "Bob");
export const LONGNAME = publicUser("user-long", "u".repeat(30), UNBROKEN);

const baseAccount = {
  initialBalance: "1000.00",
  isArchived: false,
  archivedAt: null,
  createdAt: T0,
  updatedAt: T0,
  source: "manual" as const
};

export const ACCOUNTS: Account[] = [
  { ...baseAccount, id: "acc-checking", name: "Primary checking account with a deliberately very long display name", type: "checking", currency: "MXN", identifier: "0123456789012345678901234567890", currentBalance: "123456789.12", currentBalanceInPreferredCurrency: 123456789.12,
    goalAmount: "987654321.99", goalDate: "2028-03-15T00:00:00.000Z",
    goal: { target: "987654321.99", targetDate: "2028-03-15", current: "123456789.12", remaining: "864197532.87", percent: 12.49, requiredPerMonth: "54012345.81", reached: false, overdue: false, partial: false } },
  { ...baseAccount, id: "acc-savings", name: "Savings", type: "savings", currency: "USD", currentBalance: "5400.50", currentBalanceInPreferredCurrency: 98000 },
  {
    ...baseAccount, id: "acc-card", name: "Platinum credit card", type: "credit_card", currency: "MXN", creditLimit: "50000.00",
    statementClosingDay: 15, paymentDueRule: "days_after_closing", paymentDueValue: 20, billingTimeZone: "America/Mexico_City",
    currentBalance: "-12000.00", currentBalanceInPreferredCurrency: -12000
  },
  { ...baseAccount, id: "acc-wallet", name: "Exchange wallet", type: "crypto", currency: "USD", currentBalance: "0.00", currentBalanceInPreferredCurrency: 0 },
  {
    ...baseAccount, id: "acc-invest", name: "Brokerage", type: "investment", currency: "USD", currentBalance: "-9876543210.50", currentBalanceInPreferredCurrency: -9876543210.5,
    holdingsValuation: { currency: "USD", cash: "-9876543210.50", value: "-9876543210.50", status: "empty", missingCount: 0, holdingCount: 0, outdatedAsOf: "2025-01-05T10:00:00.000Z" },
    goalAmount: "1000000", goalDate: "2026-01-01T00:00:00.000Z",
    goal: { target: "1000000", targetDate: "2026-01-01", current: "0", remaining: "1000000", percent: 0, requiredPerMonth: null, reached: false, overdue: true, partial: true }
  }
];

export const CATEGORIES: Category[] = [
  { id: "cat-food", name: "Food and groceries and everything else in the long category name", type: "expense", color: "#e11d48", isArchived: false, createdAt: T0, updatedAt: T0 },
  { id: "cat-salary", name: "Salary", type: "income", color: "#16a34a", isArchived: false, createdAt: T0, updatedAt: T0 },
  { id: "cat-settle-in", name: "Settlements received", type: "income", color: "#0ea5e9", isArchived: false, createdAt: T0, updatedAt: T0 },
  { id: "cat-offset", name: "Reimbursed expenses", type: "expense", color: "#a855f7", isArchived: false, createdAt: T0, updatedAt: T0 },
  { id: "cat-old", name: UNBROKEN, type: "expense", color: null, isArchived: true, archivedAt: T1, createdAt: T0, updatedAt: T1 }
];

export const GROUPS: Group[] = [
  {
    id: "grp-1", name: `Trip to ${UNBROKEN}`, description: LONG_SENTENCE, ownerUserId: ME.id, isArchived: false,
    members: [
      { id: "gm-1", groupId: "grp-1", userId: ME.id, role: "admin", user: ME_PUBLIC, createdAt: T0, updatedAt: T0 },
      { id: "gm-2", groupId: "grp-1", userId: ANA.id, role: "member", user: ANA, createdAt: T0, updatedAt: T0 },
      { id: "gm-3", groupId: "grp-1", userId: LONGNAME.id, role: "member", user: LONGNAME, createdAt: T0, updatedAt: T0 }
    ],
    categories: [{ id: "gcat-1", groupId: "grp-1", name: "Hotels", type: "expense", color: null, isArchived: false, createdAt: T0, updatedAt: T0 }, { id: "gcat-2", groupId: "grp-1", name: UNBROKEN, type: "expense", color: null, isArchived: false, createdAt: T0, updatedAt: T0 }],
    currency: "MXN",
    summary: { totalIncome: 1000, totalExpenses: 987654321.5, balance: -987653321.5, currency: "MXN" },
    createdAt: T0, updatedAt: T0
  },
  { id: "grp-2", name: "Flat", description: null, ownerUserId: ANA.id, isArchived: true, archivedAt: T1, members: [], categories: [], createdAt: T0, updatedAt: T1 }
];

const baseTx = {
  exchangeRate: 1,
  accountId: "acc-checking",
  createdAt: T0,
  updatedAt: T0
};

export const TRANSACTIONS: Transaction[] = [
  { ...baseTx, id: "tx-long", name: `${LONG_SENTENCE} ${UNBROKEN}`, amount: "-987654321.99", executionCurrency: "MXN", amountInPreferredCurrency: -987654321.99, valueCurrency: "MXN", type: "expense", date: "2026-11-12T00:00:00.000Z", categoryId: "cat-food", notes: `${LONG_SENTENCE}\n${LONG_URL}`, account: ACCOUNTS[0] ?? null, category: CATEGORIES[0] ?? null },
  { ...baseTx, id: "tx-income", name: "Salary", amount: "45000.00", executionCurrency: "MXN", amountInPreferredCurrency: 45000, valueCurrency: "MXN", type: "income", date: "2026-11-01T00:00:00.000Z", categoryId: "cat-salary", account: ACCOUNTS[0] ?? null, category: CATEGORIES[1] ?? null },
  { ...baseTx, id: "tx-usd", name: "Conference in another currency", amount: "-1200.00", executionCurrency: "USD", exchangeRate: 17.5, accountAmount: "-21000.00", amountInPreferredCurrency: -21000, valueCurrency: "MXN", type: "expense", date: "2026-11-08T00:00:00.000Z", account: ACCOUNTS[0] ?? null },
  { ...baseTx, id: "tx-transfer", name: "Move to savings", amount: "-5000.00", destinationAmount: "280.00", executionCurrency: "MXN", amountInPreferredCurrency: -5000, valueCurrency: "MXN", type: "transfer", date: "2026-11-05T00:00:00.000Z", transferToAccountId: "acc-savings", account: ACCOUNTS[0] ?? null, transferToAccount: ACCOUNTS[1] ?? null }
];

const participant = (id: string, user: PublicUser | null, share: string, paid: string, status: "pending" | "partial" | "paid", acceptance: "proposed" | "accepted" | "rejected" = "accepted") => ({
  id,
  userId: user?.id ?? null,
  participantName: user?.displayName ?? "Manual participant with a long free text name",
  currency: "MXN",
  shareAmount: share,
  paidAmount: paid,
  status,
  acceptance
});

const reversal = (over: Partial<ProjectedReversal>): ProjectedReversal => ({
  id: "rev-1", settlementRequestId: "sr-approved", status: "requested", requestedByUserId: ANA.id, counterpartyUserId: ME.id,
  requestedBy: ANA, counterparty: ME_PUBLIC, requesterIsDebtor: true, amount: "250.00", currency: "MXN",
  sharedExpenseId: "se-1", sharedExpenseTitle: `Dinner ${UNBROKEN}`, createdAt: T1, resolvedAt: null, resolvedByUserId: null,
  myRole: "creditor", iRequested: false, ownRemovesTransaction: true, requesterRemovesTransaction: true, ownOutcome: null, ownKeepReason: null, ownRemovedTransactionId: null,
  ...over
});

const settlement = (over: Partial<SettlementRequest>): SettlementRequest => ({
  id: "sr-1", sharedExpenseParticipantId: "part-1", debtorUserId: ME.id, creditorUserId: ANA.id, amount: "1234567.89", status: "pending",
  note: LONG_SENTENCE, paymentInfo: `CLABE ${LONG_URL}`, debtorAccountId: "acc-checking", debtorCategoryId: "cat-food", createdAt: T1, updatedAt: T1,
  approvedAt: null, debtor: ME_PUBLIC, creditor: ANA, ...over
});

const sharedExpense = (id: string, title: string, owner: PublicUser, parts: ReturnType<typeof participant>[], total = "2000.00"): SharedExpense => ({
  id, transactionId: id === "se-1" ? "tx-long" : null, ownerUserId: owner.id, title, totalAmount: total, status: "open",
  transaction: id === "se-1" ? { id: "tx-long", name: TRANSACTIONS[0]?.name ?? "", amount: "-987654321.99", executionCurrency: "MXN", type: "expense", date: "2026-11-12T00:00:00.000Z", categoryId: "cat-food", groupId: "grp-1" } : null,
  owner, participants: parts, createdAt: T0, updatedAt: T1
});

const SE_1 = sharedExpense("se-1", `Dinner ${UNBROKEN} and the long description`, ANA, [
  participant("part-1", ME_PUBLIC, "1234567.89", "0.00", "pending"),
  participant("part-2", ANA, "500.00", "500.00", "paid"),
  participant("part-3", LONGNAME, "300.00", "100.00", "partial"),
  participant("part-4", null, "50.00", "0.00", "pending")
], "1234567.89");
const SE_2 = sharedExpense("se-2", "Groceries for the week", ME_PUBLIC, [
  participant("part-5", BOB, "400.00", "0.00", "pending"),
  participant("part-6", ANA, "150.00", "0.00", "pending")
]);
const SE_3 = sharedExpense("se-3", "Taxi back home", ME_PUBLIC, [participant("part-7", BOB, "80.00", "80.00", "paid")], "160.00");

const SE_4 = sharedExpense("se-4", "Coffee ${UNBROKEN}".replace("${UNBROKEN}", UNBROKEN), ANA, [participant("part-10", ME_PUBLIC, "75.00", "0.00", "pending")], "75.00");

const userById = (id: string | null | undefined): PublicUser | null =>
  [ME_PUBLIC, ANA, BOB, LONGNAME].find((user) => user.id === id) ?? null;

const debt = (p: ReturnType<typeof participant>, se: SharedExpense, over: Partial<Debt> = {}): Debt => ({
  ...p, sharedExpenseId: se.id, debtorUserId: p.userId, creditorUserId: se.ownerUserId,
  outstandingAmount: (Number(p.shareAmount) - Number(p.paidAmount)).toFixed(2), pendingSettlementAmount: "0.00",
  sharedExpense: se, user: userById(p.userId),
  settlementRequests: [], ...over
});

const SR_OUT = settlement({ id: "sr-out", sharedExpenseParticipantId: "part-1" });
const SR_IN = settlement({ id: "sr-in", sharedExpenseParticipantId: "part-5", debtorUserId: BOB.id, creditorUserId: ME.id, debtor: BOB, creditor: ME_PUBLIC, amount: "400.00", note: UNBROKEN, paymentInfo: null });
const SR_IN_LONG = settlement({ id: "sr-in-2", sharedExpenseParticipantId: "part-6", debtorUserId: ANA.id, creditorUserId: ME.id, debtor: ANA, creditor: ME_PUBLIC, amount: "150.00" });
const SR_APPROVED = settlement({
  id: "sr-approved", sharedExpenseParticipantId: "part-7", debtorUserId: BOB.id, creditorUserId: ME.id, debtor: BOB, creditor: ME_PUBLIC, amount: "80.00", status: "approved", creditorTransactionId: "tx-income",
  approvedAt: T1, applied: true, reversals: [reversal({ id: "rev-approved", status: "approved", resolvedAt: T1, iRequested: true, myRole: "creditor", requestedBy: ME_PUBLIC, counterparty: BOB })]
});
const SR_REJECTED = settlement({ id: "sr-rejected", sharedExpenseParticipantId: "part-7", debtorUserId: BOB.id, creditorUserId: ME.id, debtor: BOB, creditor: ME_PUBLIC, status: "rejected", amount: "30.00" });
const SR_REVERSED = settlement({
  id: "sr-reversed", sharedExpenseParticipantId: "part-7", debtorUserId: BOB.id, creditorUserId: ME.id, debtor: BOB, creditor: ME_PUBLIC, status: "reversed", amount: "10.00",
  approvedAt: T1, applied: true, reversals: [reversal({ id: "rev-rejected", status: "rejected", resolvedAt: T1, iRequested: false, myRole: "creditor" })]
});
const SR_APPROVED_REV_OPEN = settlement({
  id: "sr-open-rev", sharedExpenseParticipantId: "part-2", debtorUserId: ANA.id, creditorUserId: ME.id, debtor: ANA, creditor: ME_PUBLIC, status: "approved", amount: "500.00", approvedAt: T1, applied: true,
  reversals: [reversal({ id: "rev-open", settlementRequestId: "sr-open-rev", status: "requested", iRequested: false, myRole: "creditor" })]
});

const SE_5 = sharedExpense("se-5", `Offsite ${LONG_SENTENCE}`, ME_PUBLIC, [participant("part-11", LONGNAME, "200.00", "0.00", "pending")], "200.00");
const SR_REVERSED_LONG = settlement({
  id: "sr-reversed-long", sharedExpenseParticipantId: "part-11", debtorUserId: LONGNAME.id, creditorUserId: ME.id, debtor: LONGNAME, creditor: ME_PUBLIC, status: "reversed", amount: "200.00",
  approvedAt: T1, applied: true, reversals: [
    reversal({ id: "rev-done", settlementRequestId: "sr-reversed-long", status: "approved", resolvedAt: T1, requestedBy: LONGNAME, counterparty: ME_PUBLIC, sharedExpenseTitle: SE_5.title }),
    reversal({ id: "rev-cancelled", settlementRequestId: "sr-reversed-long", status: "cancelled", resolvedAt: T0, requestedBy: LONGNAME, counterparty: ME_PUBLIC, sharedExpenseTitle: SE_5.title })
  ]
});

const D_OUT = debt(participant("part-1", ME_PUBLIC, "1234567.89", "0.00", "pending"), SE_1, { settlementRequests: [SR_OUT], pendingSettlementAmount: "1234567.89" });
const D_IN_BOB = debt(participant("part-5", BOB, "400.00", "0.00", "pending"), SE_2, { settlementRequests: [SR_IN], pendingSettlementAmount: "400.00" });
const D_IN_ANA = debt(participant("part-6", ANA, "150.00", "0.00", "pending"), SE_2, { settlementRequests: [SR_IN_LONG], pendingSettlementAmount: "150.00" });
const D_OUT_FREE = debt(participant("part-10", ME_PUBLIC, "75.00", "0.00", "pending"), SE_4);
const D_PAID_ANA = debt(participant("part-2", ANA, "500.00", "500.00", "paid"), SE_1, { settlementRequests: [SR_APPROVED_REV_OPEN] });
const D_SETTLED = debt(participant("part-7", BOB, "80.00", "80.00", "paid"), SE_3, { settlementRequests: [SR_APPROVED, SR_REJECTED, SR_REVERSED] });
const D_REVERSED = debt(participant("part-11", LONGNAME, "200.00", "0.00", "pending"), SE_5, { settlementRequests: [SR_REVERSED_LONG] });
const D_PROPOSED = debt(participant("part-8", ME_PUBLIC, "99.00", "0.00", "pending", "proposed"), SE_1);

/** Balance key of the counterparty used by the person-detail route. */
export const PERSON_KEY = "user:user-ana";

export const DEBTS: DebtsResponse = {
  iOwe: [D_OUT, D_OUT_FREE],
  owedToMe: [D_IN_BOB, D_IN_ANA, D_PAID_ANA, D_REVERSED],
  awaitingAcceptance: [D_PROPOSED],
  rejectedShares: [],
  balances: [
    { key: PERSON_KEY, person: ANA, fallbackName: "Ana", theyOweMe: [D_IN_ANA, D_PAID_ANA], iOweThem: [D_OUT, D_OUT_FREE], theyOweMeTotal: 150, iOweThemTotal: 1234642.89, netBalance: -1234417.89 },
    { key: "user:user-bob", person: BOB, fallbackName: "Bob", theyOweMe: [D_IN_BOB], iOweThem: [], theyOweMeTotal: 400, iOweThemTotal: 0, netBalance: 400 },
    { key: "name:manual", person: null, fallbackName: `Manual ${UNBROKEN}`, theyOweMe: [], iOweThem: [], theyOweMeTotal: 0, iOweThemTotal: 0, netBalance: 0, partial: true, excluded: ["DAI", "MATIC", "XMR"], disclosures: ["rates_missing", "stale_prices"] }
  ],
  pendingSettlementRequests: [SR_OUT, SR_IN, SR_IN_LONG],
  approvedSettlementRequests: [SR_APPROVED, SR_APPROVED_REV_OPEN],
  settledDebts: [D_SETTLED],
  reversedSettlementDebts: [D_REVERSED],
  reversalRequests: [
    reversal({ id: "rev-open", status: "requested", iRequested: false }),
    reversal({ id: "rev-conflict", settlementRequestId: "sr-approved", status: "requested", iRequested: false, requestedBy: LONGNAME, requesterIsDebtor: true, sharedExpenseTitle: `Conflict ${LONG_SENTENCE}`, requesterRemovesTransaction: false }),
    reversal({ id: "rev-mine", settlementRequestId: "sr-approved", status: "requested", iRequested: true, myRole: "creditor", requestedBy: ME_PUBLIC, counterparty: BOB, requesterIsDebtor: false }),
    reversal({ id: "rev-mine-long", settlementRequestId: "sr-approved", status: "requested", iRequested: true, myRole: "creditor", requestedBy: ME_PUBLIC, counterparty: LONGNAME, requesterIsDebtor: false, sharedExpenseTitle: LONG_SENTENCE, ownRemovesTransaction: false })
  ]
};

export const EMPTY_DEBTS: DebtsResponse = {
  iOwe: [], owedToMe: [], awaitingAcceptance: [], rejectedShares: [], balances: [],
  pendingSettlementRequests: [], approvedSettlementRequests: [], settledDebts: [], reversedSettlementDebts: [], reversalRequests: []
};

export const SHARED_EXPENSES: SharedExpense[] = [SE_1, SE_2, SE_3, SE_4];

/** Fifteen notifications, newest first: n-1 carries the worst-case long title and message; every third one is read. */
export const NOTIFICATIONS: Notification[] = Array.from({ length: 15 }, (_, i) => ({
  id: `n-${i + 1}`,
  userId: ME.id,
  type: i % 2 === 0 ? "settlement_requested" : "group_member_added",
  title: i === 0 ? `Settlement requested ${UNBROKEN}` : `Notification ${i + 1}: ${LONG_SENTENCE}`,
  message: i === 0 ? LONG_SENTENCE : `Message ${i + 1}`,
  readAt: i % 3 === 2 ? T1 : null,
  metadata: null,
  createdAt: `2026-11-${String(14 - i).padStart(2, "0")}T00:00:00.000Z`,
  updatedAt: `2026-11-${String(14 - i).padStart(2, "0")}T00:00:00.000Z`
}));

const noEstimate = { status: "none", amount: null, projected: false, avoidAmount: null, assumptions: [] };
const cardPeriod = (key: string, over: Record<string, unknown>) => ({
  key, endAdjusted: false, dueAdjusted: false, defaultEnd: `${key}-15`, defaultDue: `${key}-28`,
  start: `${key}-01`, end: `${key}-15`, startAt: `${key}-01T06:00:00.000Z`, endAt: `${key}-16T06:00:00.000Z`, dueDate: `${key}-28`,
  status: "partially_paid", closingDebt: "987654321.99", statementAmount: null, carriedForward: null, credits: "1000.00",
  creditsBreakdown: { transfers: "1000.00", payments: "0", refunds: "0", cashback: "0", other: "0" },
  remaining: "987653321.99", onTimeRemaining: "987653321.99", confirmedInterest: "0", estimate: noEstimate, ...over
});

/** Billing of `acc-card`: a confirmed amount above the total debt, with long figures, so every statement-amount element renders. */
export const CARD_BILLING = {
  accountId: "acc-card", configured: true,
  config: { creditLimit: "50000.00", statementClosingDay: 15, paymentDueRule: "days_after_closing", paymentDueValue: 20, billingTimeZone: "America/Mexico_City", annualInterestRate: null },
  metrics: { currency: "MXN", balance: "-987654321.99", debt: "987654321.99", creditBalance: "0", creditLimit: "50000.00", availableCredit: "-987604321.99", utilizationPercent: "1975308.64", overLimit: true },
  openPeriod: { start: "2026-11-16", nextClosingDate: "2026-12-15", nextDueDate: "2027-01-04" },
  current: {
    closingDate: "2026-11-15", dueDate: "2026-11-28", remaining: "1234567890.12", status: "pending", daysUntilDue: 5, estimate: noEstimate,
    closingDebt: "987654321.99", statementAmount: "1234568890.12", carriedForward: "-246914568.13", currentPeriodAmount: "-246913568.13"
  },
  periods: [
    cardPeriod("2026-12", { status: "open", closingDebt: null, remaining: null, onTimeRemaining: null, statementAmount: "1234568890.12" }),
    cardPeriod("2026-11", { statementAmount: "1234568890.12", carriedForward: "-246914568.13", remaining: "1234567890.12" }),
    cardPeriod("2026-10", {})
  ],
  page: 1, pageSize: 12, totalPeriods: 3
};
