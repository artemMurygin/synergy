import { useState } from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { visibleGroups } from "../model/nav-items";
import { SidebarNav } from "./SidebarNav";

afterEach(cleanup);

const user = { fullName: "Иванов Иван Иванович", role: "разработчик, администратор", initials: "ИИ" };

function Path() {
  return <output data-testid="path">{useLocation().pathname}</output>;
}

function setup(opts: { roles?: string[]; collapsed?: boolean; queueCount?: number; onToggle?: () => void; path?: string } = {}) {
  const { roles = ["developer", "admin"], collapsed = false, queueCount = 0, onToggle = () => {}, path = "/catalog" } = opts;
  return render(
    <MemoryRouter initialEntries={[path]}>
      <SidebarNav
        id="sidebar"
        groups={visibleGroups(roles, () => false)}
        collapsed={collapsed}
        onToggleCollapsed={onToggle}
        counts={{ "/queue": queueCount }}
        user={user}
        onLogout={() => {}}
      />
      <Path />
    </MemoryRouter>,
  );
}

describe("SidebarNav", () => {
  it("developer + admin: three groups in nav 'Разделы'", () => {
    setup();
    const nav = screen.getByRole("navigation", { name: "Разделы" });
    expect(within(nav).getAllByRole("list").length).toBe(3);
    expect(within(nav).getByText("Разработка")).toBeTruthy();
    expect(within(nav).getByText("Администрирование")).toBeTruthy();
  });

  it("employee without roles: only the common group without captions", () => {
    setup({ roles: [] });
    const nav = screen.getByRole("navigation", { name: "Разделы" });
    expect(within(nav).getAllByRole("list").length).toBe(1);
    expect(nav.querySelectorAll("p").length).toBe(0);
  });

  it("header and user block are outside the scrolling nav, which scrolls alone", () => {
    setup();
    const nav = screen.getByRole("navigation", { name: "Разделы" });
    expect(nav.className).toContain("overflow-y-auto");
    expect(nav.className).toContain("min-h-0");
    expect(nav.contains(screen.getByRole("button", { name: "Свернуть меню" }))).toBe(false);
    expect(nav.contains(screen.getByRole("button", { name: "Выйти" }))).toBe(false);
    expect(screen.getByText(user.fullName)).toBeTruthy();
  });

  it("the brand link leads to 'Мои заявки'", async () => {
    setup();
    const brand = screen.getByRole("link", { name: /Портал разработки/ });
    expect(brand.getAttribute("href")).toBe("/requests");
    await userEvent.click(brand);
    expect(screen.getByTestId("path").textContent).toBe("/requests");
  });

  it("expanded toggle: aria-expanded=true, aria-controls and calls onToggleCollapsed on Tab+Enter", async () => {
    const onToggle = vi.fn();
    setup({ onToggle });
    const toggle = screen.getByRole("button", { name: "Свернуть меню" });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(toggle.getAttribute("aria-controls")).toBe("sidebar");
    await userEvent.tab();
    await userEvent.tab();
    expect(document.activeElement).toBe(toggle);
    await userEvent.keyboard("{Enter}");
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("collapsed: icon links with accessible names, count mark, brand is the mark only, toggle 'Развернуть меню'", async () => {
    const onToggle = vi.fn();
    setup({ collapsed: true, queueCount: 3, onToggle });
    expect(screen.queryByText("Портал разработки")).toBeNull();
    const brand = screen.getByRole("link", { name: "Портал разработки" });
    expect(brand.getAttribute("href")).toBe("/requests");
    expect(screen.getByRole("link", { name: "Каталог" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Очередь, 3 заявки" })).toBeTruthy();
    expect(screen.getByText("3")).toBeTruthy();
    expect(screen.queryByText(user.role)).toBeNull();
    const toggle = screen.getByRole("button", { name: "Развернуть меню" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.getAttribute("aria-controls")).toBe("sidebar");
    toggle.focus();
    await userEvent.keyboard("{Enter}");
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("the panel has the given id", () => {
    const { container } = setup();
    expect(container.querySelector("#sidebar")).toBeTruthy();
  });

  it("admin sees the item Роли after Отделы, others do not", () => {
    setup({});
    const labels = screen.getAllByRole("link").map((l) => l.textContent);
    expect(labels.indexOf("Роли")).toBe(labels.indexOf("Отделы") + 1);
    cleanup();
    setup({ roles: ["developer"] });
    expect(screen.queryByRole("link", { name: /Роли/ })).toBeNull();
  });
});
