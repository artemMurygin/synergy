import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils'
import { MIN_QUERY_LENGTH } from '../model/use-report-params'
import { SUBSTANTIVE_TAGS, formatNumber, shownCardsLabel, sortTags } from '../model/site-monitor.labels'
import type { ReportOverview, ReportParams } from '../model/site-monitor.schema'
import { SectionFilter } from './SectionFilter'
import { tagTone } from './tag-tone'

export const SEARCH_DEBOUNCE_MS = 300

type FilterParams = Pick<ReportParams, 'tags' | 'substantive' | 'section' | 'q'>

export interface ChangeFiltersPatch {
  tags?: string[]
  substantive?: boolean
  section?: string | null
  q?: string
}

interface ChangeFiltersProps {
  tags: ReportOverview['tags']
  sections: ReportOverview['sections']
  params: FilterParams
  /** cards that match the filters */
  shown: number
  /** cards of the report before filtering */
  total: number
  onChange: (patch: ChangeFiltersPatch) => void
  onReset: () => void
}

const linkClass = 'rounded-sm text-[13px] leading-[15px] font-semibold text-info hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none'

type TagRuleParams = Pick<ReportParams, 'tags' | 'substantive'>

/** Tags that are switched on: no filter = all of them, the substantive preset = the three substantive ones. */
export function enabledTagList(params: TagRuleParams, allTags: readonly string[]): string[] {
  return params.substantive ? [...SUBSTANTIVE_TAGS] : params.tags.length > 0 ? [...params.tags] : [...allTags]
}

/** The tag filter after a click on a tag; every tag on = no filter (empty list). */
export function toggleTagFilter(params: TagRuleParams, allTags: readonly string[], tag: string): { tags: string[]; substantive: false } {
  const base = params.substantive ? allTags.filter((t) => (SUBSTANTIVE_TAGS as readonly string[]).includes(t)) : enabledTagList(params, allTags)
  const next = base.includes(tag) ? base.filter((t) => t !== tag) : [...base, tag]
  const ordered = sortTags(next)
  return { tags: ordered.length === allTags.length ? [] : ordered, substantive: false }
}

export const hasActiveFilters = (p: FilterParams): boolean => p.tags.length > 0 || p.substantive || p.section !== null || p.q !== ''

/** Filter Bar of the "changed" tab (frame FtlMu). */
export function ChangeFilters({ tags, sections, params, shown, total, onChange, onReset }: ChangeFiltersProps) {
  const [text, setText] = useState(params.q)

  useEffect(() => setText(params.q), [params.q])

  useEffect(() => {
    const next = text.length >= MIN_QUERY_LENGTH ? text : ''
    if (next === params.q) return
    const timer = setTimeout(() => onChange({ q: next }), SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [text, params.q, onChange])

  const allTags = sortTags(tags.map((t) => t.tag))
  const enabled = enabledTagList(params, allTags)

  const toggle = (tag: string) => onChange(toggleTagFilter(params, allTags, tag))

  const sectionCounts = sections.map((s) => ({ section: s.section, count: s.changedCards }))

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-border bg-surface px-4 py-3.5">
      <div role="group" aria-label="Метки" className="flex flex-wrap items-center gap-1.5">
        <span className="text-[13px] leading-[15px] text-ink-60">Метки</span>
        {tags.map(({ tag, cards }) => {
          const on = enabled.includes(tag)
          const tone = tagTone(tag)
          return (
            <button
              key={tag}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(tag)}
              className={cn(
                'inline-flex h-8 items-center gap-2 rounded-pill border px-3.5 text-[13px] leading-[15px] font-semibold focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
                on ? [tone.soft, tone.border, tone.text] : 'border-border-strong bg-surface text-ink-40'
              )}
            >
              {tag}{" "}
              <span>{formatNumber(cards)}</span>
            </button>
          )
        })}
        <button type="button" className={linkClass} onClick={() => onChange({ tags: [], substantive: false })}>
          все
        </button>
        <button type="button" className={linkClass} onClick={() => onChange({ tags: [], substantive: true })}>
          только содержательные
        </button>
      </div>
      <div className="flex flex-col gap-2.5 md:flex-row md:items-center">
        <div className="w-full shrink-0 md:w-[340px]">
          <SectionFilter sections={sectionCounts} value={params.section} onChange={(section) => onChange({ section })} />
        </div>
        <input
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
          aria-label="Поиск по карточкам"
          placeholder="Поиск по названию, адресу и описанию"
          className="h-10 w-full min-w-0 md:flex-1 rounded-md border border-border-strong bg-surface px-4 text-[14px] text-ink placeholder:text-ink-40 focus-visible:border-ink focus-visible:outline-none"
        />
      </div>
      <div className="flex items-center gap-3">
        <span className="text-[13px] leading-[15px] text-ink-80">{shownCardsLabel(shown, total)}</span>
        {hasActiveFilters(params) && (
          <button type="button" className={linkClass} onClick={onReset}>
            Сбросить фильтры
          </button>
        )}
      </div>
    </div>
  )
}
