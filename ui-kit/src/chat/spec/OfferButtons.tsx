import { useState } from 'react'
import { cn } from '../../lib/cn'
import { FileText, Wallet } from '../../icons'
import { CatalogOffersPopup } from './offers/CatalogOffersPopup'
import { OFFER_BUTTON_CLASS } from './offers/offer-button-style'
import type { OffersTab } from './offers/types'
import { useHasCatalogOffers } from './offers/use-catalog-offers'
import { recordId } from './record-id'

type OfferButtonsProps = {
  id?: string | undefined
  title: string
  subtitle?: string | undefined
  /** Extra classes of both buttons (equal width on the mini card). */
  className?: string | undefined
}

/** «Цены» и «Документы» записи: открывают попап, в чат ничего не отправляют, доступны во время ответа агента. */
export function OfferButtons({ id, title, subtitle, className }: OfferButtonsProps) {
  const available = useHasCatalogOffers()
  const [tab, setTab] = useState<OffersTab | null>(null)
  const [last, setLast] = useState<OffersTab>('prices')
  const rid = recordId(id, subtitle)
  if (!available || !rid) return null
  const subject = rid.startsWith('КРС-') ? 'курса' : 'программы'
  const open = (next: OffersTab) => {
    setLast(next)
    setTab(next)
  }
  return (
    <>
      <button type="button" aria-label={`Цены ${subject} «${title}»`} className={cn(OFFER_BUTTON_CLASS, className)} onClick={() => { open('prices') }}>
        <Wallet size={14} className="text-ink-80" />
        Цены
      </button>
      <button type="button" aria-label={`Документы ${subject} «${title}»`} className={cn(OFFER_BUTTON_CLASS, className)} onClick={() => { open('documents') }}>
        <FileText size={14} className="text-ink-80" />
        Документы
      </button>
      <CatalogOffersPopup
        id={rid}
        title={title}
        subtitle={subtitle}
        initialTab={last}
        open={tab !== null}
        onOpenChange={(next) => {
          if (!next) setTab(null)
        }}
      />
    </>
  )
}
