import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import {
  COLLAPSE_LABEL,
  EXPAND_SHORT_LABEL,
  NO_SUMMARY_LABEL,
  expandLabel,
  pagesLabel,
  pagesShortLabel,
  shotsCountLabel,
  summarySourceLabel
} from '../model/site-monitor.labels'
import type { CardListItem } from '../model/site-monitor.schema'
import { useIsNarrow } from '../model/use-is-narrow'
import { tagTone } from './tag-tone'

interface ChangeCardItemProps {
  item: CardListItem
  expanded: boolean
  onToggle: () => void
  slots: { details: ReactNode }
}

const pill = 'inline-flex items-center gap-[7px] rounded-pill px-3 py-1 text-xs leading-[14px] font-semibold'

/** Change Card / Master (frame FtlMu): the collapsed card plus the `details` slot when expanded. */
export function ChangeCardItem({ item, expanded, onToggle, slots }: ChangeCardItemProps) {
  const tone = tagTone(item.tag)
  const noSummary = item.summarySource === 'none' || (item.summary ?? '').trim() === ''
  const narrow = useIsNarrow()
  if (narrow) {
    return (
      <article className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3.5">
        <div className="flex items-center gap-1.5">
          <span className={cn(pill, tone.soft, tone.text)}>
            <span aria-hidden="true" className={cn('size-[7px] rounded-full', tone.dot)} />
            {item.tag}
          </span>
          {item.pagesCount > 1 && <span className={cn(pill, 'bg-info-soft text-info')}>{pagesShortLabel(item.pagesCount)}</span>}
        </div>
        <h3 className="line-clamp-2 text-base leading-[21px] font-semibold text-ink">{item.title}</h3>
        <p className={cn('text-[13px] leading-[19px]', noSummary ? 'text-ink-60 italic' : 'text-ink-80')}>{noSummary ? NO_SUMMARY_LABEL : item.summary}</p>
        <button
          type="button"
          aria-expanded={expanded}
          onClick={onToggle}
          className="inline-flex items-center gap-1.5 self-start rounded-sm text-[13px] leading-[15px] font-bold text-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={cn('size-3.5 transition-transform', expanded && 'rotate-180')}>
            <path d="m6 9 6 6 6-6" />
          </svg>
          {expanded ? COLLAPSE_LABEL : EXPAND_SHORT_LABEL}
        </button>
        {expanded && slots.details}
      </article>
    )
  }
  return (
    <article className="flex flex-col gap-2.5 rounded-lg border border-border bg-surface px-[22px] py-[18px]">
      <div className="flex items-start justify-between gap-4">
        <h3 className="min-w-0 text-[17px] leading-[22px] font-semibold text-ink">{item.title}</h3>
        <div className="flex shrink-0 items-center gap-1.5">
          <span className={cn(pill, tone.soft, tone.text)}>
            <span aria-hidden="true" className={cn('size-[7px] rounded-full', tone.dot)} />
            {item.tag}
          </span>
          <span className={cn(pill, 'bg-info-soft text-info')}>{pagesLabel(item.pagesCount)}</span>
        </div>
      </div>
      <p className="flex flex-wrap items-center gap-x-2.5 text-xs leading-[15px]">
        <span className="min-w-0 break-all text-info">{item.url}</span>
        <span aria-hidden="true" className="text-ink-40">
          ·
        </span>
        <span className="text-ink-60">раздел {item.section}</span>
      </p>
      <p className={cn('text-sm leading-[21px]', noSummary ? 'text-ink-60 italic' : 'text-ink-80')}>
        {noSummary ? NO_SUMMARY_LABEL : item.summary}
      </p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border pt-2">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={onToggle}
          className="inline-flex items-center gap-1.5 rounded-sm text-[13px] leading-[15px] font-bold text-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={cn('size-4 transition-transform', expanded && 'rotate-180')}>
            <path d="m6 9 6 6 6-6" />
          </svg>
          {expanded ? COLLAPSE_LABEL : expandLabel(item.changesCount)}
        </button>
        <span className="flex-1" />
        <span className="text-xs leading-[14px] text-ink-60">{summarySourceLabel(item.summarySource)}</span>
        <span className="text-xs leading-[14px] text-ink-60">{shotsCountLabel(item.shotsCount)}</span>
      </div>
      {expanded && slots.details}
    </article>
  )
}
