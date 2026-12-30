import { useQuery } from "@tanstack/react-query";
import { listCategories } from "../services/categories.client";
import { listGroups } from "../services/groups.client";
import type { TransactionType } from "@flowledger/shared";
import { SelectField } from "./FormField";

/**
 * The viewer's own category for their share of someone else's record: any active personal or Group category of the
 * record's type that they can use, Group ones prefixed with the Group's name. Empty means Uncategorized.
 */
export function ShareCategoryField({
  type,
  value,
  disabled,
  onChange
}: {
  type: TransactionType;
  value: string;
  disabled?: boolean;
  onChange: (categoryId: string) => void;
}) {
  const categories = useQuery({
    queryKey: ["categories", "all"],
    queryFn: async () => (await listCategories({ scope: "all" })).categories
  });
  const groups = useQuery({ queryKey: ["groups"], queryFn: async () => (await listGroups()).groups });
  const options = (categories.data ?? []).flatMap((category) => {
    // The current choice stays named even once it can no longer be picked.
    const current = category.id === value;
    if (category.type !== type || (category.isArchived && !current)) return [];
    if (!category.groupId) return [{ id: category.id, name: category.name }];
    const group = groups.data?.find((item) => item.id === category.groupId);
    return group && (!group.isArchived || current) ? [{ id: category.id, name: `${group.name} · ${category.name}` }] : [];
  });

  // A choice that is no longer listed belongs to a Group the viewer left.
  const lost = value && categories.data && groups.data && !options.some((option) => option.id === value);

  return (
    <SelectField label="Your category" value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
      <option value="">Uncategorized</option>
      {lost ? <option value={value}>Former group</option> : null}
      {options.map((option) => (
        <option key={option.id} value={option.id}>
          {option.name}
        </option>
      ))}
    </SelectField>
  );
}
