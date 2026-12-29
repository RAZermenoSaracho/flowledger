import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "../../../components/Button";
import {
  EditableField,
  editableControlClassName
} from "../../../components/EditableField";
import { RelatedList } from "../../../components/RelatedList";
import type { FormDraft } from "../../../types/common.types";
import type { Group } from "../../../types/groups.types";
import type { Transaction } from "../../../types/transactions.types";
import { searchUsers } from "../../../services/users.client";
import { formatMoney } from "../../../utils/currency";
import { formatEnumLabel } from "../../../utils/enumLabels";
import { compare, isNonZero, parseUnits, subtract } from "../../../utils/money";
import type {
  ParticipantDraft,
  TransactionDraft
} from "../types/transactions.types";
import {
  canAddAllocation,
  canRemoveParticipant,
  isShareLocked,
  sumParticipantShares
} from "../utils/transactionDraft";
import {
  addAllocationLine,
  addManualParticipant,
  addUserParticipant,
  removeParticipant,
  setParticipantShare,
  setShared,
  splitAmongGroup,
  splitEqually
} from "../utils/transactionDraftReducers";
import { formatPublicUser } from "../../../utils/publicUser";

const mutedClassName = "text-sm text-slate-500 dark:text-slate-400";

/** Consent label of a participant row: manual rows are always accepted, unsaved app rows are invited on Save. */
function responseLabel(participant: ParticipantDraft) {
  if (participant.source === "manual") return "Accepted";
  return participant.acceptance
    ? formatEnumLabel(participant.acceptance)
    : "Invited on save";
}

/**
 * Sharing tab of the Transaction Form View, for new and existing transactions alike. It edits the
 * sharing state of the draft: shared toggle, title, participants (any app user found by username,
 * or a manual name), editable shares, an equal-split helper and allocated/owner/unallocated
 * totals; nothing is sent until Save, which carries it with the other fields. For an existing
 * transaction (`transaction` set) rows also show what was paid and the participant's response;
 * a fully paid share is locked, a participant with a payment cannot be removed, and sharing
 * cannot be turned off while anyone has paid.
 */
