import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { formatMoney } from "../../utils/currency";
import { formatEnumLabel } from "../../utils/enumLabels";
import { HighlightMissingNotice } from "../../components/HighlightMissingNotice";
import type { SearchBarQuery } from "../../components/SearchBar";
import { Tabs } from "../../components/Tabs";
import { routes } from "../../constants/routes";
import { useAuth } from "../../hooks/useAuth";
import { useListView, useRememberListView } from "../../hooks/useListView";
import { useScrollToHighlight } from "../../hooks/useScrollToHighlight";
import { SharedExpensesPage } from "../SharedExpenses/SharedExpensesPage";
import { matchesWhere } from "../../utils/searchDomain";
import { AwaitingAcceptanceTab } from "./components/AwaitingAcceptanceTab";
import { BalancesTab } from "./components/BalancesTab";
import { ReversalFeedbackBanner } from "./components/ReversalFeedbackBanner";
import { ReversalRequestsTab } from "./components/ReversalRequestsTab";
import { SettlementRequestsTab } from "./components/SettlementRequestsTab";
import { SettledDebtsTab } from "./components/SettledDebtsTab";
import { useDebtsData } from "./hooks/useDebtsData";
import { useReversalFeedback } from "./hooks/useReversalFeedback";
import type { DebtsTab } from "./types/debts.types";
import { otherParty } from "./utils/debtDisplay";
import { isHighlightAbsent } from "./utils/highlightPresence";
import {
  toBalanceSearchRow,
  toSettledDebtSearchRow,
  toSettlementRequestSearchRow
} from "./utils/debtSearchFields";

const debtsTabs: { id: DebtsTab; label: string }[] = [
  { id: "awaiting", label: "Share Invitations" },
  { id: "balances", label: "Outstanding Balances" },
  { id: "settlementRequests", label: "Settlement Requests" },
  { id: "reversalRequests", label: "Reversal Requests" },
  { id: "settled", label: "Settled History" },
  { id: "sharedExpenses", label: "Shared Expenses" }
];

const DEBTS_LOAD_ERROR = "Could not load debts.";

function isDebtsTab(value: string | null): value is DebtsTab {
  return debtsTabs.some((tab) => tab.id === value);
}

/**
 * Debts page: tabs ordered by the settlement lifecycle (invitations, balances, settlement requests, reversal requests,
 * history, shared expenses). Settlement and reversal workflows never share a tab. The latest reversal decision outcome
 * is held here and shown above the tabs, so it outlives the decided card and tab switches. The legacy `?tab=pending`
 * URL redirects to Settlement Requests (or Reversal Requests when it carries a `reversalId`).
 */
