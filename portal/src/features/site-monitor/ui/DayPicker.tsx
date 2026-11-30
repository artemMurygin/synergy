import { useInfiniteQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { formatReportDate } from '../model/site-monitor.labels'
import { runsInfiniteQuery } from '../model/site-monitor.queries'
import { Calendar, ChevronDown, ChevronLeft, ChevronRight } from './icons'

export interface DayPickerProps {
  date: string
  onSelect: (date: string) => void
}

const arrow =
  'flex size-9 cursor-pointer items-center justify-center rounded-pill text-ink-80 outline-none transition-colors hover:bg-surface-alt focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:text-ink-40 disabled:hover:bg-transparent'

/** Date Switcher (KoAhc): previous / next published day around a list of days with lazy loading of earlier ones. */
export function DayPicker({ date, onSelect }: DayPickerProps) {
  const runs = useInfiniteQuery(runsInfiniteQuery())
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const days = (runs.data?.pages ?? []).flatMap((page) => page.items.map((item) => item.date))
  const index = days.indexOf(date)

  useEffect(() => {
    if (!open) return
    const onDown = (event: MouseEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const nextDay = index > 0 ? days[index - 1] : undefined
  const earlier = index >= 0 ? days[index + 1] : undefined
  const canLoadEarlier = index === days.length - 1 && (runs.hasNextPage ?? false)

  const goPrevious = async () => {
    if (earlier) return onSelect(earlier)
    if (!canLoadEarlier) return
    const result = await runs.fetchNextPage()
    const all = (result.data?.pages ?? []).flatMap((page) => page.items.map((item) => item.date))
    const found = all[all.indexOf(date) + 1]
    if (found) onSelect(found)
  }

  return (
    <div ref={root} className="relative flex w-full items-center gap-1 rounded-pill border border-border bg-surface p-1 max-sm:h-11 max-sm:border-0 sm:w-auto">
      <button type="button" aria-label="Предыдущий день" className={arrow} disabled={!earlier && !canLoadEarlier} onClick={() => void goPrevious()}>
        <ChevronLeft />
      </button>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex h-9 cursor-pointer items-center justify-center gap-2 rounded-pill bg-surface-alt px-3 text-sm max-sm:min-w-0 max-sm:flex-1 font-semibold text-ink outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="text-ink-60"><Calendar /></span>
        {formatReportDate(date)}
        <span className="text-ink-60"><ChevronDown /></span>
      </button>
      <button type="button" aria-label="Следующий день" className={arrow} disabled={!nextDay} onClick={() => nextDay && onSelect(nextDay)}>
        <ChevronRight />
      </button>
      {open && (
        <div role="listbox" aria-label="Дни отчётов" className="absolute top-full right-0 z-20 mt-2 flex max-h-80 w-64 max-w-[calc(100vw-32px)] max-sm:right-0 max-sm:left-0 max-sm:w-auto max-sm:max-w-none flex-col overflow-y-auto rounded-md border border-border bg-surface p-1 shadow-lg">
          {days.map((day) => (
            <button
              key={day}
              type="button"
              role="option"
              aria-selected={day === date}
              onClick={() => {
                setOpen(false)
                onSelect(day)
              }}
              className={cn(
                'cursor-pointer rounded-sm px-3 py-2 text-left text-sm outline-none hover:bg-surface-alt focus-visible:ring-2 focus-visible:ring-ring',
                day === date ? 'font-bold text-brand-red' : 'font-medium text-ink'
              )}
            >
              {formatReportDate(day)}
            </button>
          ))}
          {runs.hasNextPage && (
            <button
              type="button"
              disabled={runs.isFetchingNextPage}
              onClick={() => void runs.fetchNextPage()}
              className="cursor-pointer rounded-sm px-3 py-2 text-left text-sm font-semibold text-info outline-none hover:bg-surface-alt focus-visible:ring-2 focus-visible:ring-ring disabled:text-ink-40"
            >
              Показать более ранние
            </button>
          )}
        </div>
      )}
    </div>
  )
}
