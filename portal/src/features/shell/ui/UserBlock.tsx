import { PersonAvatar } from "@/components/ui/person-avatar";
import { cn } from "@/lib/utils";
import { LogOut } from "./nav-icons";

export interface NavUser {
  fullName: string;
  role: string;
  initials: string;
}

interface UserBlockProps {
  user: NavUser;
  collapsed?: boolean;
  onLogout: () => void;
}

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** User Block: avatar, name, role and logout; collapsed keeps only the avatar and the logout icon. */
export function UserBlock({ user, collapsed = false, onLogout }: UserBlockProps) {
  const logout = (
    <button
      type="button"
      aria-label="Выйти"
      title="Выйти"
      onClick={onLogout}
      className={cn(
        "inline-flex size-10 shrink-0 items-center justify-center rounded-md text-ink-60 hover:bg-surface-alt hover:text-ink",
        FOCUS,
      )}
    >
      <LogOut size={18} />
    </button>
  );
  if (collapsed) {
    return (
      <div className="flex flex-col items-center gap-2 border-t border-border py-3">
        <span role="img" aria-label={user.fullName} title={user.fullName} className="inline-flex">
          <PersonAvatar fullName={user.fullName} className="size-8 text-xs" />
        </span>
        {logout}
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2 border-t border-border py-3 pr-2 pl-3">
      <PersonAvatar fullName={user.fullName} className="size-8 text-xs" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span title={user.fullName} className="truncate text-[13px] leading-4 font-semibold text-ink">
          {user.fullName}
        </span>
        <span className="text-xs leading-[14px] break-words text-ink-60">{user.role}</span>
      </div>
      {logout}
    </div>
  );
}
