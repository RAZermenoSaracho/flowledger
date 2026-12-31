import { isTradeType } from "@flowledger/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useIsMounted } from "../../hooks/useIsMounted";
import { ActionMenuItem } from "../../components/ActionMenu";
import { Card } from "../../components/Card";
import { FormView } from "../../components/FormView";
import { RecordPager } from "../../components/FormView/RecordPager";
import { removedRecordBackState } from "../../hooks/useKeepListFocus";
import { routes } from "../../constants/routes";
import { useAuth } from "../../hooks/useAuth";
import { listAccounts } from "../../services/accounts.client";
import { listCategories } from "../../services/categories.client";
import { listGroups } from "../../services/groups.client";
import {
  deleteTransaction as deleteTransactionRequest,
  getTransaction
} from "../../services/transactions.client";
import type { Transaction } from "../../types/transactions.types";
import { readRecordState } from "../../utils/recordPager";
import { discardState } from "../../utils/discardState";
import { formatMoney } from "../../utils/currency";
import { formatTransactionDate, formatTransactionTimeZone, transactionDateNowInputValue } from "../../utils/dateTime";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { ConsequenceList } from "../../components/ConsequenceList";
import { confirmationOf } from "../../utils/confirmation";
import { DeleteTransactionDialog } from "./components/DeleteTransactionDialog";
import { CrossCurrencyRecord } from "./components/CrossCurrencyRecord";
import { TransactionDetailsFields } from "./components/TransactionDetailsFields";
import { hasRelatedRecords, TransactionRelatedTab } from "./components/TransactionRelatedTab";
import { hasRelatedSettlements, TransactionSettlementsTab } from "./components/TransactionSettlementsTab";
import { TransactionSharingTab } from "./components/TransactionSharingTab";
import { useTransactionForm } from "./hooks/useTransactionForm";
import { draftFromTransaction, newTransactionDraft } from "./utils/transactionDraft";
import { TradeRecord } from "./components/TradeRecord";
import { transactionRecordPager } from "./utils/transactionRecordPager";
import { transactionBackTarget } from "./utils/transactionBackTarget";
import { parseTransactionPrefill } from "./utils/transactionPrefill";
import { reconcileCardEntry } from "./utils/creditCardEntry";
import { selectAccount } from "./utils/transactionDraftReducers";

function needsClassification(transaction: Transaction) {
  if (transaction.type === "transfer") {
    return !transaction.accountId || !transaction.transferToAccountId;
  }

  if (transaction.type === "income" && transaction.account?.type === "credit_card") {
    return false;
  }

  return !transaction.accountId || !transaction.categoryId;
}

/**
 * Transaction Form View. At `/transactions/:id` it edits a stored transaction in place; at
 * `/transactions/new` it edits an unsaved draft (optionally prefilled from query params) that
 * creates nothing until Save. A missing or foreign id shows the not-found state.
 */
