import { cn } from '@/lib/utils'

export interface SegmentedControlOption<T extends string = string> {
  value: T
  label: string
}

export interface SegmentedControlProps<T extends string = string> {
  options: readonly SegmentedControlOption<T>[]
  value: T
  onChange: (value: T) => void
  'aria-label': string
  /** segments share the width equally */
  fullWidth?: boolean
  className?: string
}

/* Segment Switch / Master: sunken pill track (padding 3, gap 2), active segment is a white pill with a soft shadow */
export function SegmentedControl<T extends string = string>({
  options,
  value,
  onChange,
  'aria-label': ariaLabel,
  fullWidth = false,
  className
}: SegmentedControlProps<T>) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn('inline-flex gap-0.5 rounded-pill bg-surface-sunken p-[3px]', fullWidth && 'flex w-full', className)}
    >
      {options.map((option) => {
        const active = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            onClick={() => {
              if (!active) onChange(option.value)
            }}
            className={cn(
              'cursor-pointer rounded-pill px-4 py-[9px] text-sm font-semibold whitespace-nowrap transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring',
              fullWidth && 'flex-1',
              active ? 'bg-surface text-ink shadow-[0_1px_3px_#0000000f]' : 'text-ink-60 hover:text-ink'
            )}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
