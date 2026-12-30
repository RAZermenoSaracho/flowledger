import { useQuery } from "@tanstack/react-query";
import { CurrencySelect } from "../../../components/CurrencySelect";
import {
  EditableField,
  editableControlClassName
} from "../../../components/EditableField";
import * as categoriesClient from "../../../services/categories.client";
import type { FormDraft } from "../../../types/common.types";
import type { Group } from "../../../types/groups.types";
import type { GroupDraft } from "../types/groups.types";

/**
 * Group name, description and currency fields on the shared draft (read-only unless `canEdit`). Before saving another
 * currency it says how many budget limits will stop counting.
 */
export function GroupHeader({
  group,
  draft,
  canEdit
}: {
  group: Group;
  draft: FormDraft<GroupDraft>;
  canEdit: boolean;
}) {
  function field(key: keyof GroupDraft) {
    return {
      error: draft.fieldErrors[key],
      dirty: draft.changedKeys.includes(key),
      onRevert: () => draft.revertField(key)
    };
  }

  const currency = draft.values.currency ?? "";
  const changesCurrency = canEdit && Boolean(group.currency) && currency !== group.currency;
  const budgetsQuery = useQuery({
    queryKey: ["category-budgets", group.id],
    queryFn: () => categoriesClient.listGroupBudgets(group.id),
    enabled: changesCurrency
  });
  // Unknown while loading or after a failure, and then the warning is shown without a count.
  const affected = budgetsQuery.data?.budgets.length;

  return (
    <div className="grid gap-4">
      <div className="grid gap-4">
        <EditableField
          label="Name"
          readOnly={!canEdit}
          display={group.name}
          {...field("name")}
        >
          <input
            className={editableControlClassName}
            value={draft.values.name ?? ""}
            onChange={(event) => draft.setField("name", event.target.value)}
          />
        </EditableField>
        <EditableField
          label="Description"
          readOnly={!canEdit}
          display={group.description || "No description"}
          {...field("description")}
        >
          <textarea
            className={editableControlClassName}
            rows={3}
            value={draft.values.description ?? ""}
            onChange={(event) =>
              draft.setField("description", event.target.value)
            }
          />
        </EditableField>
        <div className="grid gap-1">
          <EditableField
            label="Currency"
            readOnly={!canEdit}
            display={group.currency || "Not set"}
            {...field("currency")}
          >
            <CurrencySelect
              label="Currency"
              hideLabel
              value={currency}
              onChange={(value) => draft.setField("currency", value)}
            />
          </EditableField>
          <p className="px-2 text-xs text-slate-500 dark:text-slate-400">
            Used for group budgets and group reports. No amount is ever converted or changed.
          </p>
          {changesCurrency && affected !== 0 ? (
            <p role="status" className="px-2 text-sm text-amber-700 dark:text-amber-400">
              {affected === undefined ? "Any budget limits" : `${affected} budget ${affected === 1 ? "limit" : "limits"}`} in{" "}
              {group.currency} will not count until set again in {currency}.
              Transactions are not changed.
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
