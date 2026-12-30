import type { Account } from "../../../types/accounts.types";
import type { Category } from "../../../types/categories.types";
import type { Group } from "../../../types/groups.types";
import type { PublicUser } from "../../../types/users.types";
import type { ParticipantDraft, TransactionDraft } from "../types/transactions.types";
import { allocateEvenly, compare, isPositive, parseUnits } from "../../../utils/money";
import { formatPublicUser } from "../../../utils/publicUser";
import { canAddAllocation, isShareLocked } from "./transactionDraft";

/** Choosing an account sets the currency from it and clears a transfer destination equal to it. */
export function selectAccount(
  draft: TransactionDraft,
  accountId: string,
  accounts: Account[]
): TransactionDraft {
  const account = accounts.find((item) => item.id === accountId);
  return {
    ...draft,
    accountId,
    executionCurrency: account?.currency ?? draft.executionCurrency,
    transferToAccountId:
      accountId && accountId === draft.transferToAccountId ? "" : draft.transferToAccountId
  };
}

/** Choosing a transfer destination clears a source account equal to it. */
export function selectTransferAccount(
  draft: TransactionDraft,
  transferToAccountId: string
): TransactionDraft {
  return {
    ...draft,
    transferToAccountId,
    accountId:
      transferToAccountId && transferToAccountId === draft.accountId ? "" : draft.accountId
  };
}

/**
 * Changes the type. The category survives only when it is one of `categoryOptions` of the new
 * type; a transfer also clears category, card entry, group and sharing and drops a destination equal to the source.
 */
export function changeType(
  draft: TransactionDraft,
  type: TransactionDraft["type"],
  categoryOptions: Category[]
): TransactionDraft {
  const categoryMatches = categoryOptions.some(
    (category) => category.id === draft.categoryId && category.type === type
  );
  if (type !== "transfer") {
    return { ...draft, type, categoryId: categoryMatches ? draft.categoryId : "" };
  }
  return {
    ...draft,
    type,
    categoryId: "",
    expenseOffsetCategoryId: "",
    creditCardKind: "",
    groupId: "",
    isSettlement: false,
    isShared: false,
    sharedTitle: "",
    participants: [],
    transferToAccountId:
      draft.accountId === draft.transferToAccountId ? "" : draft.transferToAccountId
  };
}

/**
 * Replaces the participants with every member of `group` except `currentUserId`, splitting the amount
 * equally across all members with exact remainder units: the owner takes the first slot, then members in list order.
 */
export function splitAmongGroup(
  draft: TransactionDraft,
  group: Group,
  currentUserId: string | undefined
): TransactionDraft {
  const shares = allocateEvenly(draft.amount, draft.executionCurrency, group.members.length);
  if (group.members.length < 2 || !isPositive(draft.amount, draft.executionCurrency)) {
    return { ...draft, participants: [] };
  }
  // The owner's slot is first only when the owner is a member; otherwise list order starts at slot 0.
  const ownerIsMember = group.members.some((member) => member.userId === currentUserId);
  const others = group.members.filter((member) => member.userId !== currentUserId);
  const memberShares = ownerIsMember ? shares.slice(1) : shares;
  return {
    ...draft,
    participants: others.map((member, index) => ({
      draftId: member.id,
      userId: member.userId,
      participantName: formatPublicUser(member.user),
      source: "app",
      shareAmount: memberShares[index]!
    }))
  };
}

/**
 * Changes the group and resets the category, including when the group is cleared, since the
 * previous category was group-scoped. With `sharing` (new drafts) a group also turns sharing on
 * and suggests the equal split among its members.
 */
export function selectGroup(
  draft: TransactionDraft,
  group: Group | undefined,
  options: { currentUserId: string | undefined; sharing: boolean }
): TransactionDraft {
  const groupId = group?.id ?? "";
  const next = {
    ...draft,
    groupId,
    categoryId: groupId === draft.groupId ? draft.categoryId : ""
  };
  if (!group || !options.sharing || draft.type === "transfer") return next;
  return splitAmongGroup({ ...next, isShared: true }, group, options.currentUserId);
}

/** Changes the amount; with `sharing` and a group already split, the equal split is recomputed. */
export function changeAmount(
  draft: TransactionDraft,
  amount: string,
  options: { group: Group | undefined; currentUserId: string | undefined; sharing: boolean }
): TransactionDraft {
  const next = { ...draft, amount };
  if (options.sharing && options.group && draft.participants.length > 0) {
    return splitAmongGroup(next, options.group, options.currentUserId);
  }
  return next;
}

/** Turns sharing on or off; turning it off drops the title and participants. */
export function setShared(draft: TransactionDraft, isShared: boolean): TransactionDraft {
  return isShared ? { ...draft, isShared } : { ...draft, isShared, sharedTitle: "", participants: [] };
}

