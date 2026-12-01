import { useInfiniteQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import { ChipRadioGroup, type ChipOption } from '@/components/ui/chip-radio-group'
import { cn } from '@/lib/utils'
import {
  FILTER_SUBSTANTIVE_LABEL,
  MOBILE_APPLY_LABEL,
  MOBILE_FILTERS_RESET,
  MOBILE_FILTERS_TITLE,
  MOBILE_SEARCH_PLACEHOLDER,
  MOBILE_SECTION_HEADING,
  MOBILE_TAGS_HEADING,
  REASON_FILTER_LABEL,
  formatNumber,
  mobileApplyCardsLabel,
  mobileFiltersButtonLabel,
  shownCardsLabel,
  sortTags
} from '../model/site-monitor.labels'
import { cardsInfiniteQuery } from '../model/site-monitor.queries'
import type { ReportOverview, ReportParams } from '../model/site-monitor.schema'
import { MIN_QUERY_LENGTH } from '../model/use-report-params'
import { SEARCH_DEBOUNCE_MS, enabledTagList, toggleTagFilter, type ChangeFiltersPatch } from './ChangeFilters'
import { SectionFilter } from './SectionFilter'
import { tagTone } from './tag-tone'

const headingClass = 'text-xs font-bold tracking-[0.4px] text-ink-60 uppercase'

interface MobileFiltersProps {
  q: string
  onQuery: (q: string) => void
  searchLabel: string
  /** the number on the button: set filters without the search */
  activeCount: number
  /** line under the row («Показано X из Y карточек») */
  stat?: string
  /** the content of the sheet; mounted only while it is open, so its draft state dies with the sheet */
  renderSheet: (close: () => void) => ReactNode
}

/** Filter Row (oQ8fR): search and the «Фильтры · N» button, the counter below; the button opens the sheet (hyZ4o). */
export function MobileFilters({ q, onQuery, searchLabel, activeCount, stat, renderSheet }: MobileFiltersProps) {
  const [text, setText] = useState(q)
  const [open, setOpen] = useState(false)

  useEffect(() => setText(q), [q])

  useEffect(() => {
    const next = text.length >= MIN_QUERY_LENGTH ? text : ''
    if (next === q) return
    const timer = setTimeout(() => onQuery(next), SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [text, q, onQuery])

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <input
          type="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
          aria-label={searchLabel}
          placeholder={MOBILE_SEARCH_PLACEHOLDER}
          className="h-10 min-w-0 flex-1 rounded-pill border border-transparent bg-surface px-4 text-sm text-ink placeholder:text-ink-40 focus-visible:border-ink focus-visible:outline-none"
        />
        <button
          type="button"
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
          className={cn(
            'inline-flex h-10 shrink-0 cursor-pointer items-center gap-2 rounded-pill border px-3.5 text-[13px] font-medium whitespace-nowrap focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
            activeCount > 0 ? 'border-ink bg-ink text-surface' : 'border-border-strong bg-surface text-ink'
          )}
        >
          {mobileFiltersButtonLabel(activeCount)}
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-3.5">
            <path d="M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4" />
          </svg>
        </button>
      </div>
      {stat ? <p className="text-xs text-ink-60">{stat}</p> : null}
      {open ? renderSheet(() => setOpen(false)) : null}
    </div>
  )
}

function ApplyButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex h-12 w-full cursor-pointer items-center justify-center rounded-[16px] bg-brand-red px-6 text-[15px] font-semibold text-surface shadow-[0_8px_4px_#66000033] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
    >
      {label}
    </button>
  )
}

function ResetButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="cursor-pointer rounded-sm text-sm font-semibold text-info focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
      {MOBILE_FILTERS_RESET}
    </button>
  )
}

function CheckRow({ checked, onChange, label, count, tone }: { checked: boolean; onChange: (checked: boolean) => void; label: string; count?: number; tone: ReturnType<typeof tagTone> }) {
  return (
    <label
      className={cn(
        'flex cursor-pointer items-center gap-2.5 rounded-md px-3 py-2 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
        checked ? [tone.soft, tone.text] : 'bg-surface text-ink-40'
      )}
    >
      <input type="checkbox" aria-label={count === undefined ? label : `${label} ${formatNumber(count)}`} checked={checked} onChange={(event) => onChange(event.target.checked)} className="sr-only" />
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={cn('size-[18px] shrink-0', !checked && 'opacity-40')}>
        {checked ? <path d="M20 6 9 17l-5-5" /> : <rect x="4" y="4" width="16" height="16" rx="3" />}
      </svg>
      <span className="min-w-0 flex-1 text-sm font-semibold">{label}</span>
      {count !== undefined && <span className="text-[13px]">{formatNumber(count)}</span>}
    </label>
  )
}

type ChangedDraft = Pick<ReportParams, 'tags' | 'substantive' | 'section'>

interface ChangedSheetProps {
  date: string
  tags: ReportOverview['tags']
  sections: ReportOverview['sections']
  params: ChangedDraft & { q: string }
  onApply: (draft: ChangedDraft) => void
  onClose: () => void
}

