import { useRef, type KeyboardEvent } from 'react'
import { cn } from '@/lib/utils'

export interface TabItem<T extends string = string> {
  value: T
  label: string
  /** number next to the label; 0 is shown */
  badge?: number
  tone?: 'default' | 'warning'
}

export interface TabsProps<T extends string = string> {
  items: readonly TabItem<T>[]
  value: T
  onChange: (value: T) => void
  ariaLabel: string
  className?: string
}

/* Report Tabs (KoAhc): bottom border 1 border, tab padding 12/16 gap 8, active — 2px brand-red underline, label 15/700 red, count pill */
export function Tabs<T extends string = string>({ items, value, onChange, ariaLabel, className }: TabsProps<T>) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])

  const move = (index: number) => {
    const next = (index + items.length) % items.length
    refs.current[next]?.focus()
    const item = items[next]
    if (item) onChange(item.value)
  }

  const onKeyDown = (event: KeyboardEvent, index: number) => {
    if (event.key === 'ArrowRight') move(index + 1)
    else if (event.key === 'ArrowLeft') move(index - 1)
    else if (event.key === 'Home') move(0)
    else if (event.key === 'End') move(items.length - 1)
    else return
    event.preventDefault()
  }

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        'flex max-w-full gap-1 overflow-x-auto overscroll-x-contain border-b border-border [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        className
      )}
    >
      {items.map((item, index) => {
        const active = item.value === value
        const tone = item.tone ?? 'default'
        return (
          <button
            key={item.value}
            ref={(el) => {
              refs.current[index] = el
            }}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(item.value)}
            onKeyDown={(event) => onKeyDown(event, index)}
            className={cn(
              '-mb-px flex shrink-0 cursor-pointer items-center gap-2 border-b-2 px-4 py-3 text-[15px] whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
              active ? 'border-brand-red font-bold text-brand-red' : 'border-transparent font-semibold text-ink-80 hover:text-ink'
            )}
          >
            {item.label}
            {item.badge !== undefined && (
              <span
                data-tone={tone}
                className={cn(
                  'rounded-pill px-2 py-0.5 text-[13px] leading-[15px] font-bold',
                  active && tone === 'default'
                    ? 'bg-brand-red text-surface'
                    : tone === 'warning'
                      ? 'bg-warning-soft text-warning'
                      : 'bg-surface-sunken text-ink-60'
                )}
              >
                {item.badge}
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
