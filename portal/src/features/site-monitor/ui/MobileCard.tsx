import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { pagePath } from '../model/page-groups'
import { BACK_LABEL, NO_SUMMARY_LABEL, mobileCardBarLabel, pagesLabel, summarySourceLabel } from '../model/site-monitor.labels'
import { cardQuery } from '../model/site-monitor.queries'
import type { CardListItem } from '../model/site-monitor.schema'
import { ChevronLeft } from './icons'
import { tagTone } from './tag-tone'

export interface MobileCardProps {
  date: string
  cardId: string
  /** the list item; absent on a direct link when the card is not among the loaded ones */
  item?: CardListItem
  /** 1-based number among the loaded cards, null when it is not there */
  position: number | null
  total: number
  onBack: () => void
  /** the card contents (ChangeCardDetails) */
  details: ReactNode
}

const pill = 'inline-flex items-center gap-[7px] rounded-pill px-3 py-1 text-xs leading-[14px] font-semibold'

/* The expanded card on the full screen of a phone (frame Qimj8): back bar, header, description, then the details. */
export function MobileCard({ date, cardId, item, position, total, onBack, details }: MobileCardProps) {
  const fallback = useQuery({ ...cardQuery(date, cardId), enabled: !item })
  const head = item ?? fallback.data
  const tone = head ? tagTone(head.tag) : null
  const noSummary = head ? head.summarySource === 'none' || (head.summary ?? '').trim() === '' : false

  return (
    <div data-testid="mobile-card" className="flex min-w-0 flex-col bg-surface-alt">
      <div className="flex h-14 items-center gap-2 border-b border-border bg-surface px-3">
        <button
          type="button"
          aria-label={BACK_LABEL}
          onClick={onBack}
          className="inline-flex size-10 items-center justify-center rounded-sm text-ink focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <ChevronLeft size={20} />
        </button>
        <span className="min-w-0 truncate text-[15px] font-bold text-ink">{mobileCardBarLabel(position, total)}</span>
      </div>
      <div className="flex min-w-0 flex-col gap-2.5 px-4 py-3">
        {head && tone ? (
          <>
            <div className="flex items-center gap-1.5">
              <span className={cn(pill, tone.soft, tone.text)}>
                <span aria-hidden="true" className={cn('size-[7px] rounded-full', tone.dot)} />
                {head.tag}
              </span>
              {head.pagesCount > 1 && <span className={cn(pill, 'bg-info-soft text-info')}>{pagesLabel(head.pagesCount)}</span>}
            </div>
            <h2 className="text-lg leading-[23px] font-semibold break-words text-ink">{head.title}</h2>
            <a href={head.url} target="_blank" rel="noopener noreferrer" className="text-[11px] leading-[13px] break-all text-info hover:underline">
              {pagePath(head.url)}
            </a>
            <div className="flex flex-col gap-1 rounded-md bg-surface p-3">
              <p className={cn('text-[13px] leading-[19px]', noSummary ? 'text-ink-60 italic' : 'text-ink-80')}>{noSummary ? NO_SUMMARY_LABEL : head.summary}</p>
              <span className="text-[11px] leading-[13px] text-ink-60">{summarySourceLabel(head.summarySource)}</span>
            </div>
          </>
        ) : null}
        {details}
      </div>
    </div>
  )
}
