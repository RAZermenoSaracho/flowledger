import { LIST_QUERY_FIELDS } from "@flowledger/shared";
import { Prisma } from "@prisma/client";

/** The Prisma model behind each list in `LIST_QUERY_FIELDS`. */
export const LIST_MODELS: Record<keyof typeof LIST_QUERY_FIELDS, string> = {
  transactions: "Transaction",
  importedTransactions: "ProviderImportedTransaction",
  accounts: "Account",
  categories: "Category",
  groups: "Group",
  sharedExpenses: "SharedExpense",
  notificationModels: "NotificationModel",
  notificationRuns: "NotificationRun"
};

const models = new Map(Prisma.dmmf.datamodel.models.map((model) => [model.name, model]));
const relations = (name: string) => models.get(name)!.fields.filter((field) => field.kind === "object");
const steps = (field: { name: string; isList: boolean }) =>
  (field.isList ? ["some", "every", "none"] : ["is", "isNot"]).map((quantifier) => `${field.name}.${quantifier}`);

/** Every relation path, one and two relations deep, that `list` does not list, taken from the Prisma schema. */
export function unlistedPaths(list: keyof typeof LIST_QUERY_FIELDS): string[] {
  const listed = new Set<string>(LIST_QUERY_FIELDS[list]);
  const paths = relations(LIST_MODELS[list]).flatMap((first) => [
    first.name,
    `${first.name}.id`,
    `_count.${first.name}`,
    ...steps(first).map((step) => `${step}.id`),
    ...relations(first.type).flatMap((second) => [
      `${first.name}.${second.name}.id`,
      ...steps(first).flatMap((a) => steps(second).map((b) => `${a}.${b}.id`))
    ])
  ]);
  return paths.filter((path) => !listed.has(path));
}