export function DebtsPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const summaryCurrency = auth.user?.preferredCurrency || "USD";
  const [searchParams, setSearchParams] = useSearchParams();
  const highlightedDebtId = searchParams.get("debtId");
  const highlightedSettlementId = searchParams.get("settlementId");
  const highlightedSharedExpenseId = searchParams.get("sharedExpenseId");
  const highlightedReversalId = searchParams.get("reversalId");
  const requestedTab = searchParams.get("tab");
  const reversalFeedback = useReversalFeedback();
  const contentRef = useRef<HTMLDivElement>(null);
  // The URL's `tab` param is the single source of truth for which tab is
  // active — both the desktop tab bar and the mobile drawer's subpage links
  // write to it (see `setActiveTab` below), so switching tabs from either
  // place is always reflected here reactively. "balances" is just the
  // natural fallback when the param is absent/invalid, not a special case.
  const activeTab: DebtsTab = isDebtsTab(requestedTab)
    ? requestedTab
    : "balances";

  useEffect(() => {
    if (requestedTab !== "pending") return;
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        const legacySub = next.get("pending");
        next.delete("pending");
        const reversal = Boolean(next.get("reversalId"));
        next.set("tab", reversal ? "reversalRequests" : "settlementRequests");
        if (legacySub === "byMe" || legacySub === "forMe")
          next.set(reversal ? "reversalSub" : "settlementSub", legacySub);
        return next;
      },
      { replace: true }
    );
  }, [requestedTab, setSearchParams]);

  function setActiveTab(tab: DebtsTab) {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.set("tab", tab);
      return next;
    });
  }

  const balanceView = useListView("balances");
  const balanceQuery = balanceView.query;
  useRememberListView("balances", { query: balanceQuery });
  const [pendingFromMeQuery, setPendingFromMeQuery] = useState<SearchBarQuery>(
    {}
  );
  const [pendingForMeQuery, setPendingForMeQuery] = useState<SearchBarQuery>(
    {}
  );
  const [settledQuery, setSettledQuery] = useState<SearchBarQuery>({});

  const { debtsQuery, accounts, workflow } = useDebtsData();

  const debts = debtsQuery.data;
  const listState = {
    isLoading: debtsQuery.isLoading,
    error: debtsQuery.isError ? DEBTS_LOAD_ERROR : null
  };

  const balances = useMemo(() => debts?.balances ?? [], [debts?.balances]);
  const visibleBalances = useMemo(
    () =>
      balances.filter((balance) =>
        matchesWhere(toBalanceSearchRow(balance), balanceQuery.where)
      ),
    [balanceQuery.where, balances]
  );
  const pendingForMe = useMemo(
    () =>
      (debts?.pendingSettlementRequests ?? []).filter(
        (request) => request.creditorUserId === auth.user?.id
      ),
    [auth.user?.id, debts?.pendingSettlementRequests]
  );
  const pendingFromMe = useMemo(
    () =>
      (debts?.pendingSettlementRequests ?? []).filter(
        (request) => request.debtorUserId === auth.user?.id
      ),
    [auth.user?.id, debts?.pendingSettlementRequests]
  );
  const visiblePendingForMe = useMemo(
    () =>
      pendingForMe.filter((request) =>
        matchesWhere(
          toSettlementRequestSearchRow(request),
          pendingForMeQuery.where
        )
      ),
    [pendingForMe, pendingForMeQuery.where]
  );
  const visiblePendingFromMe = useMemo(
    () =>
      pendingFromMe.filter((request) =>
        matchesWhere(
          toSettlementRequestSearchRow(request),
          pendingFromMeQuery.where
        )
      ),
    [pendingFromMe, pendingFromMeQuery.where]
  );
  const visibleSettledDebts = useMemo(
    () =>
      (debts?.settledDebts ?? []).filter((debt) =>
        matchesWhere(
          toSettledDebtSearchRow(debt, auth.user?.id),
          settledQuery.where
        )
      ),
    [auth.user?.id, debts?.settledDebts, settledQuery.where]
  );

  useEffect(() => {
    // An explicit, valid `tab` param always wins — this effect only
    // auto-resolves which tab to jump to when the URL doesn't already say.
    if (isDebtsTab(requestedTab)) return;

    if (requestedTab === "pending") return;
    if (highlightedReversalId) {
      setActiveTab("reversalRequests");
      return;
    }
    if (highlightedSettlementId) {
      setActiveTab("settlementRequests");
      return;
    }
    if (!highlightedDebtId || !debts) return;

    const highlightedDebt = [...debts.iOwe, ...debts.owedToMe].find(
      (debt) => debt.id === highlightedDebtId
    );
    if (highlightedDebt) {
      const key = otherParty(highlightedDebt, auth.user?.id).key;
      navigate(
        `${routes.debts}/balances/${encodeURIComponent(key)}?debtId=${encodeURIComponent(highlightedDebtId)}`,
        { replace: true }
      );
    } else if (
      debts.settledDebts.some((debt) => debt.id === highlightedDebtId)
    ) {
      setActiveTab("settled");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    auth.user?.id,
    debts,
    highlightedDebtId,
    highlightedReversalId,
    highlightedSettlementId,
    requestedTab
  ]);

  useScrollToHighlight(
    highlightedReversalId
      ? `reversal-${highlightedReversalId}`
      : highlightedSettlementId
        ? `settlement-${highlightedSettlementId}`
        : highlightedDebtId
          ? `debt-${highlightedDebtId}`
          : null,
    debtsQuery.isLoading,
    activeTab
  );
  const isHighlightMissing =
    !debtsQuery.isFetching &&
    isHighlightAbsent(debts, {
      debtId: highlightedDebtId,
      settlementId: highlightedSettlementId,
      reversalId: highlightedReversalId,
      sharedExpenseId: activeTab === "awaiting" ? highlightedSharedExpenseId : null
    });

  // A "Settlement requested" notification can outlive its request, which is then in no pending list.
  const resolvedHighlight = highlightedSettlementId
    ? [...(debts?.iOwe ?? []), ...(debts?.owedToMe ?? []), ...(debts?.settledDebts ?? [])]
        .flatMap((debt) => (debt.settlementRequests ?? []).map((request) => ({ debt, request })))
        .find(({ request }) => request.id === highlightedSettlementId && request.status !== "pending")
    : undefined;

  const reversalSettlements = useMemo(() => {
    const all = [
      ...(debts?.approvedSettlementRequests ?? []),
      ...[
        ...(debts?.iOwe ?? []),
        ...(debts?.owedToMe ?? []),
        ...(debts?.settledDebts ?? [])
      ].flatMap((debt) => debt.settlementRequests ?? [])
    ];
    return [...new Map(all.map((request) => [request.id, request])).values()];
  }, [debts]);

  const tabContent: Record<DebtsTab, ReactNode> = {
    balances: (
      <BalancesTab
        balances={balances}
        visibleBalances={visibleBalances}
        onBalanceQueryChange={balanceView.setQuery}
        searchProps={balanceView.searchProps}
        summaryCurrency={summaryCurrency}
        {...listState}
      />
    ),
    settlementRequests: (
      <SettlementRequestsTab
        pendingFromMe={pendingFromMe}
        pendingForMe={pendingForMe}
        visiblePendingFromMe={visiblePendingFromMe}
        visiblePendingForMe={visiblePendingForMe}
        onPendingFromMeQueryChange={setPendingFromMeQuery}
        onPendingForMeQueryChange={setPendingForMeQuery}
        highlightedSettlementId={highlightedSettlementId}
        approvalSelection={workflow.approvalSelection}
        accounts={accounts}
        isActing={workflow.isActing}
        approvalError={
          workflow.approveSettlement.error &&
          workflow.approveSettlement.variables
            ? {
                settlementId: workflow.approveSettlement.variables.settlementId,
                message: workflow.approveSettlement.error.message
              }
            : null
        }
        batchApprovalFailures={(
          workflow.approveBatchSettlements.data ?? []
        ).flatMap((result) =>
          result.status === "failed"
            ? [
                {
                  settlementRequestId: result.settlementRequestId,
                  message: result.error
                }
              ]
            : []
        )}
        approvalDraftFor={workflow.approvalDraftFor}
        onApprovalDraftChange={workflow.updateApprovalDraft}
        incomeCategoryOptionsFor={workflow.incomeCategoryOptionsFor}
        expenseOffsetCategoryOptionsFor={
          workflow.expenseOffsetCategoryOptionsFor
        }
        onApproveSettlement={(event, request) => {
          event.preventDefault();
          workflow.approveSettlement.mutate({
            settlementId: request.id,
            draft: workflow.approvalDraftFor(request)
          });
        }}
        onRejectSettlement={(settlementId) =>
          workflow.rejectSettlement.mutate(settlementId)
        }
        onSubmitBatchApproval={workflow.submitBatchApproval}
        {...listState}
      />
    ),
    reversalRequests: (
      <ReversalRequestsTab
        reversals={debts?.reversalRequests ?? []}
        settlements={reversalSettlements}
        highlightedReversalId={highlightedReversalId}
        onFeedback={reversalFeedback.show}
        {...listState}
      />
    ),
    settled: (
      <SettledDebtsTab
        settledDebts={debts?.settledDebts ?? []}
        visibleSettledDebts={visibleSettledDebts}
        onSettledQueryChange={setSettledQuery}
        viewerUserId={auth.user?.id}
        reversedDebts={debts?.reversedSettlementDebts ?? []}
        highlightedDebtId={highlightedDebtId}
        highlightedSettlementId={highlightedSettlementId}
        {...listState}
      />
    ),
    awaiting: (
      <AwaitingAcceptanceTab
        awaiting={debts?.awaitingAcceptance ?? []}
        rejected={debts?.rejectedShares ?? []}
        viewerUserId={auth.user?.id}
        highlightedSharedExpenseId={highlightedSharedExpenseId}
        {...listState}
      />
    ),
    sharedExpenses: <SharedExpensesPage />
  };

  const tabBadges: Partial<Record<DebtsTab, number>> = {
    awaiting: debts?.awaitingAcceptance?.length,
    settlementRequests: debts?.pendingSettlementRequests.length,
    reversalRequests: debts?.reversalRequests?.length
  };

  return (
    <div className="grid gap-6">
      <HighlightMissingNotice show={isHighlightMissing} />
      {activeTab === "settlementRequests" && resolvedHighlight ? (
        <p role="status" className="break-words rounded-md border border-slate-300 p-3 text-sm dark:border-slate-700">
          The {formatMoney(resolvedHighlight.request.amount, resolvedHighlight.debt.currency)} settlement request for{" "}
          {resolvedHighlight.debt.sharedExpense.title} is no longer pending. Status:{" "}
          {formatEnumLabel(resolvedHighlight.request.status)}.
        </p>
      ) : null}
      <ReversalFeedbackBanner
        feedback={reversalFeedback.feedback}
        onDismiss={() => {
          reversalFeedback.dismiss();
          contentRef.current?.focus();
        }}
      />
      <div ref={contentRef} tabIndex={-1} className="min-w-0 outline-none">
        <Tabs
          label="Debt views"
          variant="buttons"
          desktopOnly
          idPrefix="debts-"
          activeId={activeTab}
          onSelect={(id) => setActiveTab(id as DebtsTab)}
          tabs={debtsTabs.map((tab) => ({
            ...tab,
            badge: tabBadges[tab.id],
            content: tabContent[tab.id]
          }))}
        />
      </div>
    </div>
  );
}
