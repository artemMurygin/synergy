import type { Permission } from "@/features/auth";
import { apiUrl } from "@/lib/api-client";

/** Key of a nav icon; the shell maps it to a glyph, so the model stays free of JSX. */
export type NavIconName =
  | "lightbulb"
  | "list-checks"
  | "layout-grid"
  | "map"
  | "life-buoy"
  | "inbox"
  | "sparkles"
  | "bug"
  | "archive"
  | "users"
  | "building-2"
  | "shield-check"
  | "scan-search"
  | "table";

export interface NavItem {
  to: string;
  label: string;
  icon: NavIconName;
  /** `to` is an absolute address outside the portal: opened in a new tab, never active. */
  external?: boolean;
  /** A sub-path that belongs to another item: this one is not active there although `to` is its prefix. */
  excludePath?: string;
}

export interface NavGroup {
  key: "main" | "monitoring" | "developer" | "admin";
  /** Visible caption of the group; the common group has none. */
  caption: string | null;
  ariaLabel: string;
  items: NavItem[];
}

const MAIN: NavGroup = {
  key: "main",
  caption: null,
  ariaLabel: "Основное",
  items: [
    { to: "/ideas/new", label: "Новая идея", icon: "lightbulb" },
    { to: "/requests", label: "Мои заявки", icon: "list-checks" },
    { to: "/catalog", label: "Каталог", icon: "layout-grid" },
    { to: "/roadmap", label: "Роадмап", icon: "map" },
    { to: "/bugs", label: "Поддержка", icon: "life-buoy", excludePath: "/bugs/queue" },
  ],
};

/** The price policy editor is a page of the backend, not of the portal. */
const PRICE_POLICY_PERMISSION: Permission = "catalog.edit";

function pricePolicyItem(): NavItem {
  return { to: apiUrl("/catalog-editor"), label: "Ценовая политика", icon: "table", external: true };
}

const MONITORING: NavGroup = {
  key: "monitoring",
  caption: "Сайт",
  ariaLabel: "Сайт",
  items: [{ to: "/site-monitor", label: "Монитор сайта", icon: "scan-search" }],
};

const DEVELOPER: NavGroup = {
  key: "developer",
  caption: "Разработка",
  ariaLabel: "Разработка",
  items: [
    { to: "/queue", label: "Очередь", icon: "inbox" },
    { to: "/skills", label: "Навыки", icon: "sparkles" },
    { to: "/bugs/queue", label: "Баги", icon: "bug" },
    { to: "/archive", label: "Архив", icon: "archive" },
  ],
};

const ADMIN: NavGroup = {
  key: "admin",
  caption: "Администрирование",
  ariaLabel: "Администрирование",
  items: [
    { to: "/admin/employees", label: "Сотрудники", icon: "users" },
    { to: "/admin/departments", label: "Отделы", icon: "building-2" },
    { to: "/admin/roles", label: "Роли", icon: "shield-check" },
  ],
};

/** The groups of the user: «Ценовая политика» and «Сайт» by permissions, the rest by roles. */
export function visibleGroups(roles: readonly string[], can: (permission: Permission) => boolean): NavGroup[] {
  return [
    can(PRICE_POLICY_PERMISSION) ? { ...MAIN, items: [...MAIN.items, pricePolicyItem()] } : MAIN,
    ...(can("site_monitor.read") ? [MONITORING] : []),
    ...(roles.includes("developer") ? [DEVELOPER] : []),
    ...(roles.includes("admin") ? [ADMIN] : []),
  ];
}

/** "разработчик, администратор": the roles are independent, so the label lists every one of them. */
export function roleLabel(roles: readonly string[]): string {
  const labels = [
    roles.includes("developer") ? "разработчик" : null,
    roles.includes("admin") ? "администратор" : null,
  ].filter(Boolean);
  return labels.length > 0 ? labels.join(", ") : "сотрудник";
}

const within = (pathname: string, base: string) => pathname === base || pathname.startsWith(`${base}/`);

export function isItemActive(item: NavItem, pathname: string): boolean {
  if (item.excludePath !== undefined && within(pathname, item.excludePath)) return false;
  return within(pathname, item.to);
}
