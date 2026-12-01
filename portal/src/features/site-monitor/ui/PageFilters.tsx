import { useEffect, useState, type ReactNode } from 'react'
import { PAGE_SEARCH_PLACEHOLDER } from '../model/site-monitor.labels'
import { MIN_QUERY_LENGTH } from '../model/use-report-params'
import { SEARCH_DEBOUNCE_MS } from './ChangeFilters'
import { SectionFilter } from './SectionFilter'

interface PageFiltersProps {
  sections: readonly { section: string; count: number }[]
  section: string | null
  q: string
  onChange: (patch: { section?: string | null; q?: string }) => void
  /** extra filters above the row (the removal reason) */
  children?: ReactNode
}

/** Filter Bar of the added/removed tabs (frames Jtmo0, slwQt): [reason], section tree, search from 2 characters. */
export function PageFilters({ sections, section, q, onChange, children }: PageFiltersProps) {
  const [text, setText] = useState(q)

  useEffect(() => setText(q), [q])

  useEffect(() => {
    const next = text.length >= MIN_QUERY_LENGTH ? text : ''
    if (next === q) return
    const timer = setTimeout(() => onChange({ q: next }), SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [text, q, onChange])

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface px-4 py-3.5">
      {children}
      <div className="flex flex-col gap-2.5 md:flex-row md:items-center">
        <div className="w-full shrink-0 md:w-[340px]">
          <SectionFilter sections={sections.map((s) => ({ section: s.section, count: s.count }))} value={section} onChange={(next) => onChange({ section: next })} />
        </div>
        <input
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
          aria-label="Поиск по страницам"
          placeholder={PAGE_SEARCH_PLACEHOLDER}
          className="h-10 w-full min-w-0 md:flex-1 rounded-md border border-border-strong bg-surface px-4 text-[14px] text-ink placeholder:text-ink-40 focus-visible:border-ink focus-visible:outline-none"
        />
      </div>
    </div>
  )
}
