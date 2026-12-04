import { describe, expect, it } from "vitest";
import { isItemActive, roleLabel, visibleGroups, type NavItem } from "./nav-items";

const noRight = () => false;
const monitorRight = (p: string) => p === "site_monitor.read";
const keys = (roles: string[], can: (p: string) => boolean = noRight) => visibleGroups(roles, can).map((g) => g.key);

describe("visibleGroups", () => {
  it("сотрудник видит только основную группу", () => {
    expect(keys([])).toEqual(["main"]);
    expect(keys(["employee"])).toEqual(["main"]);
  });
  it("developer добавляет Разработку, admin — Администрирование", () => {
    expect(keys(["developer"])).toEqual(["main", "developer"]);
    expect(keys(["admin"])).toEqual(["main", "admin"]);
    expect(keys(["developer", "admin"])).toEqual(["main", "developer", "admin"]);
  });
  it("группа Сайт — только при праве site_monitor.read, между Основным и Разработкой", () => {
    expect(keys([], monitorRight)).toEqual(["main", "monitoring"]);
    expect(keys(["developer"], monitorRight)).toEqual(["main", "monitoring", "developer"]);
    expect(keys(["developer"])).toEqual(["main", "developer"]);
    expect(keys(["admin"])).toEqual(["main", "admin"]);
    expect(keys(["developer", "admin"], monitorRight)).toEqual(["main", "monitoring", "developer", "admin"]);
    const monitoring = visibleGroups([], monitorRight)[1];
    expect(monitoring.ariaLabel).toBe("Сайт");
    expect(monitoring.caption).toBe("Сайт");
    expect(monitoring.items).toEqual([{ to: "/site-monitor", label: "Монитор сайта", icon: "scan-search" }]);
  });
  it("пункт Ценовая политика — только при праве catalog.edit: ссылка на редактор backend в новой вкладке", () => {
    const priceRight = (p: string) => p === "catalog.edit";
    expect(visibleGroups([], noRight)[0].items.some((i) => i.label === "Ценовая политика")).toBe(false);
    const [main] = visibleGroups([], priceRight);
    expect(keys([], priceRight)).toEqual(["main"]);
    const item = main.items[main.items.length - 1];
    expect(item).toMatchObject({ label: "Ценовая политика", icon: "table", external: true });
    expect(item.to).toMatch(/\/catalog-editor$/);
    expect(main.items).toHaveLength(6);
  });
  it("подписи, aria-label и адреса групп", () => {
    const [main, dev, admin] = visibleGroups(["developer", "admin"], noRight);
    expect(main.caption).toBeNull();
    expect(main.ariaLabel).toBe("Основное");
    expect(main.items.map((i) => [i.to, i.label])).toEqual([
      ["/ideas/new", "Новая идея"],
      ["/requests", "Мои заявки"],
      ["/catalog", "Каталог"],
      ["/roadmap", "Роадмап"],
      ["/bugs", "Поддержка"],
    ]);
    expect(main.items[4].excludePath).toBe("/bugs/queue");
    expect(dev.caption).toBe("Разработка");
    expect(dev.items.map((i) => [i.to, i.label])).toEqual([
      ["/queue", "Очередь"],
      ["/skills", "Навыки"],
      ["/bugs/queue", "Баги"],
      ["/archive", "Архив"],
    ]);
    expect(admin.caption).toBe("Администрирование");
    expect(admin.items.map((i) => [i.to, i.label])).toEqual([
      ["/admin/employees", "Сотрудники"],
      ["/admin/departments", "Отделы"],
      ["/admin/roles", "Роли"],
    ]);
    expect(admin.items[2].icon).toBe("shield-check");
  });
  it("у каждого пункта есть строковый ключ иконки", () => {
    for (const g of visibleGroups(["developer", "admin"], noRight))
      for (const i of g.items) expect(typeof i.icon).toBe("string");
  });
});

describe("roleLabel", () => {
  it("формирует подпись роли", () => {
    expect(roleLabel([])).toBe("сотрудник");
    expect(roleLabel(["developer"])).toBe("разработчик");
    expect(roleLabel(["admin"])).toBe("администратор");
    expect(roleLabel(["developer", "admin"])).toBe("разработчик, администратор");
  });
});

describe("isItemActive", () => {
  const monitor: NavItem = { to: "/site-monitor", label: "Монитор сайта", icon: "scan-search" };
  it("пункт Монитор сайта активен по префиксу /site-monitor", () => {
    expect(isItemActive(monitor, "/site-monitor")).toBe(true);
    expect(isItemActive(monitor, "/site-monitor/2026-11-26")).toBe(true);
    expect(isItemActive(monitor, "/site-monitorX")).toBe(false);
  });

  const requests: NavItem = { to: "/requests", label: "Мои заявки", icon: "list-checks" };
  const support: NavItem = { to: "/bugs", label: "Поддержка", icon: "life-buoy", excludePath: "/bugs/queue" };
  const bugs: NavItem = { to: "/bugs/queue", label: "Баги", icon: "bug" };

  it("совпадение и вложенные пути", () => {
    expect(isItemActive(requests, "/requests")).toBe(true);
    expect(isItemActive(requests, "/requests/42")).toBe(true);
    expect(isItemActive(support, "/bugs/7")).toBe(true);
  });
  it("excludePath и его вложенные пути", () => {
    expect(isItemActive(support, "/bugs/queue")).toBe(false);
    expect(isItemActive(support, "/bugs/queue/5")).toBe(false);
    expect(isItemActive(bugs, "/bugs/queue")).toBe(true);
    expect(isItemActive(bugs, "/bugs/queue/5")).toBe(true);
  });
  it("без ложных совпадений по префиксу", () => {
    expect(isItemActive(requests, "/requestsX")).toBe(false);
    expect(isItemActive(requests, "/catalog")).toBe(false);
  });
});
