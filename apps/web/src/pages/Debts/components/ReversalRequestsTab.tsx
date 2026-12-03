import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ListView } from "../../../components/ListView";
import { SearchBar, type SearchBarQuery } from "../../../components/SearchBar";
import { Tabs } from "../../../components/Tabs";
import type {
  ProjectedReversal,
  SettlementRequest
} from "../../../types/debts.types";
import { matchesWhere } from "../../../utils/searchDomain";
import type { ReversalFeedback } from "../types/debts.types";
import {
  REVERSAL_DEFAULT_SEARCH_FIELD,
  reversalSearchFields,
  toReversalSearchRow
} from "../utils/debtSearchFields";
import { ReversalRequestCard } from "./ReversalRequestCard";

/**
 * Tab listing open reversal requests (never settlement requests) as two sub-tabs, "Requests by me" (`byMe`) and
 * "Awaiting my approval" (`forMe`). The selection lives in the `reversalSub` URL param; when absent or invalid, the
 * sub-tab holding the highlighted reversal opens, else `forMe` when anything awaits approval, else `byMe`.
 * `settlements` supplies each reversal's own settlement row (for the viewer's linked transaction).
 */
export function ReversalRequestsTab({
  reversals,
  settlements,
  highlightedReversalId,
  onFeedback,
  isLoading,
  error
}: {
  reversals: ProjectedReversal[];
  settlements: SettlementRequest[];
  highlightedReversalId?: string | null;
  onFeedback: (feedback: ReversalFeedback) => void;
  isLoading?: boolean;
  error?: string | null;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [byMeQuery, setByMeQuery] = useState<SearchBarQuery>({});
  const [forMeQuery, setForMeQuery] = useState<SearchBarQuery>({});
  const byMe = useMemo(
    () => reversals.filter((reversal) => reversal.iRequested),
    [reversals]
  );
  const forMe = useMemo(
    () => reversals.filter((reversal) => !reversal.iRequested),
    [reversals]
  );
  const visibleByMe = byMe.filter((reversal) =>
    matchesWhere(toReversalSearchRow(reversal), byMeQuery.where)
  );
  const visibleForMe = forMe.filter((reversal) =>
    matchesWhere(toReversalSearchRow(reversal), forMeQuery.where)
  );
  const subParam = searchParams.get("reversalSub");
  const activeId =
    subParam === "byMe" || subParam === "forMe"
      ? subParam
      : byMe.some((reversal) => reversal.id === highlightedReversalId)
        ? "byMe"
        : forMe.length > 0
          ? "forMe"
          : "byMe";

  function selectTab(id: string) {
    setByMeQuery({});
    setForMeQuery({});
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.set("reversalSub", id);
        return next;
      },
      { replace: true }
    );
  }

  function list(
    variant: "byMe" | "forMe",
    all: ProjectedReversal[],
    visible: ProjectedReversal[],
    onQueryChange: (query: SearchBarQuery) => void
  ) {
    return (
      <ListView
        // Distinct keys remount the SearchBar so it re-emits its empty query for the newly shown list.
        key={variant}
        title={variant === "byMe" ? "Requests by me" : "Awaiting my approval"}
        subtitle={
          variant === "byMe"
            ? "Reversals you asked for."
            : "Reversals waiting on you."
        }
        toolbar={
          <SearchBar
            fields={reversalSearchFields}
            defaultSearchField={REVERSAL_DEFAULT_SEARCH_FIELD}
            placeholder={
              variant === "byMe"
                ? "Search reversals by me"
                : "Search reversals to approve"
            }
            onQueryChange={onQueryChange}
          />
        }
        items={visible}
        isLoading={isLoading}
        error={error}
        total={all.length}
        rowKey={(reversal) => reversal.id}
        emptyText={
          all.length === 0
            ? variant === "byMe"
              ? "No outgoing reversal requests. Request one from an approved settlement in Settled History or an outstanding balance."
              : "No reversal requests to review."
            : "No reversal requests match your search."
        }
        renderItem={(reversal) => (
          <ReversalRequestCard
            reversal={reversal}
            variant={variant}
            request={settlements.find(
              (settlement) => settlement.id === reversal.settlementRequestId
            )}
            isHighlighted={highlightedReversalId === reversal.id}
            onFeedback={onFeedback}
          />
        )}
      />
    );
  }

  return (
    <Tabs
      label="Reversal requests"
      variant="buttons"
      idPrefix="reversal-requests-"
      activeId={activeId}
      onSelect={selectTab}
      tabs={[
        {
          id: "byMe",
          label: "Requests by me",
          badge: byMe.length,
          content: list("byMe", byMe, visibleByMe, setByMeQuery)
        },
        {
          id: "forMe",
          label: "Awaiting my approval",
          badge: forMe.length,
          content: list("forMe", forMe, visibleForMe, setForMeQuery)
        }
      ]}
    />
  );
}
