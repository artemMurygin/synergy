import { useRef, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useModalBehavior } from "@/components/ui/use-modal-behavior";
import { cn } from "@/lib/utils";
import type { NavGroup } from "../model/nav-items";
import { Mark, X } from "./nav-icons";
import { NavSectionList } from "./NavSectionList";
import { UserBlock, type NavUser } from "./UserBlock";

interface NavDrawerProps {
  open: boolean;
  onClose: () => void;
  groups: NavGroup[];
  counts: Partial<Record<string, number>>;
  user: NavUser;
  onLogout: () => void;
  id: string;
  /** Receives focus on close when the opener was not focused (Safari does not focus buttons on click) */
  menuButtonRef?: RefObject<HTMLElement | null>;
}

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Nav Drawer: modal side panel (280px) over a full-page scrim, opened from the mobile top bar. */
export function NavDrawer({ open, onClose, groups, counts, user, onLogout, id, menuButtonRef }: NavDrawerProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  useModalBehavior(panelRef, { open, onClose, returnFocusFallback: menuButtonRef });

  if (!open) return null;

  return createPortal(
    <div data-testid="nav-drawer-scrim" className="fixed inset-0 z-50 bg-ink/50" onClick={onClose}>
      <div
        ref={panelRef}
        id={id}
        role="dialog"
        aria-modal="true"
        aria-label="Меню"
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
        className="flex h-dvh w-[280px] max-w-[calc(100vw-56px)] flex-col overflow-x-hidden border-r border-border bg-surface shadow-card outline-none"
      >
        <div className="flex h-14 shrink-0 items-center justify-between gap-2 pr-2 pl-3">
          <div className="flex min-w-0 items-center gap-2">
            <Mark />
            <span className="truncate font-display text-[15px] font-bold text-ink">Портал разработки</span>
          </div>
          <button
            type="button"
            aria-label="Закрыть меню"
            onClick={onClose}
            className={cn("inline-flex size-10 shrink-0 items-center justify-center rounded-md text-ink hover:bg-surface-alt", FOCUS)}
          >
            <X size={18} />
          </button>
        </div>
        <nav aria-label="Разделы" className="min-h-0 flex-1 overflow-y-auto px-3 py-2">
          <NavSectionList groups={groups} variant="drawer" counts={counts} onNavigate={onClose} />
        </nav>
        <UserBlock user={user} onLogout={onLogout} />
      </div>
    </div>,
    document.body,
  );
}
