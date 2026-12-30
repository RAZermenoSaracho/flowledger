import { CATEGORY_TYPES } from "@flowledger/shared";
import type { CategoryType } from "@flowledger/shared";
import { FormEvent, useEffect, useState, type MutableRefObject } from "react";
import type { CategoryFormInput, CategoryFormValues } from "../../../types/categories.types";
import { getFieldError } from "../../../services/api.client";
import { formatEnumLabel } from "../../../utils/enumLabels";
import { Button } from "../../../components/Button";
import { SelectField, TextInput } from "../../../components/FormField";

const DEFAULT_VALUES: CategoryFormValues = {
  name: "",
  type: "expense",
  color: "#176b52"
};

/**
 * Name / type / color fields with submit and optional cancel buttons. Owns its field state,
 * seeded from `initialValues`. `onSubmit` may reject: the message is shown inline and the
 * entered values are kept. `onDirtyChange` reports whether any field differs from `initialValues`.
 * The fields start from `inputRef` when it holds input, and are written back to it.
 * Without `onCancel` no Cancel button is rendered. With `budgetCurrency` an expense category also gets a monthly budget
 * field, submitted as `monthlyBudget` only when changed (`null` when cleared).
 */
export function CategoryForm({
  initialValues = DEFAULT_VALUES,
  submitLabel,
  pending,
  onSubmit,
  onCancel,
  onDirtyChange,
  inputRef,
  budgetCurrency,
  currentBudgetCurrency
}: {
  initialValues?: CategoryFormValues;
  submitLabel: string;
  pending?: boolean;
  onSubmit: (values: CategoryFormValues) => Promise<unknown>;
  onCancel?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  inputRef?: MutableRefObject<CategoryFormInput | undefined>;
  budgetCurrency?: string;
  currentBudgetCurrency?: string;
}) {
  const kept = inputRef?.current;
  const [name, setName] = useState(kept?.name ?? initialValues.name);
  const [type, setType] = useState<CategoryType>(kept?.type ?? initialValues.type);
  const [color, setColor] = useState(kept?.color ?? initialValues.color);
  // Follows the stored value until the user types, so budgets arriving after the form opened are shown, not cleared.
  const [typedBudget, setBudget] = useState<string | null>(kept?.budget ?? null);
  const storedBudget = initialValues.monthlyBudget ?? "";
  const budget = typedBudget ?? storedBudget;
  const [error, setError] = useState<string | null>(null);

  const dirty =
    name !== initialValues.name ||
    type !== initialValues.type ||
    color !== initialValues.color ||
    budget !== storedBudget;

  useEffect(() => {
    if (inputRef) inputRef.current = { name, type, color, budget: typedBudget };
  }, [inputRef, name, type, color, typedBudget]);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      // A limit stored in another currency changes even when the same number is typed again.
      const otherCurrency = Boolean(currentBudgetCurrency) && currentBudgetCurrency !== budgetCurrency;
      const budgetChanged =
        budgetCurrency && type === "expense" && (budget.trim() !== storedBudget || (otherCurrency && typedBudget !== null));
      const limit = budget.trim();
      await onSubmit({
        name,
        type,
        color,
        ...(budgetChanged ? { monthlyBudget: limit || null, ...(limit ? { monthlyBudgetCurrency: budgetCurrency } : {}) } : {})
      });
    } catch (err) {
      setError(getFieldError(err)?.message ?? (err instanceof Error ? err.message : "Could not save category."));
    }
  }

  return (
    <form className="grid gap-3" onSubmit={submit}>
      <TextInput
        label="Name"
        value={name}
        onChange={(event) => setName(event.target.value)}
        required
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <SelectField
          label="Type"
          value={type}
          onChange={(event) => setType(event.target.value as CategoryType)}
        >
          {CATEGORY_TYPES.map((item) => (
            <option key={item} value={item}>
              {formatEnumLabel(item)}
            </option>
          ))}
        </SelectField>
        <TextInput
          label="Color"
          type="color"
          value={color}
          onChange={(event) => setColor(event.target.value)}
        />
      </div>
      {budgetCurrency && type === "expense" ? (
        <div className="grid gap-1">
          <TextInput
            label={`Monthly budget (${budgetCurrency})`}
            inputMode="decimal"
            value={budget}
            onChange={(event) => setBudget(event.target.value)}
          />
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Leave empty for no budget.
            {currentBudgetCurrency && currentBudgetCurrency !== budgetCurrency
              ? ` The limit is currently in ${currentBudgetCurrency}; an amount you type is saved in ${budgetCurrency}.`
              : ""}
          </p>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="submit" disabled={pending}>
          {submitLabel}
        </Button>
        {onCancel ? (
          <Button type="button" variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}
