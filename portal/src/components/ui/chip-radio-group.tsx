import { cn } from '@/lib/utils'

export interface ChipOption {
  value: string
  label: string
}

interface ChipRadioGroupProps {
  /** Shared `name` of the native radios; makes arrow keys move the selection. */
  name: string
  /** Accessible name of the group. */
  label: string
  options: readonly ChipOption[]
  value: string
  onChange: (value: string) => void
  /** Chips share the row width instead of hugging their text (narrow screens). */
  stretch?: boolean
  className?: string
}

/** A row of pill-shaped single-choice chips over native radio inputs. */
export function ChipRadioGroup({ name, label, options, value, onChange, stretch, className }: ChipRadioGroupProps) {
  return (
    <div role="radiogroup" aria-label={label} className={cn('flex gap-2', className)}>
      {options.map((option) => (
        <label
          key={option.value}
          className={cn(
            'flex h-11 cursor-pointer whitespace-nowrap items-center justify-center rounded-pill border border-border-strong bg-surface px-[18px] text-sm font-medium text-ink has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring min-[640px]:h-[52px]',
            stretch && 'max-[639px]:flex-1 max-[639px]:px-2',
            value === option.value && 'border-ink bg-ink text-surface'
          )}
        >
          <input
            type="radio"
            name={name}
            className="sr-only"
            value={option.value}
            checked={value === option.value}
            onChange={() => onChange(option.value)}
          />
          {option.label}
        </label>
      ))}
    </div>
  )
}
