import { useRef, useState } from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { visibleGroups } from "../model/nav-items";
import { NavDrawer } from "./NavDrawer";

afterEach(cleanup);

const user = { fullName: "Иванов Иван Иванович", role: "разработчик, администратор", initials: "ИИ" };

function Harness({ onLogout = () => {}, initialOpen = false, fullName = user.fullName }: { onLogout?: () => void; initialOpen?: boolean; fullName?: string }) {
  const [open, setOpen] = useState(initialOpen);
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <MemoryRouter initialEntries={["/requests"]}>
      <button ref={ref} type="button" onClick={() => setOpen(true)}>
        Меню
      </button>
      <NavDrawer
        open={open}
        onClose={() => setOpen(false)}
        groups={visibleGroups(["developer", "admin"], () => false)}
        counts={{ "/queue": 3, "/admin/employees": 2 }}
        user={{ ...user, fullName }}
        onLogout={onLogout}
        id="nav-drawer"
      />
    </MemoryRouter>
  );
}

describe("NavDrawer", () => {
  it("renders nothing while closed", () => {
    render(<Harness />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("is a modal dialog in the body portal with a 280px panel and the scrim", async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: "Меню" }));
    const dialog = screen.getByRole("dialog", { name: "Меню" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.id).toBe("nav-drawer");
    expect(dialog.className).toContain("w-[280px]");
    expect(dialog.className).toContain("max-w-[calc(100vw-56px)]");
    expect(dialog.className).toContain("shadow-card");
    expect(dialog.className).toContain("h-dvh");
    const scrim = screen.getByTestId("nav-drawer-scrim");
    expect(scrim.className).toContain("bg-ink/50");
    expect(scrim.className).toContain("fixed");
    expect(scrim.className).toContain("inset-0");
    expect(scrim.parentElement).toBe(document.body);
  });

  it("contains the brand, the close button, the sections nav with the queue count and the user block", async () => {
    const onLogout = vi.fn();
    render(<Harness onLogout={onLogout} />);
    await userEvent.click(screen.getByRole("button", { name: "Меню" }));
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Портал разработки")).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Закрыть меню" })).toBeTruthy();
    const nav = within(dialog).getByRole("navigation", { name: "Разделы" });
    expect(within(nav).getByRole("link", { name: /Очередь/ }).textContent).toContain("3");
    expect(within(dialog).getByText(user.fullName)).toBeTruthy();
    await userEvent.click(within(dialog).getByRole("button", { name: "Выйти" }));
    expect(onLogout).toHaveBeenCalledTimes(1);
  });

  it("long name does not widen the panel (truncated) and logout stays available", async () => {
    render(<Harness fullName={"Очень-Длинная-Фамилия-Без-Пробелов Имя Отчество-Тоже-Очень-Длинное"} />);
    await userEvent.click(screen.getByRole("button", { name: "Меню" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog.className).toContain("overflow-x-hidden");
    expect(within(dialog).getByRole("button", { name: "Выйти" })).toBeTruthy();
  });

  it("moves focus into the panel, Esc closes and focus returns to the opener", async () => {
    render(<Harness />);
    const opener = screen.getByRole("button", { name: "Меню" });
    opener.focus();
    await userEvent.click(opener);
    const dialog = screen.getByRole("dialog");
    expect(dialog.contains(document.activeElement)).toBe(true);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("click on the scrim closes, click on the panel does not", async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: "Меню" }));
    await userEvent.click(screen.getByRole("dialog"));
    expect(screen.getByRole("dialog")).toBeTruthy();
    await userEvent.click(screen.getByTestId("nav-drawer-scrim"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("the close button closes", async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: "Меню" }));
    await userEvent.click(screen.getByRole("button", { name: "Закрыть меню" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a click on a section calls onClose", async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: "Меню" }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("link", { name: /Каталог/ }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Tab after the last element goes to the first, Shift+Tab from the first goes to the last", async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: "Меню" }));
    const dialog = screen.getByRole("dialog");
    const close = within(dialog).getByRole("button", { name: "Закрыть меню" });
    const logout = within(dialog).getByRole("button", { name: "Выйти" });
    logout.focus();
    await userEvent.tab();
    expect(document.activeElement).not.toBe(document.body);
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(dialog.querySelector("a[href], button"));
    close.focus();
    await userEvent.tab({ shift: true });
    expect(document.activeElement).toBe(logout);
  });

  it("locks the body scroll while open and releases it after closing", async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole("button", { name: "Меню" }));
    expect(document.body.style.overflow).toBe("hidden");
    await userEvent.keyboard("{Escape}");
    expect(document.body.style.overflow).not.toBe("hidden");
  });

  it("lists Роли for an admin in the drawer", () => {
    render(<Harness initialOpen />);
    const link = within(screen.getByRole("dialog")).getByRole("link", { name: /Роли/ });
    expect(link.getAttribute("href")).toBe("/admin/roles");
  });
});
