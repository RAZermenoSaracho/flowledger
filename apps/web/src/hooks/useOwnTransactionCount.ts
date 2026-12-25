import { useQuery } from "@tanstack/react-query";
import { listTransactions } from "../services/transactions.client";
import type { WhereNode } from "../utils/searchDomain";

/**
 * How many of the signed-in user's own transactions match `where`, for a delete confirmation. `undefined`
 * while loading or after a failure: the dialog then states the consequence without a number.
 */
export function useOwnTransactionCount(where: WhereNode) {
  const { data } = useQuery({
    queryKey: ["delete-impact", "transactions", where],
    gcTime: 0,
    queryFn: async () =>
      (await listTransactions({ where, pagination: { kind: "range", offset: 0, limit: 1 } })).meta.total
  });
  return data ?? undefined;
}
