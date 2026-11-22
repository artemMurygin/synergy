import type { RefObject } from "react";
import { Link } from "react-router";
import { cn } from "@/lib/utils";
import { Mark, Menu } from "./nav-icons";

interface MobileTopBarProps {
  onOpenMenu: () => void;
  menuOpen: boolean;
  menuButtonRef: RefObject<HTMLButtonElement | null>;
  menuId: string;
}

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Mobile Top Bar / Master: sticky 56px bar below lg with the brand link and the "Меню" button; no name or avatar. */
export function MobileTopBar({ onOpenMenu, menuOpen, menuButtonRef, menuId }: MobileTopBarProps) {
  return (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border bg-surface pr-1 pl-4">
      <Link to="/requests" className={cn("flex h-10 min-w-0 items-center gap-2 rounded-md", FOCUS)}>
        <Mark />
        <span className="hidden truncate font-display text-base font-bold text-ink min-[400px]:inline">Портал разработки</span>
      </Link>
      <button
        ref={menuButtonRef}
        type="button"
        aria-expanded={menuOpen}
        aria-controls={menuId}
        onClick={onOpenMenu}
        className={cn("inline-flex h-11 shrink-0 items-center gap-2 rounded-md px-3 text-sm font-semibold text-ink hover:bg-surface-alt", FOCUS)}
      >
        <Menu size={20} />
        Меню
      </button>
    </header>
  );
}
