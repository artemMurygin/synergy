import { useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@/lib/utils'
import { useModalBehavior } from './use-modal-behavior'

export interface BottomSheetProps {
  open: boolean
  onClose: () => void
  /** Heading text and accessible name */
  title: string
  /** Right side of the head (master: «Сбросить») */
  action?: ReactNode
  body: ReactNode
  footer?: ReactNode
}

/* Sheet (Ygx0c, frame hyZ4o): bottom sheet over a 40% ink scrim, top radius 24, grabber 40x4, padding 10/20/24/20, gap 14,
   head: title 20/700 and the action on the right. Up to 90% of the screen height, the body scrolls inside. */
export function BottomSheet({ open, onClose, title, action, body, footer }: BottomSheetProps) {
  const titleId = `${useId()}-title`
  const panelRef = useRef<HTMLDivElement>(null)
  useModalBehavior(panelRef, { open, onClose })

  if (!open) return null

  return createPortal(
    <div
      data-testid="bottom-sheet-scrim"
      className="fixed inset-0 z-50 flex items-end bg-ink/40"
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
          'flex max-h-[90dvh] w-full flex-col gap-3.5 rounded-t-[24px] bg-surface pt-2.5 pr-5 pb-6 pl-5 font-sans focus:outline-none',
          'motion-safe:animate-[bottom-sheet-in_200ms_ease-out]'
        )}
      >
        <div className="flex shrink-0 justify-center">
          <div aria-hidden="true" className="h-1 w-10 rounded-[2px] bg-border-strong" />
        </div>
        <div className="flex shrink-0 items-center justify-between gap-3">
          <h2 id={titleId} className="font-display text-[20px] leading-[26px] font-bold text-ink">
            {title}
          </h2>
          {action}
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto">{body}</div>
        {footer ? <div className="shrink-0">{footer}</div> : null}
      </div>
    </div>,
    document.body
  )
}
