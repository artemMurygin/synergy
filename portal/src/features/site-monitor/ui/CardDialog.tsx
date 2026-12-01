import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Dialog } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { CARD_DIALOG_FALLBACK_TITLE, NO_SUMMARY_LABEL, pagesLabel } from '../model/site-monitor.labels'
import { cardQuery } from '../model/site-monitor.queries'
import type { CardListItem } from '../model/site-monitor.schema'
import { tagTone } from './tag-tone'

export interface CardDialogProps {
  date: string
  cardId: string
  /** the list item; absent on a direct link when the card is not among the loaded ones */
  item?: CardListItem
  onClose: () => void
  /** the card contents (ChangeCardDetails) */
  details: ReactNode
}

const pill = 'inline-flex items-center gap-[7px] rounded-pill px-3 py-1 text-xs leading-[14px] font-semibold'

/** What changed in a card, in a popup over the list (wide screens; a phone shows MobileCard). The header stays while the body scrolls. */
export function CardDialog({ date, cardId, item, onClose, details }: CardDialogProps) {
  const fallback = useQuery({ ...cardQuery(date, cardId), enabled: !item })
  const head = item ?? fallback.data
  const tone = head ? tagTone(head.tag) : null
  const noSummary = head ? head.summarySource === 'none' || (head.summary ?? '').trim() === '' : false

  return (
    <Dialog
      open
      onClose={onClose}
      title={head?.title ?? CARD_DIALOG_FALLBACK_TITLE}
      className="overflow-hidden sm:max-w-[min(1100px,100%)] [&_h2]:min-w-0 [&_h2]:py-4 [&_h2]:break-words"
      bodyClassName="min-h-0 overflow-y-auto"
    >
      {head && tone ? (
        <div className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={cn(pill, tone.soft, tone.text)}>
              <span aria-hidden="true" className={cn('size-[7px] rounded-full', tone.dot)} />
              {head.tag}
            </span>
            <span className={cn(pill, 'bg-info-soft text-info')}>{pagesLabel(head.pagesCount)}</span>
          </div>
          <a href={head.url} target="_blank" rel="noopener noreferrer" className="self-start text-xs leading-[15px] break-all text-info hover:underline">
            {head.url}
          </a>
          <p className={cn('text-sm leading-[21px]', noSummary ? 'text-ink-60 italic' : 'text-ink-80')}>{noSummary ? NO_SUMMARY_LABEL : head.summary}</p>
        </div>
      ) : null}
      {details}
    </Dialog>
  )
}
