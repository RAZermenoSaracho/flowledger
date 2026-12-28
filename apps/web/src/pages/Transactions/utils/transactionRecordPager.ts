import { routes } from "../../../constants/routes";
import { listTransactions } from "../../../services/transactions.client";
import type { PagerQuery, RecordPagerConfig } from "../../../types/recordPager.types";
import { groupByFields } from "../../../utils/groupByFields";
import { transactionGroupKey } from "./transactions";

/** One window of the originating transaction list, in the order that list displays it. */
async function fetchTransactionWindow(query: PagerQuery, offset: number, limit: number) {
  const { data, meta } = await listTransactions({
    where: query.where,
    sort: query.sort,
    pagination: { kind: "range", offset, limit }
  });
  const rows = groupByFields(data, query.groupBy, transactionGroupKey)?.flatMap((group) => group.items) ?? data;
  return {
    ids: rows.map((row) => row.id),
    serverIds: data.map((row) => row.id),
    total: meta.total ?? offset + rows.length
  };
}

/** Previous/next config of the transaction view. */
export function transactionRecordPager(id: string): RecordPagerConfig {
  return { id, path: routes.transaction, fetchWindow: fetchTransactionWindow };
}
