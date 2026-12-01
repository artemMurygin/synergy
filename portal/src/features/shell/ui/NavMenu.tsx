import { useId } from "react";
import { useQuery } from "@tanstack/react-query";
import { usePermissions, useSession } from "@/features/auth";
import { queueQuery } from "@/features/decision";
import { initials as initialsFor } from "@/lib/initials";
import { roleLabel, visibleGroups } from "../model/nav-items";
import { useNavDrawer } from "../model/use-nav-drawer";
import { MobileTopBar } from "./MobileTopBar";
import { NavDrawer } from "./NavDrawer";
import { SidebarNav } from "./SidebarNav";

interface NavMenuProps {
  collapsed: boolean;
  onToggleCollapsed: () => void;
  /** Open password-reset requests (admin): the badge of "Сотрудники". */
  employeesCount?: number;
}

/** Navigation: the sidebar on lg+, the top bar with the drawer below. Role-based groups, queue counter, user block. */
export function NavMenu({ collapsed, onToggleCollapsed, employeesCount }: NavMenuProps) {
  const { profile, roles, logout } = useSession();
  const isDeveloper = roles.includes("developer");
  const queue = useQuery({ ...queueQuery(0), enabled: isDeveloper });
  const queueCount = queue.isError ? 0 : (queue.data?.total ?? 0);
  const counts = { "/queue": queueCount, "/admin/employees": employeesCount ?? 0 };
  const { can } = usePermissions();
  const groups = visibleGroups(roles, can);
  const fullName = profile?.fullName || profile?.login || "";
  const user = { fullName, role: roleLabel(roles), initials: initialsFor(fullName) };
  const { open, openDrawer, closeDrawer, menuButtonRef } = useNavDrawer();
  const sidebarId = useId();
  const drawerId = useId();
  const onLogout = () => void logout();

  return (
    <>
      <SidebarNav
        id={sidebarId}
        groups={groups}
        collapsed={collapsed}
        onToggleCollapsed={onToggleCollapsed}
        counts={counts}
        user={user}
        onLogout={onLogout}
        className="hidden lg:flex"
      />
      <div className="lg:hidden">
        <MobileTopBar onOpenMenu={openDrawer} menuOpen={open} menuButtonRef={menuButtonRef} menuId={drawerId} />
        <NavDrawer
          id={drawerId}
          menuButtonRef={menuButtonRef}
          open={open}
          onClose={closeDrawer}
          groups={groups}
          counts={counts}
          user={user}
          onLogout={onLogout}
        />
      </div>
    </>
  );
}
