import { Dialog } from 'radix-ui'
import { useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { RotateCw, WifiOff, X } from '../../../icons'
import { useOptionalLayoutMode } from '../../../layout/layout-mode'
import { cn } from '../../../lib/cn'
import { SegmentedControl } from '../../../primitives/SegmentedControl'
import { Skeleton } from '../../../primitives/Skeleton'
import { DocumentList } from './DocumentList'
import { OFFER_BUTTON_CLASS } from './offer-button-style'
import { OffersMessage } from './OffersMessage'
import { PriceList } from './PriceList'
import type { OffersTab } from './types'
import { useCatalogOffers } from './use-catalog-offers'

export type CatalogOffersPopupProps = {
  id: string
  title: string
  subtitle?: string | undefined
  initialTab: OffersTab
  open: boolean
  onOpenChange: (open: boolean) => void
}

const TABS = [
  { value: 'prices', label: 'Цены' },
  { value: 'documents', label: 'Документы' },
]
const SWIPE_CLOSE_PX = 80

function Loading() {
  return (
    <div role="status" aria-label="Загрузка" className="flex flex-col gap-[18px]">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex flex-col gap-2">
          <Skeleton className="h-3.5 w-[220px] rounded-sm" />
          <Skeleton className="h-8 w-full rounded-sm bg-surface-alt" />
        </div>
      ))}
    </div>
  )
}

function PopupBody({ id, title, subtitle, initialTab, mobile }: Omit<CatalogOffersPopupProps, 'open' | 'onOpenChange'> & { mobile: boolean }) {
  const [tab, setTab] = useState<OffersTab>(initialTab)
  const state = useCatalogOffers(id, true)
  const closeRef = useRef<HTMLButtonElement>(null)
  const startY = useRef<number | null>(null)
  const swipe = {
    onPointerDown: (e: PointerEvent) => {
      startY.current = e.clientY
    },
    onPointerUp: (e: PointerEvent) => {
      if (startY.current !== null && e.clientY - startY.current >= SWIPE_CLOSE_PX) closeRef.current?.click()
      startY.current = null
    },
    onPointerCancel: () => {
      startY.current = null
    },
  }

  let content: ReactNode
  if (state.status === 'ready') {
    content = tab === 'prices' ? <PriceList offers={state.offers} /> : <DocumentList documents={state.offers.documents} />
  } else if (state.status === 'loading') {
    content = <Loading />
  } else {
    content = (
      <OffersMessage
        icon={WifiOff}
        title={tab === 'prices' ? 'Не удалось загрузить цены' : 'Не удалось загрузить документы'}
        note="Проверьте связь и повторите запрос."
        action={
          state.status === 'error' ? (
            <button type="button" onClick={state.retry} className={cn(OFFER_BUTTON_CLASS, 'mt-1')}>
              <RotateCw size={14} className="text-ink-80" />
              Повторить
            </button>
          ) : undefined
        }
      />
    )
  }

  return (
    <>
      {mobile ? (
        <div className="flex shrink-0 touch-none justify-center pt-2.5 pb-1.5" {...swipe}>
          <div data-testid="sheet-grabber" className="h-1 w-10 rounded-full bg-border-strong" />
        </div>
      ) : null}
      <div className={cn('flex shrink-0 items-start gap-2', mobile ? 'pt-2.5 pr-3 pb-3 pl-4' : 'pt-5 pr-4 pb-3 pl-6')}>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <Dialog.Title className="font-display text-xl leading-tight font-bold break-words text-ink">{title}</Dialog.Title>
          {subtitle ? (
            <Dialog.Description className="text-[13px] leading-[1.4] text-ink-60">{subtitle}</Dialog.Description>
          ) : null}
        </div>
        <Dialog.Close
          ref={closeRef}
          aria-label="Закрыть"
          className="flex size-9 shrink-0 items-center justify-center rounded-md text-ink-60 outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-brand-red/40"
        >
          <X />
        </Dialog.Close>
      </div>
      <div className={cn('shrink-0 pb-3', mobile ? 'px-4' : 'px-6')}>
        <SegmentedControl
          aria-label="Раздел"
          options={TABS}
          value={tab}
          onValueChange={(value) => {
            setTab(value === 'documents' ? 'documents' : 'prices')
          }}
        />
      </div>
      <div className={cn('flex min-h-0 flex-1 flex-col gap-[18px] overflow-auto', mobile ? 'px-4 pb-7' : 'px-6 pb-6')}>{content}</div>
    </>
  )
}

/** Цены и документы записи каталога: диалог (desktop, tablet) или шторка снизу (mobile); данные берёт из порта провайдера. */
export function CatalogOffersPopup({ open, onOpenChange, ...rest }: CatalogOffersPopupProps) {
  const mobile = useOptionalLayoutMode() === 'mobile'
  const opener = useRef<HTMLElement | null>(null)
  // Radix returns the focus only to its own Trigger; the popup is opened from outside, so the opener is remembered here.
  useLayoutEffect(() => {
    if (open && document.activeElement instanceof HTMLElement) opener.current = document.activeElement
  }, [open])
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-ink/40" />
        <Dialog.Content
          {...(rest.subtitle ? {} : { 'aria-describedby': undefined })}
          {...(mobile ? { 'data-side': 'bottom' } : {})}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            opener.current?.focus()
          }}
          className={cn(
            'fixed z-50 flex flex-col bg-surface font-chat shadow-[0_12px_32px_var(--color-shadow-card)] outline-none',
            mobile
              ? 'inset-x-0 bottom-0 max-h-[90vh] rounded-t-[28px]'
              : 'top-1/2 left-1/2 max-h-[90vh] w-[calc(100vw-32px)] max-w-[640px] -translate-x-1/2 -translate-y-1/2 rounded-xl',
          )}
        >
          <PopupBody {...rest} mobile={mobile} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
