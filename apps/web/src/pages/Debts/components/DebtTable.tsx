import { useEffect, useRef, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { routes } from "../../../constants/routes";
import type { ListSelection } from "../../../types/common.types";
import type { Debt } from "../../../types/debts.types";
import { formatMoney } from "../../../utils/currency";
import {
  debtDescription,
  debtTitle,
  pendingRequestFor,
  statusLabel
} from "../utils/debtDisplay";
import { DebtSettlementList } from "./DebtSettlementList";
import { EmptyState } from "../../../components/EmptyState";

/** Table listing debts with highlight support. Row selection (with a select-all header checkbox over the selectable rows) is offered only when `selection` is given, so lists without a bulk action show no checkboxes. `title` is omitted when a tab already names the list. */
export function DebtTable({
  title,
  debts,
  viewerUserId,
  selection,
  highlightedDebtId,
  emptyText,
  selectableDebts = debts,
  renderAction
}: {
  title?: string;
  debts: Debt[];
  viewerUserId?: string;
  selection?: ListSelection;
  highlightedDebtId?: string | null;
  emptyText: string;
  selectableDebts?: Debt[];
  renderAction?: (debt: Debt) => ReactNode;
}) {
  const selectableIds = new Set(selectableDebts.map((debt) => debt.id));
  const selectedCount = selectableDebts.filter((debt) =>
    selection?.isSelected(debt.id)
  ).length;
  const allSelected =
    selectableDebts.length > 0 && selectedCount === selectableDebts.length;
  const selectAllRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = selectedCount > 0 && !allSelected;
    }
  }, [selectedCount, allSelected]);

  return (
    <div>
      {title ? (
        <div className="mb-3">
          <h3 className="text-sm font-semibold uppercase text-slate-500 dark:text-slate-400">
            {title}
          </h3>
        </div>
      ) : null}
      {debts.length === 0 ? (
        <EmptyState>{emptyText}</EmptyState>
      ) : (
        <div className="rounded-md border border-slate-200 dark:border-slate-800">
          <table className="block w-full break-words text-left text-sm lg:table">
            <thead className="hidden bg-slate-50 text-xs uppercase text-slate-500 dark:bg-slate-950 dark:text-slate-400 lg:table-header-group">
              <tr>
                {selection ? (
                  <th className="w-10 px-3 py-2">
                    <input
                      ref={selectAllRef}
                      type="checkbox"
                      className="h-4 w-4 rounded border-slate-300 text-pine focus:ring-mint disabled:opacity-50 dark:border-slate-700"
                      checked={allSelected}
                      disabled={selectableDebts.length === 0}
                      onChange={() =>
                        selection.setWindow(
                          selectableDebts.map((debt) => debt.id),
                          !allSelected
                        )
                      }
                      aria-label="Select all"
                    />
                  </th>
                ) : null}
                <th className="px-3 py-2 font-semibold">Debt</th>
                <th className="w-32 px-3 py-2 text-right font-semibold">
                  Outstanding
                </th>
                <th className="w-36 px-3 py-2 font-semibold">Status</th>
                {renderAction ? (
                  <th className="w-80 px-3 py-2 font-semibold">Settlement</th>
                ) : null}
              </tr>
            </thead>
            <tbody className="grid gap-3 p-3 lg:table-row-group lg:divide-y lg:divide-slate-100 lg:p-0 dark:lg:divide-slate-800">
              {debts.map((debt) => {
                const isSelectable = selectableIds.has(debt.id);
                const pending = pendingRequestFor(debt);
                return (
                  <tr
                    key={debt.id}
                    id={`debt-${debt.id}`}
                    className={`block rounded-md border transition lg:table-row lg:rounded-none lg:border-0 ${
                      highlightedDebtId === debt.id
                        ? "border-pine bg-mint dark:border-emerald-500 dark:bg-emerald-950"
                        : "border-slate-200 dark:border-slate-800"
                    }`}
                  >
                    {selection ? (
                      <td className="block px-3 pt-3 align-top lg:table-cell lg:py-3">
                        <span className="mb-1 block text-xs font-semibold uppercase text-slate-500 lg:hidden dark:text-slate-400">
                          Select
                        </span>
                        <input
                          type="checkbox"
                          className="h-4 w-4 rounded border-slate-300 text-pine focus:ring-mint disabled:opacity-50 dark:border-slate-700"
                          checked={selection.isSelected(debt.id)}
                          disabled={!isSelectable}
                          onChange={() =>
                            selection.toggle(
                              debt.id,
                              debts.map((row) => row.id)
                            )
                          }
                          aria-label={`Select ${debtTitle(debt)}`}
                        />
                      </td>
                    ) : null}
                    <td className="block px-3 py-3 align-top lg:table-cell">
                      <p className="font-semibold">{debtTitle(debt)}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {debtDescription(debt, viewerUserId)}
                      </p>
                      {debt.sharedExpenseId ? (
                        <Link
                          className="mt-1 inline-block text-xs font-semibold text-pine underline dark:text-emerald-400"
                          to={routes.sharedExpense(debt.sharedExpenseId)}
                          aria-label={`View shared expense: ${debtTitle(debt)}`}
                        >
                          View shared expense
                        </Link>
                      ) : null}
                      <DebtSettlementList
                        debt={debt}
                        viewerUserId={viewerUserId}
                      />
                    </td>
                    <td className="block whitespace-nowrap px-3 py-2 align-top font-semibold tabular-nums lg:table-cell lg:py-3 lg:text-right">
                      <span className="mb-1 block text-xs font-semibold uppercase text-slate-500 lg:hidden dark:text-slate-400">
                        Outstanding
                      </span>
                      {formatMoney(debt.outstandingAmount, debt.currency)}
                    </td>
                    <td className="block px-3 py-2 align-top text-slate-500 lg:table-cell lg:py-3 dark:text-slate-400">
                      <span className="mb-1 block text-xs font-semibold uppercase text-slate-500 lg:hidden dark:text-slate-400">
                        Status
                      </span>
                      {statusLabel(debt)}
                      {viewerUserId &&
                      pending &&
                      debt.creditorUserId === viewerUserId ? (
                        <Link
                          className="mt-1 block text-xs font-semibold text-pine underline dark:text-emerald-400"
                          to={`${routes.debts}?tab=settlementRequests&settlementSub=forMe&settlementId=${encodeURIComponent(pending.id)}`}
                        >
                          Awaiting your approval
                        </Link>
                      ) : null}
                    </td>
                    {renderAction ? (
                      <td className="block px-3 pb-3 pt-2 align-top lg:table-cell lg:py-3">
                        <span className="mb-2 block text-xs font-semibold uppercase text-slate-500 lg:hidden dark:text-slate-400">
                          Settlement
                        </span>
                        {renderAction(debt)}
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
