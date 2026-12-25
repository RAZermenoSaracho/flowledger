import { useEffect, useMemo } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { Card } from "../../components/Card";
import { FormView } from "../../components/FormView";
import { HighlightMissingNotice } from "../../components/HighlightMissingNotice";
import { routes } from "../../constants/routes";
import { useAuth } from "../../hooks/useAuth";
import { useScrollToHighlight } from "../../hooks/useScrollToHighlight";
import { PersonDebtDetail } from "./components/PersonDebtDetail";
import { useDebtsData } from "./hooks/useDebtsData";
import {
  canSettleDirectly,
  displayPerson,
  isRequestable
} from "./utils/debtDisplay";
import { isHighlightAbsent } from "./utils/highlightPresence";

/**
 * Independent detail page for a single counterparty's debt balance, reached by
 * clicking a card on the Outstanding Balances tab (or a debt-related
 * notification, via `?debtId=` for scroll-to-highlight).
 */
export function PersonDebtDetailPage() {
  const auth = useAuth();
  const summaryCurrency = auth.user?.preferredCurrency || "USD";
  const { personKey } = useParams();
  const [searchParams] = useSearchParams();
  const highlightedDebtId = searchParams.get("debtId");

  const { debtsQuery, accounts, workflow } = useDebtsData();

  const balance = debtsQuery.data?.balances.find(
    (candidate) => candidate.key === personKey
  );
  const selectedIOweThem = useMemo(
    () =>
      (balance?.iOweThem ?? []).filter(
        (debt) =>
          workflow.debtSelection.isSelected(debt.id) && isRequestable(debt)
      ),
    [balance?.iOweThem, workflow.debtSelection]
  );

  const { resetDebtFeedback } = workflow;
  useEffect(() => {
    resetDebtFeedback();
  }, [personKey, resetDebtFeedback]);

  const selectedTheyOweMe = useMemo(
    () =>
      (balance?.theyOweMe ?? []).filter(
        (debt) =>
          workflow.debtSelection.isSelected(debt.id) &&
          canSettleDirectly(debt, auth.user?.id)
      ),
    [balance?.theyOweMe, workflow.debtSelection, auth.user?.id]
  );

  useScrollToHighlight(
    highlightedDebtId ? `debt-${highlightedDebtId}` : null,
    debtsQuery.isLoading
  );
  const isHighlightMissing =
    !debtsQuery.isFetching &&
    isHighlightAbsent(debtsQuery.data, {
      debtId: highlightedDebtId,
      settlementId: null,
      reversalId: null
    });

  return (
    <Card>
      <HighlightMissingNotice show={isHighlightMissing} />
      <FormView
        title={balance ? displayPerson(balance) : "Balance"}
        recordPager={{
          id: personKey!,
          path: (key) => `${routes.debts}/balances/${encodeURIComponent(key)}`
        }}
        backLink={{
          to: `${routes.debts}?tab=balances`,
          label: "Back to balances"
        }}
      >
        {debtsQuery.isLoading ? (
          <p>Loading balance...</p>
        ) : debtsQuery.isError ? (
          <p>Could not load this balance.</p>
        ) : !balance ? (
          <p>This balance is no longer outstanding, or could not be found.</p>
        ) : (
          <PersonDebtDetail
            balance={balance}
            summaryCurrency={summaryCurrency}
            viewerUserId={auth.user?.id}
            selection={workflow.debtSelection}
            selectedIOweThem={selectedIOweThem}
            selectedTheyOweMe={selectedTheyOweMe}
            bulkSettleResult={workflow.bulkSettleResult}
            onTabChange={workflow.resetDebtFeedback}
            accounts={accounts}
            isActing={workflow.isActing}
            highlightedDebtId={highlightedDebtId}
            requestMessage={workflow.requestMessage}
            requestError={workflow.requestError}
            draftFor={workflow.draftFor}
            isSettlementDraftComplete={workflow.isSettlementDraftComplete}
            updateDraft={workflow.updateDraft}
            categoryOptionsFor={workflow.categoryOptionsFor}
            onSubmitSettlement={workflow.submitSettlement}
            onSettleSelected={workflow.submitSettleDirectlyBatch}
            onSubmitBatchSettlement={(event) =>
              workflow.submitBatchSettlement(event, selectedIOweThem)
            }
          />
        )}
      </FormView>
    </Card>
  );
}