export function TransactionDetailPage() {
  const { id } = useParams();
  const isNew = !id;
  const auth = useAuth();
  const navigate = useNavigate();
  const isMounted = useIsMounted();
  const location = useLocation();
  const backLink = transactionBackTarget(location.state?.from);
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();
  const [openedAt] = useState(transactionDateNowInputValue);

  const transactionQuery = useQuery({
    queryKey: ["transaction", id],
    enabled: !isNew,
    queryFn: async () => (await getTransaction(id!)).transaction
  });
  const accountsQuery = useQuery({
    queryKey: ["accounts"],
    queryFn: async () => (await listAccounts()).accounts
  });
  const categoriesQuery = useQuery({
    queryKey: ["categories"],
    queryFn: async () => (await listCategories()).categories
  });
  const groupsQuery = useQuery({
    queryKey: ["groups"],
    queryFn: async () => (await listGroups()).groups
  });
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const deleteTransaction = useMutation({
    mutationFn: ({ id, ...options }: { id: string; shares?: "cancel" | "keep"; confirm?: string }) =>
      deleteTransactionRequest(id, options),
    onSuccess: async (_, { id: transactionId }) => {
      for (const key of [
        "transactions",
        "accounts",
        "groups",
        "summary",
        "cashflow",
        "shared-expenses",
        "debts",
        "notifications"
      ]) {
        await queryClient.invalidateQueries({ queryKey: [key] });
      }
      if (!isMounted()) return;
      // A record opened from a list returns to it, restored.
      navigate(readRecordState(location.state) ? backLink.to : routes.transactions, {
        replace: true,
        state: discardState(location.pathname, removedRecordBackState(transactionId, location.state))
      });
    }
  });

  const transaction = transactionQuery.data ?? null;
  const accounts = useMemo(() => accountsQuery.data ?? [], [accountsQuery.data]);
  const accountsReady = !accountsQuery.isLoading;
  const defaultCurrency = auth.user?.preferredCurrency || "USD";
  const prefillKey = useMemo(() => {
    const params = new URLSearchParams(searchParams);
    params.delete("tab");
    return params.toString();
  }, [searchParams]);

  const initial = useMemo(() => {
    if (transaction) return draftFromTransaction(transaction);
    if (!isNew || !accountsReady || auth.isInitializing) return null;
    return newTransactionDraft(defaultCurrency, openedAt);
  }, [transaction, isNew, accountsReady, auth.isInitializing, defaultCurrency, openedAt]);

  const prefilled = useMemo(() => {
    if (!initial || transaction) return null;
    const prefill = parseTransactionPrefill(new URLSearchParams(prefillKey));
    const draft = { ...initial, ...prefill };
    return reconcileCardEntry(
      prefill.accountId && !prefill.executionCurrency
        ? selectAccount(draft, prefill.accountId, accounts)
        : draft,
      accounts
    );
  }, [initial, transaction, prefillKey, accounts]);

  const draft = useTransactionForm({ initial, original: transaction, accounts, preferredCurrency: auth.user?.preferredCurrency });

  const appliedPrefillKey = useRef<string | null>(null);
  const applyPrefill = draft.update;
  useEffect(() => {
    if (!prefilled || appliedPrefillKey.current === prefillKey) return;
    appliedPrefillKey.current = prefillKey;
    applyPrefill(() => prefilled);
  }, [prefilled, prefillKey, applyPrefill]);
  const recordPager = id ? transactionRecordPager(id) : undefined;
  /** Stays open only to ask about consequences; any other outcome closes the dialog. */
  function removeTransaction(id: string, shares?: "keep") {
    deleteTransaction.mutate(
      { id, shares, confirm: confirmationOf(deleteTransaction.error)?.confirm },
      { onSettled: (_data, error) => setConfirmingDelete(Boolean(confirmationOf(error))) }
    );
  }
  if (!isNew && transactionQuery.isError) {
    return (
      <Card>
        <h1 className="text-xl font-semibold">Transaction not found</h1>
        <Link to={routes.transactions} className="text-pine underline">
          Back to transactions
        </Link>
        <RecordPager config={recordPager} />
      </Card>
    );
  }
  if (!initial) {
    return <Card>Loading transaction...</Card>;
  }
  if (transaction && isTradeType(transaction.type)) {
    return <TradeRecord transaction={transaction} backLink={backLink} recordPager={recordPager} />;
  }

  const selectedGroup = (groupsQuery.data ?? []).find((group) => group.id === draft.values.groupId);
  const tabs = [
    {
      id: "details",
      label: "Details",
      content: (
        <TransactionDetailsFields
          draft={draft}
          isNew={isNew}
          transaction={transaction}
          accounts={accounts}
          categories={categoriesQuery.data ?? []}
          groups={groupsQuery.data ?? []}
          currentUserId={auth.user?.id}
          preferredCurrency={auth.user?.preferredCurrency}
        />
      )
    },
    {
      id: "sharing",
      label: "Sharing",
      content: (
        <TransactionSharingTab
          draft={draft}
          transaction={transaction}
          group={selectedGroup}
          currentUserId={auth.user?.id}
        />
      )
    },
    ...(transaction && hasRelatedRecords(transaction)
      ? [{ id: "related", label: "Related transactions", content: <TransactionRelatedTab transaction={transaction} /> }]
      : []),
    ...(transaction && hasRelatedSettlements(transaction)
      ? [{ id: "settlements", label: "Related settlements", content: <TransactionSettlementsTab transaction={transaction} /> }]
      : [])
  ];

  return (
    <>
      <Card>
        <FormView
          title={transaction ? transaction.name : "New transaction"}
          subtitle={
            transaction
              ? `${formatMoney(transaction.amount, transaction.executionCurrency)} · ${formatTransactionDate(transaction)} ${formatTransactionTimeZone(transaction.date)}`
              : undefined
          }
          draft={draft}
          tabs={tabs}
          backLink={backLink}
          isNew={isNew}
          recordPager={recordPager}
          actions={
            transaction ? (
              <ActionMenuItem
                variant="danger"
                disabled={deleteTransaction.isPending}
                onClick={() => setConfirmingDelete(true)}
              >
                Delete
              </ActionMenuItem>
            ) : undefined
          }
          headerExtra={
            transaction ? (
              <>
                {deleteTransaction.error && !confirmationOf(deleteTransaction.error) ? (
                  <p role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-sm font-semibold text-red-800 dark:border-red-700 dark:bg-red-950/30 dark:text-red-200">
                    {deleteTransaction.error.message}
                  </p>
                ) : null}
                <CrossCurrencyRecord transaction={transaction} />
                {needsClassification(transaction) ? (
                  <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm font-semibold text-amber-800 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-200">
                    {transaction.type === "transfer"
                      ? "Pending classification: add from and to accounts."
                      : "Pending classification: add a category and account."}
                  </p>
                ) : null}
              </>
            ) : null
          }
        />
      </Card>
      {draft.confirmation ? (
        <ConfirmDialog
          title="Save this correction?"
          body={
            <>
              <p>Other people are affected. Payments already made are never changed.</p>
              <ConsequenceList consequences={draft.confirmation.consequences} />
            </>
          }
          confirmLabel="Save correction"
          focusCancel
          pending={draft.isSaving}
          onCancel={draft.dismissConfirmation}
          onConfirm={() => void draft.confirmChanges()}
        />
      ) : null}
      {confirmingDelete && transaction ? (
        <DeleteTransactionDialog
          pending={deleteTransaction.isPending}
          confirmation={confirmationOf(deleteTransaction.error)}
          onCancel={() => {
            setConfirmingDelete(false);
            deleteTransaction.reset();
          }}
          onKeep={() => removeTransaction(transaction.id, "keep")}
          onConfirm={() => removeTransaction(transaction.id)}
        />
      ) : null}
    </>
  );
}
