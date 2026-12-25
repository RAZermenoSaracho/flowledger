import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../../../services/api.client";
import { CategoryForm } from "../CategoryForm";

describe("CategoryForm", () => {
  it("submits the entered values", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<CategoryForm submitLabel="Save" onSubmit={onSubmit} />);

    await user.type(screen.getByLabelText("Name"), "Rent");
    await user.selectOptions(screen.getByLabelText("Type"), "income");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(onSubmit).toHaveBeenCalledWith({ name: "Rent", type: "income", color: "#176b52" });
  });

  it("seeds fields from initialValues", () => {
    render(
      <CategoryForm
        submitLabel="Save"
        initialValues={{ name: "Food", type: "expense", color: "#ff0000" }}
        onSubmit={vi.fn()}
      />
    );
    expect(screen.getByLabelText("Name")).toHaveValue("Food");
    expect(screen.getByLabelText("Color")).toHaveValue("#ff0000");
  });

  it("renders Cancel only when onCancel is given", async () => {
    const onCancel = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(<CategoryForm submitLabel="Save" onSubmit={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Cancel" })).not.toBeInTheDocument();

    rerender(<CategoryForm submitLabel="Save" onSubmit={vi.fn()} onCancel={onCancel} />);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalled();
  });

  it("shows the rejection message and keeps the values", async () => {
    const user = userEvent.setup();
    render(
      <CategoryForm submitLabel="Save" onSubmit={vi.fn().mockRejectedValue(new Error("Nope"))} />
    );
    await user.type(screen.getByLabelText("Name"), "Rent");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Nope");
    expect(screen.getByLabelText("Name")).toHaveValue("Rent");
  });

  it("reports dirty state and disables submit while pending", async () => {
    const onDirtyChange = vi.fn();
    const user = userEvent.setup();
    render(<CategoryForm submitLabel="Save" pending onSubmit={vi.fn()} onDirtyChange={onDirtyChange} />);
    expect(onDirtyChange).toHaveBeenLastCalledWith(false);

    await user.type(screen.getByLabelText("Name"), "a");
    await waitFor(() => expect(onDirtyChange).toHaveBeenLastCalledWith(true));
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });
});

describe("CategoryForm monthly budget", () => {
  const values = { name: "Food", type: "expense" as const, color: "#ff0000", monthlyBudget: "500" };
  const field = () => screen.queryByLabelText("Monthly budget (MXN)");

  it("has no budget field without a budget currency or for income", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<CategoryForm submitLabel="Save" initialValues={values} onSubmit={vi.fn()} />);
    expect(field()).not.toBeInTheDocument();
    unmount();

    render(<CategoryForm submitLabel="Save" initialValues={values} budgetCurrency="MXN" onSubmit={vi.fn()} />);
    expect(field()).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Type"), "income");
    expect(field()).not.toBeInTheDocument();
  });

  it("leaves an untouched budget out, so a name change never rewrites it", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<CategoryForm submitLabel="Save" initialValues={values} budgetCurrency="MXN" onSubmit={onSubmit} />);
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(onSubmit.mock.calls[0]![0]).not.toHaveProperty("monthlyBudget");
  });

  it("sends null when the budget is cleared and reports the form dirty", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const onDirtyChange = vi.fn();
    const user = userEvent.setup();
    render(
      <CategoryForm submitLabel="Save" initialValues={values} budgetCurrency="MXN" onSubmit={onSubmit} onDirtyChange={onDirtyChange} />
    );
    await user.clear(field()!);
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ monthlyBudget: null }));
    expect(onDirtyChange).toHaveBeenLastCalledWith(true);
  });

  it("says which currency the current limit is in when it differs", () => {
    render(<CategoryForm submitLabel="Save" initialValues={values} budgetCurrency="MXN" currentBudgetCurrency="USD" onSubmit={vi.fn()} />);
    expect(screen.getByText(/currently in USD/)).toBeInTheDocument();
  });

  it("saves a retyped amount when the stored limit is in another currency, and not an untouched one", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    render(<CategoryForm submitLabel="Save" initialValues={values} budgetCurrency="MXN" currentBudgetCurrency="USD" onSubmit={onSubmit} />);
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(onSubmit.mock.calls[0]![0]).not.toHaveProperty("monthlyBudget");

    await user.clear(field()!);
    await user.type(field()!, "500");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(onSubmit).toHaveBeenLastCalledWith(expect.objectContaining({ monthlyBudget: "500" }));
  });
});

describe("CategoryForm monthly budget errors and late loading", () => {
  const values = { name: "Food", type: "expense" as const, color: "#ff0000" };

  it("shows the field's own message instead of the generic one", async () => {
    const onSubmit = vi.fn().mockRejectedValue(
      new ApiError("Validation failed", { issues: { fieldErrors: { monthlyBudget: ["Enter a number"] } } }, 400)
    );
    const user = userEvent.setup();
    render(<CategoryForm submitLabel="Save" initialValues={values} budgetCurrency="MXN" onSubmit={onSubmit} />);
    await user.type(screen.getByLabelText("Monthly budget (MXN)"), "5,000");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Enter a number");
  });

  it("offers the field with the stored value once budgets arrive after the form opened", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const user = userEvent.setup();
    const { rerender } = render(<CategoryForm submitLabel="Save" initialValues={{ ...values, monthlyBudget: "" }} onSubmit={onSubmit} />);
    expect(screen.queryByLabelText("Monthly budget (MXN)")).not.toBeInTheDocument();

    rerender(<CategoryForm submitLabel="Save" initialValues={{ ...values, monthlyBudget: "0.00000001" }} budgetCurrency="MXN" onSubmit={onSubmit} />);
    expect(screen.getByLabelText("Monthly budget (MXN)")).toHaveValue("0.00000001");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(onSubmit.mock.calls[0]![0]).not.toHaveProperty("monthlyBudget");
  });
});
