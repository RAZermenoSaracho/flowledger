import { TRANSACTION_TYPES } from "@flowledger/shared";
import { routes } from "../../../constants/routes";
import {
  createConditionWithValue,
  createEmptyGroup,
  operatorsForField,
  type ConditionValue,
  type DomainGroupNode,
  type DomainNode,
  type Operator,
  type SearchFieldConfig
} from "../../../utils/searchDomain";

/** One condition of a linked filter, as `[field, operator, value]`. */
export type LinkCondition = [field: string, operator: Operator, value?: ConditionValue];
/** Conditions that all apply; `any` holds alternatives of which one must. */
export type LinkFilter = LinkCondition | { any: LinkCondition[] };

/** Values the API refuses outside its list; any other value, such as a stranger's id, just matches nothing. */
const CLOSED_VALUES: Record<string, readonly string[]> = {
  type: TRANSACTION_TYPES,
  classification: ["complete", "needsClassification"],
  transactionFilterType: ["normal", "settlement", "expenseOffset"]
};

const DATE_VALUE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(T([01]\d|2[0-3]):[0-5]\d)?$/;

/** The Transactions page with these filters applied. */
export function transactionsLink(filters: LinkFilter[]) {
  return `${routes.transactions}?filters=${encodeURIComponent(JSON.stringify(filters))}`;
}

function condition(raw: unknown, fields: SearchFieldConfig[]) {
  if (!Array.isArray(raw)) return undefined;
  const [name, operator, given = ""] = raw as LinkCondition;
  const field = fields.find((candidate) => candidate.name === name);
  if (!field || !operatorsForField(field).includes(operator)) return undefined;
  // These take no value, and whatever the link carries there is never rendered.
  const value = operator === "isNull" || operator === "isNotNull" ? "" : given;
  if (operator !== "isNull" && operator !== "isNotNull") {
    const values = Array.isArray(value) ? value : [value];
    const many = operator === "in" || operator === "notIn" || operator === "between";
    if (many !== Array.isArray(value) || (operator === "between" && values.length !== 2) || !values.length) return undefined;
    const valid = (entry: unknown) =>
      typeof entry === "string" &&
      entry !== "" &&
      (field.type !== "date" || DATE_VALUE.test(entry)) &&
      (field.type !== "number" || Number.isFinite(Number(entry))) &&
      (field.type !== "boolean" || entry === "true" || entry === "false") &&
      (CLOSED_VALUES[name]?.includes(entry) ?? true);
    if (!values.every(valid)) return undefined;
  }
  return createConditionWithValue(name, operator, value);
}

/**
 * The search domain a `filters` URL parameter asks for, keeping only conditions the user could build on `fields`;
 * `undefined` when none is left.
 */
export function linkedDomain(param: string | null, fields: SearchFieldConfig[]): DomainGroupNode | undefined {
  let filters: unknown;
  try {
    filters = JSON.parse(param ?? "");
  } catch {
    return undefined;
  }
  if (!Array.isArray(filters)) return undefined;
  const children = filters.flatMap((filter: unknown): DomainNode[] => {
    const any = (filter as { any?: unknown } | null)?.any;
    if (!Array.isArray(any)) return [condition(filter, fields)].filter((node) => node !== undefined);
    const alternatives = any.map((entry) => condition(entry, fields));
    // A group missing an alternative would show less than the link's author meant, so it goes whole.
    return alternatives.length && alternatives.every(Boolean)
      ? [{ ...createEmptyGroup("or"), children: alternatives as DomainNode[] }]
      : [];
  });
  return children.length ? { ...createEmptyGroup("and"), children } : undefined;
}
