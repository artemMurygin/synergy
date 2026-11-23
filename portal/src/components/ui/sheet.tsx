import { useId, useRef, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@/lib/utils'
import { useModalBehavior } from './use-modal-behavior'

export interface SheetProps {
  open: boolean
  onClose: () => void
  /** Accessible name of the panel and the heading text */
  title: string
  /** Small caps label above the title (master: «НАВЫК») */
  eyebrow?: string
  /** Block under the title (master «Header Extra»: status badge, date) */
  header?: ReactNode
  /** Skeleton instead of the visible title while the content loads (the title stays as the accessible name) */
  loading?: boolean
  body: ReactNode
  footer?: ReactNode
  /** Receives focus on close when the element focused at open time is gone (direct link to the panel) */
  returnFocusTo?: RefObject<HTMLElement | null> | (() => HTMLElement | null)
}

/* Sheet / Master: right side panel 480 wide over a 50% ink scrim, header with a close button, scrolling body, optional footer.
   Below 640px it takes the whole screen. The slide-in is skipped under prefers-reduced-motion. */
export function Sheet({ open, onClose, title, eyebrow, header, loading, body, footer, returnFocusTo }: SheetProps) {
  const titleId = `${useId()}-title`
  const panelRef = useRef<HTMLDivElement>(null)
  useModalBehavior(panelRef, { open, onClose, returnFocusFallback: returnFocusTo })

  if (!open) return null

  return createPortal(
    <div
      data-testid="sheet-backdrop"
      className="fixed inset-0 z-50 flex justify-end bg-ink/50"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cn(
          'flex h-full w-full flex-col overflow-hidden bg-surface font-sans focus:outline-none sm:max-w-[480px] sm:shadow-[-8px_0_24px_rgba(0,0,0,0.06)]',
          'motion-safe:animate-[sheet-in_200ms_ease-out]'
        )}
      >
        <div className="flex shrink-0 items-start gap-2 border-b border-border py-4 pr-2 pl-4 sm:py-5 sm:pr-4 sm:pl-6">
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            {eyebrow ? <span className="text-[11px] font-bold tracking-[0.4px] text-ink-60 uppercase">{eyebrow}</span> : null}
            <h2 id={titleId} className={cn('font-display text-[22px] leading-[1.25] font-bold break-words text-ink', loading && 'sr-only')}>
              {title}
            </h2>
            {loading ? <div aria-hidden="true" className="h-[26px] w-60 rounded-sm bg-surface-sunken" /> : null}
            {header ? <div className="flex flex-wrap items-center gap-2">{header}</div> : null}
          </div>
          <button
            type="button"
            aria-label="Закрыть"
            onClick={onClose}
            className="inline-flex size-10 shrink-0 items-center justify-center rounded-md text-ink hover:bg-surface-alt focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-4 pt-5 pb-6 sm:px-6">{body}</div>
        {footer ? (
          <div data-testid="sheet-footer" className="flex shrink-0 items-center justify-end gap-2 border-t border-border px-4 py-3 sm:px-6 sm:py-4">
            {footer}
          </div>
        ) : null}
      </div>
    </div>,
    document.body
  )
}