export function TransactionSharingTab({
  draft,
  transaction,
  group,
  currentUserId
}: {
  draft: FormDraft<TransactionDraft>;
  transaction: Transaction | null;
  group: Group | undefined;
  currentUserId?: string;
}) {
  const [userSearch, setUserSearch] = useState("");
  const [manualName, setManualName] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const { values } = draft;
  const search = userSearch.trim();
  const usersQuery = useQuery({
    queryKey: ["users", "search", search],
    enabled: values.isShared && search.length >= 3,
    queryFn: async () => (await searchUsers(search)).users
  });

  if (values.type === "transfer") {
    return (
      <p className={mutedClassName}>
        Transfers move money between your own accounts, so they cannot be shared
        or split.
      </p>
    );
  }

  const currency = values.executionCurrency;
  const amount = parseUnits(values.amount, currency) === null ? "0" : values.amount.trim();
  const allocated = sumParticipantShares(values.participants, currency);
  const overAllocated = compare(allocated, amount, currency) > 0;
  const ownerShare = overAllocated ? "0" : subtract(amount, allocated, currency);
  const unallocated = overAllocated ? subtract(amount, allocated, currency) : "0";
  const money = (value: string) => formatMoney(value, currency);
  const eligibleUsers = usersQuery.data ?? [];
  const hasPayments = values.participants.some(
    (participant) => isNonZero(participant.paidAmount)
  );
  const unshareLocked =
    Boolean(transaction?.sharedExpense) && values.isShared && hasPayments;
  const participantsError = draft.fieldErrors.participants;

  return (
    <div className="grid gap-4">
      <label className="flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
        <input
          type="checkbox"
          className="h-4 w-4 accent-pine"
          checked={values.isShared}
          disabled={unshareLocked}
          aria-describedby={unshareLocked ? "unshare-locked" : undefined}
          onChange={(event) =>
            draft.update((current) => setShared(current, event.target.checked))
          }
        />
        Shared transaction
      </label>
      {unshareLocked ? (
        <p id="unshare-locked" className={mutedClassName}>
          Sharing cannot be turned off while a participant has paid. Settle or
          reverse the payments first.
        </p>
      ) : null}
      {values.isShared ? (
        <>
          {values.shareReset ? (
            <p role="status" className={mutedClassName}>
              The currency changed, so shares are now in {currency}. Equal shares were recalculated from the total; other
              amounts must be entered again.
            </p>
          ) : null}
          <EditableField label="Shared transaction title">
            <input
              className={editableControlClassName}
              value={values.sharedTitle}
              placeholder={values.name || "Shared transaction"}
              onChange={(event) =>
                draft.setField("sharedTitle", event.target.value)
              }
            />
          </EditableField>
          {group && !transaction ? (
            <div className="flex flex-col justify-between gap-2 rounded-md bg-slate-50 p-3 text-sm sm:flex-row sm:items-center dark:bg-slate-950">
              <p className="text-slate-600 dark:text-slate-300">
                Suggested split from {group.name}: equal share across{" "}
                {group.members.length} members.
              </p>
              <Button
                type="button"
                variant="secondary"
                className="w-full sm:w-auto"
                onClick={() =>
                  draft.update((current) =>
                    splitAmongGroup(current, group, currentUserId)
                  )
                }
              >
                Reset split
              </Button>
            </div>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <EditableField label="Find app user">
              <input
                className={editableControlClassName}
                value={userSearch}
                placeholder="Search by username or nickname"
                onChange={(event) => setUserSearch(event.target.value)}
              />
            </EditableField>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <EditableField label="Manual participant">
                <input
                  className={editableControlClassName}
                  value={manualName}
                  placeholder="Name"
                  onChange={(event) => setManualName(event.target.value)}
                />
              </EditableField>
              <Button
                type="button"
                variant="secondary"
                className="w-full sm:w-auto"
                onClick={() => {
                  draft.update((current) =>
                    addManualParticipant(current, manualName)
                  );
                  setManualName("");
                }}
              >
                Add
              </Button>
            </div>
          </div>
          {notice ? (
            <p role="status" className={mutedClassName}>
              {notice}
            </p>
          ) : null}
          {search.length > 0 && search.length < 3 ? (
            <p className={mutedClassName}>
              Type at least 3 characters to search.
            </p>
          ) : null}
          {search.length >= 3 ? (
            <div className="grid gap-2">
              {usersQuery.isFetching ? (
                <p className={mutedClassName}>Searching app users...</p>
              ) : eligibleUsers.length > 0 ? (
                eligibleUsers.map((user) => (
                  <div
                    key={user.id}
                    className="flex flex-col justify-between gap-2 rounded-md border border-slate-200 p-2 text-sm sm:flex-row sm:items-center dark:border-slate-800"
                  >
                    <div>
                      <p className="font-medium">{formatPublicUser(user)}</p>
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      className="w-full sm:w-auto"
                      onClick={() => {
                        if (canAddAllocation(values.participants, user.id)) {
                          draft.update((current) =>
                            addUserParticipant(current, user)
                          );
                          setNotice(null);
                        } else {
                          setNotice(
                            `${formatPublicUser(user)} is already a participant. Edit their share, or add an additional allocation once they have paid.`
                          );
                        }
                        setUserSearch("");
                      }}
                    >
                      Add app user
                    </Button>
                  </div>
                ))
              ) : (
                <p className={mutedClassName}>No eligible app users found.</p>
              )}
            </div>
          ) : null}
          <RelatedList<ParticipantDraft>
            title="Participants"
            rows={values.participants}
            rowKey={(participant) => participant.draftId}
            emptyText="Add an app user or manual participant to create a shared transaction split."
            canRemove={canRemoveParticipant}
            onRemove={(participant) =>
              draft.update((current) =>
                removeParticipant(current, participant.draftId)
              )
            }
            columns={[
              {
                key: "name",
                header: "Participant",
                cell: (participant) => {
                  const lines = values.participants.filter(
                    (other) =>
                      participant.userId && other.userId === participant.userId
                  );
                  const lineNumber = lines.indexOf(participant) + 1;
                  const canAdd =
                    Boolean(participant.id) &&
                    Boolean(participant.userId) &&
                    isNonZero(participant.paidAmount) &&
                    canAddAllocation(
                      values.participants,
                      participant.userId as string
                    );
                  return (
                    <div>
                      <p className="font-semibold">
                        {participant.participantName}
                      </p>
                      <p className={mutedClassName}>
                        {participant.source === "app"
                          ? lineNumber > 1
                            ? "Additional allocation"
                            : "App user"
                          : "Manual participant"}
                      </p>
                      {canAdd ? (
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() =>
                            draft.update((current) =>
                              addAllocationLine(current, participant)
                            )
                          }
                        >
                          Add allocation
                        </Button>
                      ) : null}
                    </div>
                  );
                }
              },
              {
                key: "share",
                header: "Share",
                align: "right",
                cell: (participant) => {
                  const index = values.participants.indexOf(participant);
                  const settled = isShareLocked(participant);
                  const hasPaid = isNonZero(participant.paidAmount);
                  const original =
                    transaction?.sharedExpense?.participants.find(
                      (stored) => stored.id === participant.id
                    );
                  return (
                    <>
                      <EditableField
                        label="Share"
                        hideLabel
                        error={
                          draft.fieldErrors[`participants.${index}.shareAmount`]
                        }
                      >
                        <input
                          className={editableControlClassName}
                          type="number"
                          step="any"
                          min={hasPaid ? participant.paidAmount : undefined}
                          max={
                            hasPaid && original
                              ? original.shareAmount
                              : undefined
                          }
                          disabled={settled}
                          value={participant.shareAmount}
                          onChange={(event) =>
                            draft.update((current) =>
                              setParticipantShare(
                                current,
                                participant.draftId,
                                event.target.value
                              )
                            )
                          }
                        />
                      </EditableField>
                      {settled ? (
                        <span className={`block ${mutedClassName}`}>
                          Fully settled — add an additional allocation to change
                          the amount.
                        </span>
                      ) : hasPaid ? (
                        <span className={`block ${mutedClassName}`}>
                          Can be lowered to the paid amount, not increased.
                        </span>
                      ) : null}
                    </>
                  );
                }
              },
              ...(transaction
                ? [
                    {
                      key: "paid",
                      header: "Paid",
                      align: "right" as const,
                      cell: (participant: ParticipantDraft) =>
                        participant.id
                          ? formatMoney(
                              participant.paidAmount ?? "0",
                              values.executionCurrency
                            )
                          : "-"
                    },
                    {
                      key: "response",
                      header: "Response",
                      cell: (participant: ParticipantDraft) => (
                        <span>
                          {responseLabel(participant)}
                          {isShareLocked(participant) ? (
                            <span className="mt-1 block w-fit rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold dark:bg-slate-800">
                              Settled
                            </span>
                          ) : null}
                        </span>
                      )
                    }
                  ]
                : [])
            ]}
            footer={
              <div className="grid gap-1 text-sm">
                <Button
                  type="button"
                  variant="secondary"
                  className="w-full sm:w-auto sm:justify-self-start"
                  onClick={() => draft.update(splitEqually)}
                >
                  Split equally
                </Button>
                <p className={mutedClassName}>Allocated: {money(allocated)}</p>
                <p className={mutedClassName}>
                  Owner share: {money(ownerShare)}
                </p>
                <p className={mutedClassName}>
                  Unallocated: {money(unallocated)}
                </p>
              </div>
            }
          />
          {participantsError ? (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">
              {participantsError}
            </p>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