function ChangedFiltersSheet({ date, tags, sections, params, onApply, onClose }: ChangedSheetProps) {
  const [draft, setDraft] = useState<ChangedDraft>({ tags: params.tags, substantive: params.substantive, section: params.section })
  const allTags = useMemo(() => sortTags(tags.map((t) => t.tag)), [tags])
  const enabled = enabledTagList(draft, allTags)
  const query = useInfiniteQuery(cardsInfiniteQuery(date, { tags: draft.tags, substantive: draft.substantive, section: draft.section ?? undefined, q: params.q }))
  const count = query.data && !query.isPlaceholderData ? query.data.pages[query.data.pages.length - 1]?.total : undefined
  const sectionCounts = useMemo(() => sections.map((s) => ({ section: s.section, count: s.changedCards })), [sections])

  return (
    <BottomSheet
      open
      onClose={onClose}
      title={MOBILE_FILTERS_TITLE}
      action={<ResetButton onClick={() => setDraft({ tags: [], substantive: false, section: null })} />}
      body={
        <>
          <h3 className={headingClass}>{MOBILE_TAGS_HEADING}</h3>
          <div className="flex flex-col gap-2">
            {tags.map(({ tag, cards }) => (
              <CheckRow
                key={tag}
                label={tag}
                count={cards}
                tone={tagTone(tag)}
                checked={enabled.includes(tag)}
                onChange={() => setDraft((d) => ({ ...d, ...toggleTagFilter(d, allTags, tag) }))}
              />
            ))}
            <CheckRow
              label={FILTER_SUBSTANTIVE_LABEL}
              tone={tagTone('')}
              checked={draft.substantive}
              onChange={(checked) => setDraft((d) => ({ ...d, tags: [], substantive: checked }))}
            />
          </div>
          <h3 className={headingClass}>{MOBILE_SECTION_HEADING}</h3>
          <SectionFilter inline sections={sectionCounts} value={draft.section} onChange={(section) => setDraft((d) => ({ ...d, section }))} />
        </>
      }
      footer={<ApplyButton label={count === undefined ? MOBILE_APPLY_LABEL : mobileApplyCardsLabel(count)} onClick={() => onApply(draft)} />}
    />
  )
}

interface ChangedMobileFiltersProps {
  date: string
  tags: ReportOverview['tags']
  sections: ReportOverview['sections']
  params: Pick<ReportParams, 'tags' | 'substantive' | 'section' | 'q'>
  shown: number
  total: number
  onChange: (patch: ChangeFiltersPatch) => void
  onReset: () => void
}

/** The phone replacement of ChangeFilters in the "changed" tab. */
export function ChangedMobileFilters({ date, tags, sections, params, shown, total, onChange }: ChangedMobileFiltersProps) {
  const activeCount = (params.tags.length > 0 ? 1 : 0) + (params.substantive ? 1 : 0) + (params.section !== null ? 1 : 0)
  return (
    <MobileFilters
      q={params.q}
      onQuery={(q) => onChange({ q })}
      searchLabel="Поиск по карточкам"
      activeCount={activeCount}
      stat={shownCardsLabel(shown, total)}
      renderSheet={(close) => (
        <ChangedFiltersSheet
          date={date}
          tags={tags}
          sections={sections}
          params={params}
          onClose={close}
          onApply={(draft) => {
            onChange({ tags: draft.tags, substantive: draft.substantive, section: draft.section })
            close()
          }}
        />
      )}
    />
  )
}

interface PageMobileFiltersProps {
  sections: readonly { section: string; count: number }[]
  section: string | null
  q: string
  searchLabel: string
  /** the removal reason (tab "Удалённые"); options come from the tab */
  reason?: { value: string | null; options: readonly ChipOption[] }
  onChange: (patch: { section?: string | null; q?: string; reason?: string | null }) => void
}

function PageFiltersSheet({ sections, section, reason, onApply, onClose }: Pick<PageMobileFiltersProps, 'sections' | 'section' | 'reason'> & { onApply: (draft: { section: string | null; reason: string | null }) => void; onClose: () => void }) {
  const [draft, setDraft] = useState({ section, reason: reason?.value ?? null })
  return (
    <BottomSheet
      open
      onClose={onClose}
      title={MOBILE_FILTERS_TITLE}
      action={<ResetButton onClick={() => setDraft({ section: null, reason: null })} />}
      body={
        <>
          {reason && reason.options.length > 0 && (
            <>
              <h3 className={headingClass}>{REASON_FILTER_LABEL}</h3>
              <ChipRadioGroup
                name="removal-reason-mobile"
                label={REASON_FILTER_LABEL}
                options={reason.options}
                value={draft.reason ?? ''}
                onChange={(value) => setDraft((d) => ({ ...d, reason: value === '' ? null : value }))}
                className="flex-wrap"
              />
            </>
          )}
          <h3 className={headingClass}>{MOBILE_SECTION_HEADING}</h3>
          <SectionFilter inline sections={sections} value={draft.section} onChange={(next) => setDraft((d) => ({ ...d, section: next }))} />
        </>
      }
      footer={<ApplyButton label={MOBILE_APPLY_LABEL} onClick={() => onApply(draft)} />}
    />
  )
}

/** The phone replacement of PageFilters in the "added" and "removed" tabs: the same row and sheet, the button is just «Показать». */
export function PageMobileFilters({ sections, section, q, searchLabel, reason, onChange }: PageMobileFiltersProps) {
  const activeCount = (section !== null ? 1 : 0) + (reason?.value ? 1 : 0)
  return (
    <MobileFilters
      q={q}
      onQuery={(next) => onChange({ q: next })}
      searchLabel={searchLabel}
      activeCount={activeCount}
      renderSheet={(close) => (
        <PageFiltersSheet
          sections={sections}
          section={section}
          reason={reason}
          onClose={close}
          onApply={(draft) => {
            onChange(reason ? { section: draft.section, reason: draft.reason } : { section: draft.section })
            close()
          }}
        />
      )}
    />
  )
}