/** Splits the amount equally between the owner (slot 0, takes remainder units first) and the current participants in list order; fully paid (locked) shares keep their value. */
export function splitEqually(draft: TransactionDraft): TransactionDraft {
  const shares = allocateEvenly(draft.amount, draft.executionCurrency, draft.participants.length + 1);
  if (!isPositive(draft.amount, draft.executionCurrency) || draft.participants.length === 0) {
    return draft;
  }
  return {
    ...draft,
    participants: draft.participants.map((participant, index) =>
      isShareLocked(participant) ? participant : { ...participant, shareAmount: shares[index + 1]! }
    )
  };
}

/**
 * Adds any app user as a participant with an empty share (sharing is not limited to Group members).
 * A user who already has lines gets an additional allocation line only when all their lines have
 * payments (`canAddAllocation`); otherwise the draft is returned unchanged.
 */
export function addUserParticipant(draft: TransactionDraft, user: PublicUser): TransactionDraft {
  if (!canAddAllocation(draft.participants, user.id)) return draft;
  const participant: ParticipantDraft = {
    draftId: crypto.randomUUID(),
    userId: user.id,
    participantName: formatPublicUser(user),
    source: "app",
    shareAmount: ""
  };
  return { ...draft, participants: [...draft.participants, participant] };
}

/** Appends an additional allocation line for `line`'s user, allowed only under the `canAddAllocation` rule. */
export function addAllocationLine(draft: TransactionDraft, line: ParticipantDraft): TransactionDraft {
  if (!line.userId || !canAddAllocation(draft.participants, line.userId)) return draft;
  const participant: ParticipantDraft = {
    draftId: crypto.randomUUID(),
    userId: line.userId,
    participantName: line.participantName,
    source: "app",
    shareAmount: ""
  };
  return { ...draft, participants: [...draft.participants, participant] };
}

/** Adds a manual (non-app) participant with an empty share; a blank name is ignored. */
export function addManualParticipant(draft: TransactionDraft, name: string): TransactionDraft {
  const participantName = name.trim();
  if (!participantName) return draft;
  const participant: ParticipantDraft = {
    draftId: crypto.randomUUID(),
    participantName,
    source: "manual",
    shareAmount: ""
  };
  return { ...draft, participants: [...draft.participants, participant] };
}

/** Whether every share is what {@link splitEqually} would give. */
function isEqualSplit(draft: TransactionDraft) {
  if (draft.participants.length === 0 || !isPositive(draft.amount, draft.executionCurrency)) return false;
  return splitEqually(draft).participants.every((split, index) => {
    const share = draft.participants[index]!.shareAmount;
    return parseUnits(share, draft.executionCurrency) !== null && compare(share, split.shareAmount, draft.executionCurrency) === 0;
  });
}

/**
 * Applied to every edit so a share is never carried into another currency: when the currency of a shared draft
 * changes, shares are emptied, or recalculated (and then follow the amount) if they were split equally. Returning to
 * the currency of `saved` restores its stored shares. Fully settled shares are left for the server to refuse.
 */
export function resetSharesOnCurrencyChange(
  previous: TransactionDraft,
  next: TransactionDraft,
  saved: TransactionDraft | null
): TransactionDraft {
  if (next.executionCurrency === previous.executionCurrency) {
    return next.shareReset === "equal" && next.amount !== previous.amount ? splitEqually(next) : next;
  }
  if (!next.isShared || next.participants.length === 0) return next;
  const stored = saved?.participants.filter((participant) => participant.id) ?? [];
  if (stored.length > 0 && next.executionCurrency === saved!.executionCurrency) {
    return {
      ...next,
      shareReset: undefined,
      participants: next.participants.map((participant) => ({
        ...participant,
        shareAmount: stored.find((row) => row.id === participant.id)?.shareAmount ?? ""
      }))
    };
  }
  const equal = previous.shareReset === "equal" || isEqualSplit(previous);
  const emptied: TransactionDraft = {
    ...next,
    shareReset: equal ? "equal" : "custom",
    participants: next.participants.map((participant) =>
      isShareLocked(participant) ? participant : { ...participant, shareAmount: "" }
    )
  };
  return equal ? splitEqually(emptied) : emptied;
}

/** Sets one participant's share input. */
export function setParticipantShare(
  draft: TransactionDraft,
  draftId: string,
  shareAmount: string
): TransactionDraft {
  return {
    ...draft,
    // A typed share stops an equal split from following the amount.
    ...(draft.shareReset ? { shareReset: "custom" as const } : {}),
    participants: draft.participants.map((participant) =>
      participant.draftId === draftId ? { ...participant, shareAmount } : participant
    )
  };
}

/** Corrects what a manual participant actually paid; only an edited value is sent. */
export function setParticipantPaid(draft: TransactionDraft, draftId: string, paidAmount: string): TransactionDraft {
  return {
    ...draft,
    participants: draft.participants.map((participant) =>
      participant.draftId === draftId ? { ...participant, paidAmount, paidEdited: true } : participant
    )
  };
}

/** Removes one participant. */
export function removeParticipant(draft: TransactionDraft, draftId: string): TransactionDraft {
  return {
    ...draft,
    participants: draft.participants.filter((participant) => participant.draftId !== draftId)
  };
}
