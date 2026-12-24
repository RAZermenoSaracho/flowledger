import { OTHER_USERS_GROUP_RECORDS_MESSAGE } from "@flowledger/shared";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DeleteRecordDialog } from "../DeleteRecordDialog";

const props = {
  kind: "group" as const,
  name: "Trip",
  consequences: ["1 member (you) loses access to the group."],
  onConfirm: vi.fn(),
  onCancel: vi.fn()
};

describe("DeleteRecordDialog", () => {
  it("orders Delete, Archive instead, Cancel and requires the exact name", async () => {
    const user = userEvent.setup();
    render(<DeleteRecordDialog {...props} onArchive={vi.fn()} />);

    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "Delete group",
      "Archive instead",
      "Cancel"
    ]);
    await user.type(screen.getByLabelText(/Type Trip to confirm/), "Trip ");
    expect(screen.getByRole("button", { name: "Delete group" })).toBeDisabled();
  });

  it("says an archived record is already archived and offers no archive", () => {
    render(<DeleteRecordDialog {...props} />);

    expect(screen.getByText("This group is already archived.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Archive instead" })).not.toBeInTheDocument();
  });

  it("keeps deletion unavailable after a refusal, even once a later error replaces it", () => {
    const { rerender } = render(<DeleteRecordDialog {...props} onArchive={vi.fn()} error={OTHER_USERS_GROUP_RECORDS_MESSAGE} />);
    rerender(<DeleteRecordDialog {...props} onArchive={vi.fn()} error="Archive failed" />);

    expect(screen.getByText(OTHER_USERS_GROUP_RECORDS_MESSAGE)).toBeInTheDocument();
    expect(screen.getByText("Archive failed")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Delete group" })).not.toBeInTheDocument();
  });

  it("still names the record once deletion is refused", () => {
    render(<DeleteRecordDialog {...props} onArchive={vi.fn()} error={OTHER_USERS_GROUP_RECORDS_MESSAGE} />);

    expect(screen.getByText("Trip")).toHaveClass("whitespace-pre-wrap");
  });

  it("does not tell the user to archive a record that is already archived", () => {
    render(<DeleteRecordDialog {...props} error={OTHER_USERS_GROUP_RECORDS_MESSAGE} />);

    expect(screen.queryByText(/Archive it instead/)).not.toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Other users have records in this group, so it cannot be deleted. It stays archived and nothing changed."
    );
  });

  it("offers only Cancel for a record that no longer exists", () => {
    render(<DeleteRecordDialog {...props} onArchive={vi.fn()} error="Group not found" gone />);

    expect(screen.getByRole("alert")).toHaveTextContent("Group not found");
    expect(screen.getByText("Trip")).toBeInTheDocument();
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["Cancel"]);
    expect(screen.queryByText(/archiv/i)).not.toBeInTheDocument();
  });
});
