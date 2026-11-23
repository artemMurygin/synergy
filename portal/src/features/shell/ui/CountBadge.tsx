import { cn } from "@/lib/utils";

/** Pending-requests counter (`Nav Item / Master` → Count): `compact` is the small mark on a collapsed icon. */
export function CountBadge({ count, compact, className }: { count: number; compact?: boolean; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-pill bg-brand-red font-bold text-white",
        compact ? "h-[18px] px-1.5 text-[10px]" : "h-5 px-[7px] text-[11px]",
        className,
      )}
    >
      {count}
    </span>
  );
}
