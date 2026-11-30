import { useEffect, useRef, type KeyboardEvent } from 'react'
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
  /** `pills` — the phone strip (oQ8fR): 34px pills, the number inside the label, the active one dark and scrolled into view */
  variant?: 'underline' | 'pills'
}

/* Report Tabs (KoAhc): bottom border 1 border, tab padding 12/16 gap 8, active — 2px brand-red underline, label 15/700 red, count pill */
export function Tabs<T extends string = string>({ items, value, onChange, ariaLabel, className, variant = 'underline' }: TabsProps<T>) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const pills = variant === 'pills'

  useEffect(() => {
    if (!pills) return
    const index = items.findIndex((item) => item.value === value)
    // only the strip itself scrolls: scrollIntoView would also move the window and break the restored list position
    const tab = refs.current[index]
    const strip = tab?.parentElement
    if (!tab || !strip) return
    const tabBox = tab.getBoundingClientRect()
    const stripBox = strip.getBoundingClientRect()
    strip.scrollLeft += tabBox.left - stripBox.left - (strip.clientWidth - tabBox.width) / 2
  }, [pills, value])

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
        'flex max-w-full overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        pills ? 'gap-1.5' : 'gap-1 border-b border-border',
        className
      )}
    >
      {items.map((item, index) => {
        const active = item.value === value
        const tone = item.tone ?? 'default'
        if (pills) {
          return (
            <button
              key={item.value}
              ref={(el) => {
                refs.current[index] = el
              }}
              type="button"
              role="tab"
              aria-selected={active}
              data-tone={tone}
              tabIndex={active ? 0 : -1}
              onClick={() => onChange(item.value)}
              onKeyDown={(event) => onKeyDown(event, index)}
              className={cn(
                'flex h-[34px] shrink-0 cursor-pointer items-center rounded-pill px-3.5 text-[13px] font-semibold whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                active ? 'bg-ink text-surface' : tone === 'warning' ? 'bg-warning-soft text-warning' : 'bg-surface text-ink-80'
              )}
            >
              {item.badge !== undefined ? `${item.label} ${item.badge}` : item.label}
            </button>
          )
        }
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
