import { ListView } from "../../../components/ListView";
import { SearchBar, type SearchBarQuery } from "../../../components/SearchBar";
import type { Debt } from "../../../types/debts.types";
import {
  SETTLED_DEBT_DEFAULT_SEARCH_FIELD,
  settledDebtSearchFields
} from "../utils/debtSearchFields";
import { DebtSummaryCard } from "./DebtSummaryCard";
import { ReversedSettlementCard } from "./ReversedSettlementCard";

/**
 * Tab listing fully settled debts, followed by a "Reversed settlements" section for debts whose settlement was
 * reversed (they are outstanding again, so they cannot appear among the settled ones). The section is hidden when empty.
 */
export function SettledDebtsTab({
  settledDebts,
  visibleSettledDebts,
  reversedDebts = [],
  onSettledQueryChange,
  viewerUserId,
  highlightedDebtId,
  highlightedSettlementId,
  isLoading,
  error
}: {
  settledDebts: Debt[];
  visibleSettledDebts: Debt[];
  reversedDebts?: Debt[];
  onSettledQueryChange: (query: SearchBarQuery) => void;
  viewerUserId?: string;
  highlightedDebtId?: string | null;
  highlightedSettlementId?: string | null;
  isLoading?: boolean;
  error?: string | null;
}) {
  return (
    <div className="grid gap-6">
      <ListView
        title="Settled history"
        subtitle="Completed shared-expense debts."
        toolbar={
          <SearchBar
            fields={settledDebtSearchFields}
            defaultSearchField={SETTLED_DEBT_DEFAULT_SEARCH_FIELD}
            placeholder="Search settled debts"
            onQueryChange={onSettledQueryChange}
          />
        }
        items={visibleSettledDebts}
        isLoading={isLoading}
        error={error}
        total={settledDebts.length}
        rowKey={(debt) => debt.id}
        emptyText={
          settledDebts.length === 0
            ? "No settled debts yet."
            : "No settled debts match your search."
        }
        renderItem={(debt) => (
          <DebtSummaryCard
            debt={debt}
            viewerUserId={viewerUserId}
            isHighlighted={highlightedDebtId === debt.id}
          />
        )}
      />
      {reversedDebts.length > 0 ? (
        <ListView
          title="Reversed settlements"
          subtitle="These settlements were reversed, so the debts are outstanding again."
          items={reversedDebts}
          isLoading={isLoading}
          error={error}
          total={reversedDebts.length}
          rowKey={(debt) => debt.id}
          emptyText="No reversed settlements."
          renderItem={(debt) => (
            <ReversedSettlementCard
              debt={debt}
              viewerUserId={viewerUserId}
              highlightedSettlementId={highlightedSettlementId}
            />
          )}
        />
      ) : null}
    </div>
  );
}
