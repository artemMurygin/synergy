import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface AppLayoutProps {
  /** Navigation: a sticky sidebar on lg+, a sticky top bar below. */
  nav: ReactNode;
  body: ReactNode;
  /** Sidebar collapsed to 72 px (lg+ only). */
  navCollapsed: boolean;
}

/** Page frame: sticky sidebar (240/72 px) plus the content column on lg+; top bar over the content below lg. The window scrolls. */
export function AppLayout({ nav, body, navCollapsed }: AppLayoutProps) {
  return (
    <div className="flex min-h-dvh flex-col bg-surface-alt text-foreground lg:flex-row">
      <aside
        className={cn(
          "z-30 shrink-0 bg-surface max-lg:sticky max-lg:top-0 lg:sticky lg:top-0 lg:h-dvh lg:self-start",
          navCollapsed ? "lg:w-[72px]" : "lg:w-60",
        )}
      >
        {nav}
      </aside>
      <main className="w-full min-w-0 flex-1 bg-surface-alt px-4 pt-5 pb-6 sm:px-8 sm:pt-6 sm:pb-8 lg:pt-7 lg:pb-10">
        {body}
      </main>
    </div>
  );
}
