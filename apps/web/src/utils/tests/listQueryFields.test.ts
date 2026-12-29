import { LIST_QUERY_FIELDS } from "@flowledger/shared";
import { describe, expect, it } from "vitest";
import * as accounts from "../../pages/Accounts/utils/accountSearchFields";
import * as categories from "../../pages/Categories/utils/categorySearchFields";
import * as groups from "../../pages/Groups/utils/groupSearchFields";
import * as sharedExpenses from "../../pages/SharedExpenses/utils/sharedExpenseSearchFields";
import * as imported from "../../pages/Transactions/utils/importedTransactionSearchFields";
import * as transactions from "../../pages/Transactions/utils/transactionSearchFields";
import type { SearchFieldConfig, SortableField } from "../searchDomain";

const registries: [keyof typeof LIST_QUERY_FIELDS, SearchFieldConfig[], SortableField[], string[]][] = [
  [
    "transactions",
    transactions.buildTransactionSearchFields({ accounts: [], categories: [], groups: [], currencyOptions: [] }),
    transactions.TRANSACTION_SORTABLE_FIELDS,
    ["classification", "transactionFilterType"]
  ],
  [
    "importedTransactions",
    imported.buildImportedTransactionSearchFields({ accounts: [], categories: [], providerAccountOptions: [] }),
    [],
    ["search"]
  ],
  ["accounts", accounts.buildAccountSearchFields(), accounts.ACCOUNT_SORTABLE_FIELDS, ["source"]],
  ["categories", categories.buildCategorySearchFields(), categories.CATEGORY_SORTABLE_FIELDS, []],
  ["groups", groups.buildGroupSearchFields(), groups.GROUP_SORTABLE_FIELDS, []],
  ["sharedExpenses", sharedExpenses.buildSharedExpenseSearchFields(), sharedExpenses.SHARED_EXPENSE_SORTABLE_FIELDS, []]
];

describe("web search registries", () => {
  it.each(registries)("%s offers only fields the API accepts", (list, fields, sortable, virtual) => {
    const accepted = new Set<string>([...LIST_QUERY_FIELDS[list], ...virtual]);
    const offered = [...fields.flatMap((field) => field.expandsToFields ?? [field.name]), ...sortable.map((field) => field.name)];
    expect(offered.filter((field) => !accepted.has(field))).toEqual([]);
  });
});
