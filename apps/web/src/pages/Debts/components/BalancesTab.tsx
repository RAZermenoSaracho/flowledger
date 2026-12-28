import type { ComponentProps } from "react";
import { useLocation } from "react-router-dom";
import { ListView } from "../../../components/ListView";
import { RecordCard } from "../../../components/RecordCard";
import { SearchBar, type SearchBarQuery } from "../../../components/SearchBar";
import { routes } from "../../../constants/routes";
import type { PersonBalance } from "../../../types/debts.types";
import { formatMoney } from "../../../utils/currency";
import { formatValuationTime } from "../../../utils/dateTime";
import { recordLinkState } from "../../../utils/recordPager";
import { displayPerson } from "../utils/debtDisplay";
import {
  BALANCE_DEFAULT_SEARCH_FIELD,
  balanceSearchFields
} from "../utils/debtSearchFields";

/** Tab listing net balances per person as cards; clicking a card opens that person's independent detail page. */
export function BalancesTab({
  balances,
  visibleBalances,
  onBalanceQueryChange,
  searchProps,
  summaryCurrency,
  isLoading,
  error
}: {
  balances: PersonBalance[];
  visibleBalances: PersonBalance[];
  onBalanceQueryChange: (query: SearchBarQuery) => void;
  /** Restored search. */
  searchProps?: Partial<ComponentProps<typeof SearchBar>>;
  summaryCurrency: string;
  isLoading?: boolean;
  error?: string | null;
}) {
  const location = useLocation();
  const displayedIds = visibleBalances.map((balance) => balance.key);

  return (
    <ListView
      title="Outstanding balances"
      subtitle={`One net balance per person across all unsettled debts, converted to ${summaryCurrency}. Individual debts stay denominated in their original currency.`}
      toolbar={
        <SearchBar
          fields={balanceSearchFields}
          defaultSearchField={BALANCE_DEFAULT_SEARCH_FIELD}
          placeholder="Search people or debts"
          onQueryChange={onBalanceQueryChange}
          {...searchProps}
        />
      }
      items={visibleBalances}
      isLoading={isLoading}
      error={error}
      total={balances.length}
      rowKey={(balance) => balance.key}
      emptyText={
        balances.length === 0
          ? "No outstanding balances. Debts appear here once a shared expense share is accepted."
          : "No balances match your search."
      }
      renderItem={(balance) => {
        const recordCount = balance.theyOweMe.length + balance.iOweThem.length;
        return (
          <RecordCard
            className="min-w-0"
            to={`${routes.debts}/balances/${encodeURIComponent(balance.key)}`}
            linkState={recordLinkState(location, displayedIds, balance.key)}
            title={
              <span className="block truncate font-semibold">{displayPerson(balance)}</span>
            }
            subtitle={
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                They owe {formatMoney(balance.theyOweMeTotal, summaryCurrency)}{" "}
                · You owe {formatMoney(balance.iOweThemTotal, summaryCurrency)}
              </p>
            }
            trailing={
              <div className="text-right">
                <p
                  className={`font-semibold ${
                    balance.netBalance >= 0
                      ? "text-pine dark:text-emerald-400"
                      : "text-coral dark:text-red-400"
                  }`}
                >
                  {formatMoney(balance.netBalance, summaryCurrency)}
                </p>
                <p className="ml-auto max-w-40 break-words text-xs text-slate-500 sm:max-w-none dark:text-slate-400">
                  {recordCount} record{recordCount === 1 ? "" : "s"}
                  {balance.partial ? ` · Partial. Price unavailable: ${balance.excluded?.join(", ")}` : null}
                  {balance.disclosures?.includes("stale_prices") && balance.pricesAsOf
                    ? ` · Price not current, from ${formatValuationTime(balance.pricesAsOf)}`
                    : null}
                </p>
              </div>
            }
          />
        );
      }}
    />
  );
}
