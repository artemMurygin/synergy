import { Fragment } from "react";
import { cn } from "@/lib/utils";
import type { NavGroup, NavItem } from "../model/nav-items";
import { CountBadge } from "./CountBadge";
import { NAV_ICONS } from "./nav-icons";
import { SectionLink } from "./SectionLink";

export type NavVariant = "expanded" | "collapsed" | "drawer";

interface NavSectionListProps {
  groups: NavGroup[];
  variant: NavVariant;
  /** Counter by `item.to`; a number > 0 shows the badge and joins the link name. */
  counts: Partial<Record<string, number>>;
  onNavigate?: () => void;
}

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Accessible-name word for the counter of a section: "заявка / заявки / заявок", "запрос / запроса / запросов". */
function countWord(to: string, n: number): string {
  const forms = to === "/admin/employees" ? ["запрос", "запроса", "запросов"] : ["заявка", "заявки", "заявок"];
  const mod100 = n % 100;
  const mod10 = n % 10;
  if (mod100 >= 11 && mod100 <= 14) return forms[2]!;
  if (mod10 === 1) return forms[0]!;
  if (mod10 >= 2 && mod10 <= 4) return forms[1]!;
  return forms[2]!;
}

function linkClass(variant: NavVariant, active: boolean): string {
  return cn(
    "group/nav relative flex items-center rounded-md text-sm font-semibold hover:bg-surface-alt",
    variant === "collapsed" ? "h-10 w-12 justify-center" : "h-10 gap-3 px-3",
    variant === "drawer" && "h-12",
    FOCUS,
    active ? "bg-brand-red-soft text-brand-red hover:bg-brand-red-soft" : "text-ink-80",
  );
}

function Item({ item, variant, counts, onNavigate }: { item: NavItem; variant: NavVariant } & Pick<NavSectionListProps, "counts" | "onNavigate">) {
  const Icon = NAV_ICONS[item.icon];
  const raw = counts[item.to] ?? 0;
  const count = raw > 0 ? raw : 0;
  const collapsed = variant === "collapsed";
  const label = collapsed ? (count > 0 ? `${item.label}, ${count} ${countWord(item.to, count)}` : item.label) : undefined;
  return (
    <li className={cn("group relative", collapsed && "flex items-center")}>
      <SectionLink item={item} aria-label={label} onClick={onNavigate} className={(active) => linkClass(variant, active)}>
        <span className="relative inline-flex shrink-0 text-ink-60 group-aria-[current=page]/nav:text-brand-red">
          <Icon size={18} />
          {collapsed && count > 0 ? <CountBadge count={count} compact className="absolute -top-2 -right-3 ring-2 ring-surface" /> : null}
        </span>
        {collapsed ? null : <span className="min-w-0 flex-1 truncate">{item.label}</span>}
        {!collapsed && count > 0 ? <CountBadge count={count} /> : null}
      </SectionLink>
      {collapsed ? (
        <span
          role="tooltip"
          className="pointer-events-none fixed left-[80px] z-20 rounded-sm bg-ink px-2.5 py-1.5 text-xs leading-none font-semibold whitespace-nowrap text-surface opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
        >
          {item.label}
        </span>
      ) : null}
    </li>
  );
}

/** Sections in groups: full rows (`expanded`, `drawer`) or icons with dividers and a css tooltip (`collapsed`). */
export function NavSectionList({ groups, variant, counts, onNavigate }: NavSectionListProps) {
  const collapsed = variant === "collapsed";
  return (
    <div className={cn("flex flex-col", collapsed ? "items-center" : "gap-4")}>
      {groups.map((group, index) => (
        <Fragment key={group.key}>
          {collapsed && index > 0 ? (
            <div aria-hidden="true" data-divider className="flex h-[17px] w-12 items-center justify-center">
              <span className="h-px w-6 bg-border" />
            </div>
          ) : null}
          <div className="flex flex-col gap-0.5">
            {!collapsed && group.caption ? (
              <p className="px-3 py-1.5 text-[11px] leading-[13px] font-bold tracking-[0.6px] text-ink-60 uppercase">
                {group.caption}
              </p>
            ) : null}
            <ul aria-label={group.ariaLabel} className="flex flex-col gap-0.5">
              {group.items.map((item) => (
                <Item key={item.to} item={item} variant={variant} counts={counts} onNavigate={onNavigate} />
              ))}
            </ul>
          </div>
        </Fragment>
      ))}
    </div>
  );
}
