import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { visibleGroups } from "../model/nav-items";
import { NavSectionList } from "./NavSectionList";

afterEach(cleanup);

type Variant = "expanded" | "collapsed" | "drawer";

function setup(opts: { variant?: Variant; roles?: string[]; queueCount?: number; employeesCount?: number; path?: string; onNavigate?: () => void } = {}) {
  const { variant = "expanded", roles = ["developer", "admin"], queueCount = 0, employeesCount = 0, path = "/requests", onNavigate } = opts;
  return render(
    <MemoryRouter initialEntries={[path]}>
      <NavSectionList groups={visibleGroups(roles, () => false)} variant={variant} counts={{ "/queue": queueCount, "/admin/employees": employeesCount }} onNavigate={onNavigate} />
    </MemoryRouter>,
  );
}

describe("NavSectionList", () => {
  it("renders a labelled list per group", () => {
    setup();
    expect(screen.getByRole("list", { name: "Основное" })).toBeTruthy();
    expect(screen.getByRole("list", { name: "Разработка" })).toBeTruthy();
    expect(screen.getByRole("list", { name: "Администрирование" })).toBeTruthy();
  });

  it("shows captions of the groups with a caption in expanded and drawer, none for the main group", () => {
    for (const variant of ["expanded", "drawer"] as const) {
      const { container, unmount } = setup({ variant });
      expect(screen.getByText("Разработка")).toBeTruthy();
      expect(screen.getByText("Администрирование")).toBeTruthy();
      expect(screen.queryByText("Основное")).toBeNull();
      expect(container.querySelectorAll("p").length).toBe(2);
      unmount();
    }
  });

  it("replaces captions with dividers in collapsed and shows only icons", () => {
    const { container } = setup({ variant: "collapsed" });
    expect(screen.queryByText("Разработка")).toBeNull();
    expect(container.querySelectorAll("[data-divider]").length).toBe(2);
    expect(screen.queryByText("Мои заявки", { selector: "span:not([role=tooltip])" })).toBeNull();
    expect(screen.getByRole("link", { name: "Мои заявки" }).getAttribute("href")).toBe("/requests");
  });

  it("exposes a css tooltip with the section name in collapsed", () => {
    setup({ variant: "collapsed" });
    const link = screen.getByRole("link", { name: "Навыки" });
    const tip = link.parentElement!.querySelector("[role=tooltip]");
    expect(tip?.textContent).toBe("Навыки");
  });

  it("hides every icon from assistive tech", () => {
    for (const variant of ["expanded", "collapsed", "drawer"] as const) {
      const { container, unmount } = setup({ variant, queueCount: 3 });
      const svgs = container.querySelectorAll("svg");
      expect(svgs.length).toBe(12);
      svgs.forEach((s) => expect(s.getAttribute("aria-hidden")).toBe("true"));
      unmount();
    }
  });

  it("shows the queue counter only when the count is positive", () => {
    setup({ queueCount: 3 });
    expect(within(screen.getByRole("link", { name: /Очередь/ })).getByText("3")).toBeTruthy();
    cleanup();
    setup({ queueCount: 0 });
    expect(within(screen.getByRole("link", { name: "Очередь" })).queryByText("0")).toBeNull();
  });

  it("counts the queue and the employees independently", () => {
    setup({ queueCount: 3, employeesCount: 2 });
    expect(within(screen.getByRole("link", { name: /Очередь/ })).getByText("3")).toBeTruthy();
    expect(within(screen.getByRole("link", { name: /Сотрудники/ })).getByText("2")).toBeTruthy();
    cleanup();
    setup({ queueCount: 0, employeesCount: 2 });
    expect(within(screen.getByRole("link", { name: "Очередь" })).queryByText("2")).toBeNull();
    expect(within(screen.getByRole("link", { name: /Сотрудники/ })).getByText("2")).toBeTruthy();
    cleanup();
    setup({ employeesCount: 0 });
    expect(screen.getByRole("link", { name: "Сотрудники" })).toBeTruthy();
  });

  it("names the employees counter in requests when collapsed", () => {
    setup({ variant: "collapsed", employeesCount: 2 });
    expect(screen.getByRole("link", { name: "Сотрудники, 2 запроса" })).toBeTruthy();
  });

  it("puts the count into the accessible name in collapsed, with declension", () => {
    const names: Array<[number, string]> = [
      [1, "Очередь, 1 заявка"],
      [3, "Очередь, 3 заявки"],
      [5, "Очередь, 5 заявок"],
      [12, "Очередь, 12 заявок"],
      [21, "Очередь, 21 заявка"],
    ];
    for (const [count, name] of names) {
      const { unmount } = setup({ variant: "collapsed", queueCount: count });
      expect(screen.getByRole("link", { name })).toBeTruthy();
      unmount();
    }
    setup({ variant: "collapsed", queueCount: 0 });
    expect(screen.getByRole("link", { name: "Очередь" })).toBeTruthy();
  });

  it("marks the current section and keeps support inactive on the bug queue", () => {
    setup({ path: "/bugs/queue" });
    expect(screen.getByRole("link", { name: "Баги" }).getAttribute("aria-current")).toBe("page");
    const support = screen.getByRole("link", { name: "Поддержка" });
    expect(support.getAttribute("aria-current")).toBeNull();
    expect(screen.getByRole("link", { name: "Баги" }).className).toContain("bg-brand-red-soft");
    expect(screen.getByRole("link", { name: "Баги" }).className).toContain("text-brand-red");
  });

  it("calls onNavigate when a link is clicked", async () => {
    const onNavigate = vi.fn();
    setup({ variant: "drawer", onNavigate });
    await userEvent.click(screen.getByRole("link", { name: "Каталог" }));
    expect(onNavigate).toHaveBeenCalledTimes(1);
  });

  it("renders only the main group for an employee", () => {
    setup({ roles: [] });
    expect(screen.queryByRole("list", { name: "Разработка" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Очередь" })).toBeNull();
  });
});
