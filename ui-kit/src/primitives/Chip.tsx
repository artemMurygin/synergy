import type { ComponentProps } from 'react'
import { cn } from '../lib/cn'

export type ChipProps = ComponentProps<'button'>

/** Chip by the master `Chip / Master`: a pill with a border; the size and the fill are set by className. */
export function Chip({ className, type = 'button', ...props }: ChipProps) {
  return (
    <button
      type={type}
      className={cn(
        'inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-pill border border-border-strong bg-surface px-[18px] text-sm font-medium whitespace-nowrap text-ink transition-colors outline-none hover:bg-surface-alt focus-visible:ring-2 focus-visible:ring-brand-red/40 disabled:pointer-events-none disabled:opacity-50',
        className,
      )}
      {...props}
    />
  )
}
