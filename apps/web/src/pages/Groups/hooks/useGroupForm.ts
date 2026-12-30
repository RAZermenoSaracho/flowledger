import { useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { useFormDraft } from "../../../hooks/useFormDraft";
import * as groupsClient from "../../../services/groups.client";
import type { Group } from "../../../types/groups.types";
import type { GroupDraft } from "../types/groups.types";
import { validateGroupDraft } from "../utils/groupValidation";

/**
 * Group adapter over `useFormDraft`: `initial` comes from the group (`null` while it loads), `save`
 * sends one `PUT /groups/:id` with the changed fields only (blank description becomes `null`), so a stale page cannot
 * undo another admin's change, and then invalidates `groups`.
 */
export function useGroupForm(group: Group | null) {
  const queryClient = useQueryClient();

  const initial = useMemo<GroupDraft | null>(
    () =>
      group && { name: group.name, description: group.description ?? "", currency: group.currency ?? "" },
    [group]
  );

  return useFormDraft<GroupDraft>({
    initial,
    validate: validateGroupDraft,
    save: async (values, changedKeys) => {
      if (!group) return;
      const body = {
        ...(changedKeys.includes("name") ? { name: values.name.trim() } : {}),
        ...(changedKeys.includes("description") ? { description: values.description.trim() || null } : {}),
        ...(changedKeys.includes("currency") && values.currency ? { currency: values.currency } : {})
      };
      if (Object.keys(body).length) await groupsClient.updateGroup(group.id, body);
      await queryClient.invalidateQueries({ queryKey: ["category-budgets"] });
      await queryClient.invalidateQueries({ queryKey: ["groups"] });
    }
  });
}
