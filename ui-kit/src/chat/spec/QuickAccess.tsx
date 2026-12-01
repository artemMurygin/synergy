import { useState } from 'react'
import { Wallet } from '../../icons'
import { DocumentLink } from './offers/DocumentList'
import { CatalogOffersPopup } from './offers/CatalogOffersPopup'
import { formatRub } from './offers/PriceList'
import type { CatalogOffers, PriceRange } from './offers/types'

type QuickAccessProps = {
  offers: CatalogOffers
  id: string
  title: string
  subtitle?: string | undefined
}

/** «180 000–460 000 ₽»; одна сумма — без диапазона. */
function formatRange(range: PriceRange): string {
  const max = formatRub(range.max)
  return range.min === range.max ? max : `${formatRub(range.min).replace(/\s₽$/, '')}–${max}`
}

const PERIOD = { first_year: 'в год, первый год', course: 'за курс' } as const

/** Документы записи и диапазон её цены с кнопкой «Все цены»: сразу под названием карточки (по макету `vXP03`). */
export function QuickAccess({ offers, id, title, subtitle }: QuickAccessProps) {
  const [open, setOpen] = useState(false)
  const { documents, priceRange } = offers
  if (documents.length === 0 && !priceRange) return null
  return (
    <div className="flex flex-col gap-3 pb-2">
      {documents.length > 0 ? (
        <ul className="grid grid-cols-1 gap-2 @[560px]:grid-cols-2">
          {documents.map((document, index) => (
            <li key={`${document.kind}-${String(index)}`} className="min-w-0">
              <DocumentLink document={document} />
            </li>
          ))}
        </ul>
      ) : null}
      {priceRange ? (
        <div className="flex items-center gap-3 rounded-md bg-surface-alt px-3 py-2.5">
          <div className="flex min-w-0 flex-1 flex-col gap-px">
            <span className="text-base leading-[1.4] font-semibold text-ink">{formatRange(priceRange)}</span>
            <span className="text-xs leading-[1.35] text-ink-60">{PERIOD[priceRange.period]}</span>
          </div>
          <button
            type="button"
            className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-sm border border-border-strong bg-surface pr-3 pl-2.5 text-[13px] font-medium text-ink outline-none transition-colors hover:bg-surface-alt focus-visible:ring-2 focus-visible:ring-brand-red/40"
            onClick={() => {
              setOpen(true)
            }}
          >
            <Wallet size={14} className="text-ink-80" />
            Все цены
          </button>
          <CatalogOffersPopup id={id} title={title} subtitle={subtitle} initialTab="prices" open={open} onOpenChange={setOpen} />
        </div>
      ) : null}
    </div>
  )
}
