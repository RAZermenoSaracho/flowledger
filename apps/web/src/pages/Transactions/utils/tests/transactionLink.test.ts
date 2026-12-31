import { describe, expect, it } from "vitest";
import { domainToWhere } from "../../../../utils/searchDomain";
import { linkedDomain, transactionsLink, type LinkFilter } from "../transactionLink";
import { buildTransactionSearchFields } from "../transactionSearchFields";

const fields = buildTransactionSearchFields({ accounts: [], categories: [], groups: [], currencyOptions: [] });
const where = (param: string | null) => {
  const domain = linkedDomain(param, fields);
  return domain && domainToWhere(domain, fields);
};
const param = (filters: LinkFilter[]) => new URL(transactionsLink(filters), "http://app").searchParams.get("filters");

describe("transaction filter links", () => {
  it("round-trips conditions and alternatives, keeping ids it cannot check", () => {
    expect(
      where(
        param([
          ["type", "=", "expense"],
          { any: [["accountId", "=", "someone-elses"], ["transferToAccountId", "=", "someone-elses"]] },
          ["categoryId", "isNull"]
        ])
      )
    ).toEqual({
      and: [
        { field: "type", op: "=", value: "expense" },
        { or: [{ field: "accountId", op: "=", value: "someone-elses" }, { field: "transferToAccountId", op: "=", value: "someone-elses" }] },
        { field: "categoryId", op: "isNull" }
      ]
    });
  });

  it("takes no value from the link for an operator that has none", () => {
    for (const operator of ["isNull", "isNotNull"]) {
      const domain = linkedDomain(`[["categoryId","${operator}",{"toString":1,"valueOf":1}]]`, fields);

      expect(domain?.children).toEqual([expect.objectContaining({ operator, value: "" })]);
    }
  });

  it.each([
    null,
    "not json",
    "{}",
    '[["password","=","x"]]',
    '[["type","ilike","exp"]]',
    '[["type","=","refund"]]',
    '[["date",">=","yesterday"]]',
    '[["amount",">","abc"]]',
    '[["date","between",["2026-01-01"]]]',
    '[{"any":[["type","=","expense"],["type","=","nope"]]}]',
    '[["categoryId","=",{"toString":1}]]',
    '[["categoryId","in",[1]]]',
    '[["amount",">",5]]',
    '[["name","=",null]]'
  ])("applies nothing the user could not set: %s", (input) => {
    expect(linkedDomain(input, fields)).toBeUndefined();
  });
});
