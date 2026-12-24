import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "../../tests/utils/renderWithProviders";
import { MobileBottomNav } from "../../layout/components/MobileBottomNav";
import { ActionMenu, ActionMenuItem } from "../ActionMenu";

function renderMenu() {
  return renderWithProviders(
    <ActionMenu label="Row actions">
      <ActionMenuItem onClick={vi.fn()}>Edit</ActionMenuItem>
      <ActionMenuItem variant="danger" onClick={vi.fn()}>
        Delete
      </ActionMenuItem>
    </ActionMenu>
  );
}

describe("ActionMenu", () => {
  it("is closed by default, hiding its menu items", () => {
    renderMenu();
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Row actions" })).toHaveAttribute(
      "aria-expanded",
      "false"
    );
  });

  it("opens the menu when the trigger is clicked", async () => {
    const user = userEvent.setup();
    renderMenu();

    await user.click(screen.getByRole("button", { name: "Row actions" }));

    expect(screen.getByRole("menu")).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Edit" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Row actions" })).toHaveAttribute(
      "aria-expanded",
      "true"
    );
  });

  it("toggles closed when the trigger is clicked again", async () => {
    const user = userEvent.setup();
    renderMenu();

    const trigger = screen.getByRole("button", { name: "Row actions" });
    await user.click(trigger);
    await user.click(trigger);

    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("closes when an item inside the menu is clicked", async () => {
    const user = userEvent.setup();
    renderMenu();

    await user.click(screen.getByRole("button", { name: "Row actions" }));
    await user.click(screen.getByRole("menuitem", { name: "Edit" }));

    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("closes when clicking outside the menu", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <div>
        <ActionMenu label="Row actions">
          <ActionMenuItem onClick={vi.fn()}>Edit</ActionMenuItem>
        </ActionMenu>
        <button>Outside</button>
      </div>
    );

    await user.click(screen.getByRole("button", { name: "Row actions" }));
    expect(screen.getByRole("menu")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Outside" }));

    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("stays open when pressing inside the menu", async () => {
    const user = userEvent.setup();
    renderMenu();

    await user.click(screen.getByRole("button", { name: "Row actions" }));
    await user.pointer({
      keys: "[MouseLeft>]",
      target: screen.getByRole("menu")
    });

    expect(screen.getByRole("menu")).toBeInTheDocument();
  });

  it("closes on Escape", async () => {
    const user = userEvent.setup();
    renderMenu();

    await user.click(screen.getByRole("button", { name: "Row actions" }));
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });
});

describe("ActionMenuItem", () => {
  it("calls onClick when clicked", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    renderWithProviders(
      <ActionMenu label="Row actions">
        <ActionMenuItem onClick={onClick}>Edit</ActionMenuItem>
      </ActionMenu>
    );

    await user.click(screen.getByRole("button", { name: "Row actions" }));
    await user.click(screen.getByRole("menuitem", { name: "Edit" }));

    expect(onClick).toHaveBeenCalledOnce();
  });

  it("applies danger styling when variant='danger'", async () => {
    const user = userEvent.setup();
    renderMenu();

    await user.click(screen.getByRole("button", { name: "Row actions" }));

    expect(screen.getByRole("menuitem", { name: "Delete" })).toHaveClass(
      "text-coral"
    );
  });

  it("is disabled when the disabled prop is set", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <ActionMenu label="Row actions">
        <ActionMenuItem disabled onClick={vi.fn()}>
          Edit
        </ActionMenuItem>
      </ActionMenu>
    );

    await user.click(screen.getByRole("button", { name: "Row actions" }));

    expect(screen.getByRole("menuitem", { name: "Edit" })).toBeDisabled();
  });
});

describe("ActionMenu placement", () => {
  afterEach(() => vi.restoreAllMocks());

  async function openAt(triggerTop: number, insets = false) {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
      function (this: Element) {
        const inset = this.getAttribute("data-viewport-inset");
        if (inset) {
          // A 60px header and, below `lg`, a 65px bottom bar.
          return (
            inset === "top"
              ? { top: 0, bottom: 60, height: 60 }
              : { top: window.innerHeight - 65, height: 65 }
          ) as DOMRect;
        }
        const isMenu = this.getAttribute("role") === "menu";
        return {
          top: isMenu ? triggerTop + 44 : triggerTop,
          bottom: isMenu ? triggerTop + 144 : triggerTop + 36,
          height: isMenu ? 100 : 36
        } as DOMRect;
      }
    );
    const user = userEvent.setup();
    renderWithProviders(
      <>
        {insets ? (
          <>
            <header data-viewport-inset="top" />
            <MobileBottomNav
              isDrawerOpen={false}
              onNavigate={vi.fn()}
              onToggleDrawer={vi.fn()}
            />
          </>
        ) : null}
        <ActionMenu label="Row actions">
          <ActionMenuItem onClick={vi.fn()}>Edit</ActionMenuItem>
        </ActionMenu>
      </>
    );
    await user.click(screen.getByRole("button", { name: "Row actions" }));
    return screen.getByRole("menu");
  }

  it("opens downwards when it fits below the trigger", async () => {
    expect(await openAt(100)).toHaveClass("top-full");
  });

  it("opens upwards when the bottom navigation would cover it", async () => {
    expect(await openAt(window.innerHeight - 190, true)).toHaveClass(
      "bottom-full"
    );
  });

  it("stays downwards when opening upwards would go under the header", async () => {
    // 140px above the trigger fits the 100px menu, but not below a 60px header.
    vi.stubGlobal("innerHeight", 260);
    expect(await openAt(140, true)).toHaveClass("top-full");
    vi.unstubAllGlobals();
  });

  it("opens upwards when it would pass the bottom of the viewport", async () => {
    expect(await openAt(window.innerHeight - 40)).toHaveClass("bottom-full");
  });
});

describe("ActionMenu focus", () => {
  it("gives focus back to the trigger when an item is chosen", async () => {
    const user = userEvent.setup();
    renderMenu();

    await user.click(screen.getByRole("button", { name: "Row actions" }));
    await user.click(screen.getByRole("menuitem", { name: "Edit" }));

    expect(screen.getByRole("button", { name: "Row actions" })).toHaveFocus();
  });
});
