import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useNavigate } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSessionStore } from "@/features/auth";
import type { Profile } from "@/lib/schemas";
import { json, queryWrapper, stubFetch } from "@/test/helpers";
import { NavMenu } from "./NavMenu";

const employee: Profile = {
  id: "u1",
  login: "ivan",
  mustChangePassword: false,
  roles: [],
  fullName: "ivan",
  lastName: null,
  firstName: null,
  middleName: null,
  position: null,
  department: null,
};
const developer: Profile = { ...employee, login: "dev", roles: ["developer"] };
const admin: Profile = { ...employee, login: "adm", roles: ["admin"] };
const both: Profile = { ...employee, login: "both", roles: ["developer", "admin"] };
const withMonitor = (p: Profile): Profile => ({ ...p, permissions: [{ permission: "site_monitor.read" }] });
const named = (p: Profile): Profile => ({
  ...p,
  lastName: "Котова",
  firstName: "Анна",
  middleName: "Сергеевна",
  fullName: "Котова Анна Сергеевна",
});

beforeEach(() => {
  useSessionStore.setState(useSessionStore.getInitialState());
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function GoTo({ to }: { to: string }) {
  const navigate = useNavigate();
  return <button onClick={() => navigate(to)}>go-{to}</button>;
}

function renderMenu(profile: Profile, opts: { collapsed?: boolean; path?: string; employeesCount?: number } = {}) {
  useSessionStore.getState().signIn("tok", profile);
  const Wrapper = queryWrapper();
  render(
    <Wrapper>
      <MemoryRouter initialEntries={[opts.path ?? "/requests"]}>
        <NavMenu collapsed={opts.collapsed ?? false} onToggleCollapsed={() => {}} employeesCount={opts.employeesCount} />
        <GoTo to="/catalog" />
      </MemoryRouter>
    </Wrapper>,
  );
}

const queuePage = { items: [], total: 3, limit: 20, page: 0 };
const sidebar = () => screen.getByRole("navigation", { name: "Разделы" });
const linkNames = () =>
  within(sidebar())
    .getAllByRole("link")
    .map((l) => l.textContent?.replace(/\d+$/, ""));

describe("NavMenu", () => {
  it("shows the common sections to an employee and no queue request", () => {
    const { calls } = stubFetch(() => json(queuePage));
    renderMenu(employee);
    expect(linkNames()).toEqual(["Новая идея", "Мои заявки", "Каталог", "Роадмап", "Поддержка"]);
    expect(calls).toHaveLength(0);
  });

  it("adds the developer group for a developer", () => {
    stubFetch(() => json(queuePage));
    renderMenu(developer);
    expect(linkNames()).toEqual([
      "Новая идея", "Мои заявки", "Каталог", "Роадмап", "Поддержка", "Очередь", "Навыки", "Баги", "Архив",
    ]);
    expect(screen.getByRole("list", { name: "Разработка" })).toBeTruthy();
  });

  it("shows an administrator the common and the admin groups only, without a queue request", () => {
    const { calls } = stubFetch(() => json(queuePage));
    renderMenu(admin);
    expect(linkNames()).toEqual([
      "Новая идея", "Мои заявки", "Каталог", "Роадмап", "Поддержка", "Сотрудники", "Отделы", "Роли",
    ]);
    expect(calls).toHaveLength(0);
  });

  it("shows both groups to a user with both roles", () => {
    stubFetch(() => json(queuePage));
    renderMenu(both);
    expect(linkNames()).toHaveLength(12);
    expect(screen.getByRole("list", { name: "Разработка" })).toBeTruthy();
    expect(screen.getByRole("list", { name: "Администрирование" })).toBeTruthy();
  });

  it("shows the «Сайт» group between common and developer groups only with site_monitor.read", () => {
    stubFetch(() => json(queuePage));
    renderMenu(withMonitor(developer));
    expect(linkNames()).toEqual([
      "Новая идея", "Мои заявки", "Каталог", "Роадмап", "Поддержка", "Монитор сайта", "Очередь", "Навыки", "Баги", "Архив",
    ]);
    expect(screen.getByRole("list", { name: "Сайт" })).toBeTruthy();
    cleanup();
    renderMenu(developer);
    expect(screen.queryByRole("list", { name: "Сайт" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Монитор сайта" })).toBeNull();
  });

  it("marks «Монитор сайта» active on a report address", () => {
    renderMenu(withMonitor(employee), { path: "/site-monitor/2026-11-26" });
    expect(screen.getByRole("link", { name: "Монитор сайта" }).getAttribute("aria-current")).toBe("page");
  });

  it("marks the current section with aria-current", () => {
    renderMenu(employee, { path: "/catalog" });
    expect(screen.getByRole("link", { name: "Каталог" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "Мои заявки" }).getAttribute("aria-current")).toBeNull();
  });

  it("shows the queue size next to the queue link", async () => {
    const { calls } = stubFetch(() => json(queuePage));
    renderMenu(developer);
    expect(await screen.findByText("3")).toBeTruthy();
    expect(calls[0]).toMatchObject({ method: "GET", path: "/portal/queue" });
  });

  it("shows the open reset requests next to «Сотрудники», and nothing without the prop", () => {
    renderMenu(admin, { employeesCount: 2 });
    expect(within(screen.getByRole("link", { name: /Сотрудники/ })).getByText("2")).toBeTruthy();
    cleanup();
    renderMenu(admin);
    expect(screen.getByRole("link", { name: "Сотрудники" }).textContent).toBe("Сотрудники");
  });

  it("shows no counter for an empty queue", async () => {
    const { calls } = stubFetch(() => json({ ...queuePage, total: 0 }));
    renderMenu(developer);
    await vi.waitFor(() => expect(calls.length).toBeGreaterThan(0));
    expect(screen.queryByText("0")).toBeNull();
  });

  it("shows no counter when the queue request fails", async () => {
    const { calls } = stubFetch(() => json({ message: "boom" }, 500));
    renderMenu(developer);
    await vi.waitFor(() => expect(calls.length).toBeGreaterThan(0));
    expect(within(sidebar()).getByRole("link", { name: "Очередь" }).textContent).toBe("Очередь");
  });

  it("shows the full name with initials, or the login for a user without a full name", () => {
    renderMenu(named(admin));
    expect(screen.getAllByText("Котова Анна Сергеевна").length).toBeGreaterThan(0);
    expect(screen.queryByText("adm")).toBeNull();
    expect(screen.getAllByText("КА").length).toBeGreaterThan(0);
    cleanup();
    renderMenu({ ...employee, login: "user10", fullName: "user10" });
    expect(screen.getAllByText("user10").length).toBeGreaterThan(0);
    expect(screen.getAllByText("US").length).toBeGreaterThan(0);
  });

  it("labels the roles of the user", () => {
    stubFetch(() => json(queuePage));
    renderMenu(both);
    expect(screen.getByText("разработчик, администратор")).toBeTruthy();
  });

  it("logout revokes the session, also from the collapsed panel", async () => {
    const { calls } = stubFetch(() => json({}));
    renderMenu(employee, { collapsed: true });
    await userEvent.click(screen.getByRole("button", { name: "Выйти" }));
    await vi.waitFor(() => expect(useSessionStore.getState().status).toBe("signedOut"));
    expect(calls[0]).toMatchObject({ method: "POST", path: "/auth/logout" });
  });

  it("returns focus to the Меню button after Esc even when the click did not focus it (Safari)", () => {
    stubFetch(() => json(queuePage));
    renderMenu(employee);
    const button = screen.getByRole("button", { name: "Меню" });
    expect(document.activeElement).toBe(document.body);
    fireEvent.click(button);
    expect(screen.getByRole("dialog", { name: "Меню" })).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Меню" })).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("opens the drawer with the Меню button and closes it after a navigation", async () => {
    renderMenu(employee);
    expect(screen.queryByRole("dialog", { name: "Меню" })).toBeNull();
    const button = screen.getByRole("button", { name: "Меню" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    await userEvent.click(button);
    const drawer = screen.getByRole("dialog", { name: "Меню" });
    expect(button.getAttribute("aria-expanded")).toBe("true");
    await userEvent.click(within(drawer).getByRole("link", { name: "Каталог" }));
    expect(screen.queryByRole("dialog", { name: "Меню" })).toBeNull();
  });
});
