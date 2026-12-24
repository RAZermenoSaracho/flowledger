import { useMemo } from "react";
import { useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { AddRecordButton } from "../../components/AddRecordButton";
import { ListView } from "../../components/ListView";
import { groupByFields } from "../../utils/groupByFields";
import { SearchBar } from "../../components/SearchBar";
import {
  createConditionWithValue,
  createEmptyGroup
} from "../../utils/searchDomain";
import { useAuth } from "../../hooks/useAuth";
import { useListView, useRememberListView } from "../../hooks/useListView";
import { recordLinkState } from "../../utils/recordPager";
import * as accountsClient from "../../services/accounts.client";
import { AccountListItem } from "./components/AccountListItem";
import { AddAccountCard } from "./components/AddAccountCard";
import { BankSyncUnavailableNotice } from "./components/UnavailableActionTooltip";
import { useAccountProviderSync } from "./hooks/useAccountProviderSync";
import { useAccountRecordActions } from "./hooks/useAccountRecordActions";
import type { Account } from "../../types/accounts.types";
import { getAccountTypeLabel } from "./utils/accountDisplay";
import {
  ACCOUNT_DEFAULT_SEARCH_FIELD,
  ACCOUNT_GROUPABLE_FIELDS,
  ACCOUNT_SORTABLE_FIELDS,
  buildAccountSearchFields
} from "./utils/accountSearchFields";
import "@syncfy/authentication-widget/dist/syncfy-authentication-widget.css";

// Archived accounts are excluded by default — same default the old
// dedicated Active/Archived toggle had — but expressed as an ordinary,
// visible, removable FilterBuilder condition instead of hidden logic.
const initialAccountDomain = {
  ...createEmptyGroup("and"),
  children: [createConditionWithValue("isArchived", "=", "false")]
};

function accountGroupKey(account: Account, groupById: string) {
  if (groupById === "type") {
    return { key: account.type, label: getAccountTypeLabel(account.type) };
  }
  if (groupById === "source") {
    const source = account.source ?? "manual";
    return { key: source, label: source === "synced" ? "Synced" : "Manual" };
  }
  return { key: "", label: "" };
}

/** Accounts list page: search/filter/group controls and "Add account" (the Manual account / Sync accounts chooser card); rows link to the account view and carry its actions menu. */
export function AccountsPage() {
  const auth = useAuth();

  const location = useLocation();
  const view = useListView("accounts");
  const accountQuery = view.query;
  useRememberListView("accounts", { query: accountQuery });
  const accountSearchFields = useMemo(() => buildAccountSearchFields(), []);

  const accountsQuery = useQuery({
    queryKey: ["accounts", accountQuery],
    queryFn: async () =>
      (
        await accountsClient.listAccounts({
          where: accountQuery.where,
          sort: accountQuery.sort
        })
      ).accounts
  });

  const sync = useAccountProviderSync();
  const recordActions = useAccountRecordActions();

  const visibleAccounts = useMemo(
    () => accountsQuery.data ?? [],
    [accountsQuery.data]
  );
  const groupedAccounts = useMemo(
    () => groupByFields(visibleAccounts, accountQuery.groupBy, accountGroupKey),
    [visibleAccounts, accountQuery.groupBy]
  );

  const displayedIds = (groupedAccounts?.flatMap((group) => group.items) ?? visibleAccounts).map(
    (account) => account.id
  );

  return (
    <div className="grid gap-6">
      <AddAccountCard sync={sync} />

      {sync.isBankSyncUnavailable ? <BankSyncUnavailableNotice /> : null}

      <ListView
        title="Accounts"
        actions={
          <AddRecordButton
            label="account"
            onClick={() => {
              sync.setAddMode(null);
              sync.setIsFormOpen(true);
            }}
          />
        }
        toolbar={
          <SearchBar
            fields={accountSearchFields}
            groupableFields={ACCOUNT_GROUPABLE_FIELDS}
            sortableFields={ACCOUNT_SORTABLE_FIELDS}
            defaultSearchField={ACCOUNT_DEFAULT_SEARCH_FIELD}
            initialSort={{ field: "name", direction: "asc" }}
            initialDomain={initialAccountDomain}
            placeholder="Search accounts"
            onQueryChange={view.setQuery}
            {...view.searchProps}
          />
        }
        items={visibleAccounts}
        groups={groupedAccounts}
        rowKey={(account) => account.id}
        renderItem={(account) => (
          <AccountListItem
            account={account}
            linkState={recordLinkState(location, displayedIds, account.id)}
            preferredCurrency={auth.user?.preferredCurrency}
            actions={recordActions.actionsFor(account)}
            error={recordActions.errorFor(account.id)}
          />
        )}
        isLoading={accountsQuery.isLoading}
        error={accountsQuery.error?.message}
        emptyText="No accounts found."
      />
      {recordActions.dialog}
    </div>
  );
}
