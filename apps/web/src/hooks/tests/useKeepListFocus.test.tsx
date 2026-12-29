import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { ListView } from "../../components/ListView";
import { RecordCard } from "../../components/RecordCard";
import { removedRecordBackState } from "../useKeepListFocus";

/** A list whose cards remove themselves, either at once or behind a confirmation shown outside the list. */
function Harness({ ids = ["a", "b", "c"], confirm = false }: { ids?: string[]; confirm?: boolean }) {
  const [rows, setRows] = useState(ids);
  const [asking, setAsking] = useState<string | null>(null);
  const remove = (id: string) => setRows((current) => current.filter((row) => row !== id));
  return (
    <>
      <button type="button">Elsewhere</button>
      <button type="button" onClick={() => remove("a")}>
        Refresh
      </button>
      <ListView
        title="Things"
        items={rows}
        rowKey={(id) => id}
        emptyText="Nothing here"
        renderItem={(id) => (
          <RecordCard
            to={`/${id}`}
            title={`card ${id}`}
            trailing={
              <button type="button" className="relative z-10" onClick={() => (confirm ? setAsking(id) : remove(id))}>
                Remove {id}
              </button>
            }
          />
        )}
      />
      {asking ? (
        // The record goes while the dialog still has focus, and the dialog closes afterwards.
        <dialog open>
          <button type="button" autoFocus onClick={() => remove(asking)}>
            Confirm
          </button>
          <button type="button" onClick={() => setAsking(null)}>
            Close
          </button>
        </dialog>
      ) : null}
    </>
  );
}

const renderList = (props?: Parameters<typeof Harness>[0]) =>
  render(<Harness {...props} />, { wrapper: MemoryRouter });

const link = (id: string) => screen.getByRole("link", { name: `card ${id}` });

async function pressRemove(user: ReturnType<typeof userEvent.setup>, id: string) {
  screen.getByRole("button", { name: `Remove ${id}` }).focus();
  await user.keyboard("{Enter}");
}

describe("useKeepListFocus", () => {
  it("moves a keyboard user to the next card", async () => {
    const user = userEvent.setup();
    renderList();
    await pressRemove(user, "b");
    expect(link("c")).toHaveFocus();
  });

  it("moves to the previous card when the last one goes, then to the list heading", async () => {
    const user = userEvent.setup();
    renderList({ ids: ["a", "b"] });
    await pressRemove(user, "b");
    expect(link("a")).toHaveFocus();
    await pressRemove(user, "a");
    expect(screen.getByRole("heading", { name: "Things" })).toHaveFocus();
  });

  it("waits for a dialog that holds focus to close", async () => {
    const user = userEvent.setup();
    renderList({ confirm: true });
    await pressRemove(user, "a");
    screen.getByRole("button", { name: "Confirm" }).focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "Confirm" })).toHaveFocus();
    screen.getByRole("button", { name: "Close" }).focus();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(link("b")).toHaveFocus());
  });

  it("forgets the row once focus moves elsewhere on the page", async () => {
    renderList();
    link("a").focus();
    const elsewhere = screen.getByRole("button", { name: "Elsewhere" });
    elsewhere.focus();
    elsewhere.blur();
    // A later refresh drops the row; fireEvent.click leaves focus where it is.
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(document.body).toHaveFocus();
  });

  it("moves a mouse user's place too", async () => {
    const user = userEvent.setup();
    renderList();
    await user.click(screen.getByRole("button", { name: "Remove b" }));
    expect(link("c")).toHaveFocus();
  });

  it("forgets the row once the user presses on something that takes no focus", () => {
    renderList();
    link("a").focus();
    link("a").blur();
    fireEvent.pointerDown(screen.getByRole("heading", { name: "Things" }));
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(document.body).toHaveFocus();
  });

  it("focuses the record that took the place of one deleted on its own page", () => {
    removedRecordBackState("b", { from: "/", pager: { ids: ["a", "b", "c"] } });
    renderList({ ids: ["a", "c"] });
    expect(link("c")).toHaveFocus();
  });

  it("waits for a cached list to drop the deleted record", () => {
    removedRecordBackState("a", { from: "/", pager: { ids: ["a", "b"] } });
    renderList({ ids: ["a", "b"] });
    expect(document.body).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(link("b")).toHaveFocus();
  });

  it("drops the deleted record once the user does something else", () => {
    removedRecordBackState("b", { from: "/", pager: { ids: ["a", "b", "c"] } });
    fireEvent.keyDown(document, { key: "Tab" });
    renderList({ ids: ["a", "c"] });
    expect(document.body).toHaveFocus();
  });

  it("ignores a record deleted from another list", () => {
    removedRecordBackState("b", { from: "/debts?tab=balances", pager: { ids: ["a", "b", "c"] } });
    renderList({ ids: ["a", "c"] });
    expect(document.body).toHaveFocus();
  });

  it("marks the restored focus until it moves on, so a ring is drawn", async () => {
    const user = userEvent.setup();
    renderList();
    await user.click(screen.getByRole("button", { name: "Remove b" }));
    expect(link("c")).toHaveAttribute("data-focus-restored");
    screen.getByRole("button", { name: "Elsewhere" }).focus();
    expect(link("c")).not.toHaveAttribute("data-focus-restored");
  });

  it("focuses the row rather than a button that acts on Enter", async () => {
    const user = userEvent.setup();
    function Requests() {
      const [rows, setRows] = useState(["a", "b"]);
      return (
        <ListView
          title="Requests"
          items={rows}
          rowKey={(id) => id}
          emptyText="Nothing here"
          renderItem={(id) => (
            <button type="button" onClick={() => setRows(rows.filter((row) => row !== id))}>
              Approve {id}
            </button>
          )}
        />
      );
    }
    render(<Requests />);
    await user.click(screen.getByRole("button", { name: "Approve a" }));
    expect(screen.getByRole("button", { name: "Approve b" }).closest("[data-list-row]")).toHaveFocus();
  });

  it("does not pull the page back once the user has scrolled", () => {
    const focus = vi.spyOn(HTMLElement.prototype, "focus");
    removedRecordBackState("b", { from: "/", pager: { ids: ["a", "b", "c"] } });
    fireEvent.wheel(document);
    renderList({ ids: ["a", "c"] });
    expect(focus).toHaveBeenLastCalledWith({ preventScroll: true });
    focus.mockRestore();
  });
});
