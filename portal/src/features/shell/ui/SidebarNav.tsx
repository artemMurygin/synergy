import { Link } from "react-router";
import { cn } from "@/lib/utils";
import type { NavGroup } from "../model/nav-items";
import { NavSectionList } from "./NavSectionList";
import { Mark, PanelLeftClose, PanelLeftOpen } from "./nav-icons";
import { UserBlock, type NavUser } from "./UserBlock";

interface SidebarNavProps {
  /** Id of the panel: `aria-controls` of the collapse button. */
  id: string;
  groups: NavGroup[];
  collapsed: boolean;
  onToggleCollapsed: () => void;
  counts: Partial<Record<string, number>>;
  user: NavUser;
  onLogout: () => void;
  className?: string;
}

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const PRODUCT = "Портал разработки";

/** Desktop sidebar (`Sidebar / Master`, `Sidebar Collapsed / Master`): fixed header and user block, scrolling section list. */
export function SidebarNav({ id, groups, collapsed, onToggleCollapsed, counts, user, onLogout, className }: SidebarNavProps) {
  const toggleLabel = collapsed ? "Развернуть меню" : "Свернуть меню";
  const ToggleIcon = collapsed ? PanelLeftOpen : PanelLeftClose;
  return (
    <div
      id={id}
      className={cn("flex h-full min-h-0 flex-col border-r border-border bg-surface", collapsed ? "w-[72px]" : "w-60", className)}
    >
      <div
        className={cn(
          "flex shrink-0",
          collapsed ? "flex-col items-center gap-1 pt-3 pb-2" : "h-14 items-center gap-2 pr-2 pl-3",
        )}
      >
        <Link
          to="/requests"
          aria-label={collapsed ? PRODUCT : undefined}
          className={cn("flex h-10 items-center gap-2 rounded-md", collapsed ? "w-10 justify-center" : "min-w-0 flex-1", FOCUS)}
        >
          <Mark />
          {collapsed ? null : <span className="truncate text-[15px] leading-[19px] font-bold text-ink">{PRODUCT}</span>}
        </Link>
        <button
          type="button"
          aria-label={toggleLabel}
          aria-expanded={!collapsed}
          aria-controls={id}
          onClick={onToggleCollapsed}
          className={cn(
            "inline-flex size-10 shrink-0 items-center justify-center rounded-md text-ink-60 hover:bg-surface-alt hover:text-ink",
            FOCUS,
          )}
        >
          <ToggleIcon size={18} />
        </button>
      </div>
      <nav aria-label="Разделы" className={cn("min-h-0 flex-1 overflow-y-auto", collapsed ? "py-2" : "px-3 py-2")}>
        <NavSectionList groups={groups} variant={collapsed ? "collapsed" : "expanded"} counts={counts} />
      </nav>
      <div className="shrink-0">
        <UserBlock user={user} collapsed={collapsed} onLogout={onLogout} />
      </div>
    </div>
  );
}
