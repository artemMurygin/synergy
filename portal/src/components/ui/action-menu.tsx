import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { cn } from '@/lib/utils'

export type ActionMenuItem = { label: string; onSelect: () => void; disabled?: boolean; tone?: 'danger' } | 'separator'

export interface ActionMenuProps {
  /** accessible name of the "more" button */
  label: string
  items: readonly ActionMenuItem[]
  placement?: 'bottom-end' | 'top-end'
  /** horizontal edge the menu is pinned to; `start-sm` — right edge on narrow screens, left edge from 640 px (trigger at the left of a footer) */
  align?: 'end' | 'start' | 'start-sm'
  /** size is set by the consumer (36 in a row, 40 in a card / footer) */
  className?: string
}

/* Action Menu / Master: white panel r12, 1px border, shadow, padding 6, items 36px r8 */
export function ActionMenu({ label, items, placement = 'bottom-end', align = 'end', className }: ActionMenuProps) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const menuId = useId()

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false)
    if (returnFocus) triggerRef.current?.focus()
  }, [])

  const enabledItems = useCallback(
    () => Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])') ?? []),
    []
  )

  useEffect(() => {
    if (!open) return
    enabledItems()[0]?.focus()
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current?.contains(event.target as Node)) return
      close(true)
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [open, close, enabledItems])

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (!open) return
    if (event.key === 'Escape') {
      /* only the menu closes, a parent Sheet/Dialog (document listener) stays open */
      event.stopPropagation()
      event.nativeEvent.stopImmediatePropagation()
      close(true)
    } else if (event.key === 'Tab') {
      close(true)
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const list = enabledItems()
      if (list.length === 0) return
      const index = list.indexOf(document.activeElement as HTMLElement)
      const step = event.key === 'ArrowDown' ? 1 : -1
      const next = index === -1 ? (step === 1 ? 0 : list.length - 1) : (index + step + list.length) % list.length
      list[next].focus()
    }
  }

  return (
    <div ref={rootRef} className="relative inline-flex" onKeyDown={onKeyDown}>
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => (open ? close(false) : setOpen(true))}
        className={cn(
          'inline-flex size-9 cursor-pointer items-center justify-center rounded-md border border-border bg-surface text-ink-80 outline-none transition-colors hover:bg-surface-alt focus-visible:ring-2 focus-visible:ring-ring',
          open && 'ring-2 ring-brand-red',
          className
        )}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="1" />
          <circle cx="19" cy="12" r="1" />
          <circle cx="5" cy="12" r="1" />
        </svg>
      </button>
      {open && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={label}
          className={cn(
            'absolute z-50 flex min-w-[232px] flex-col gap-0.5 rounded-md border border-border bg-surface p-1.5 shadow-[0_8px_24px_#0000000f]',
            placement === 'top-end' ? 'bottom-full mb-1.5' : 'top-full mt-1.5',
            align === 'start' ? 'left-0' : align === 'start-sm' ? 'right-0 sm:right-auto sm:left-0' : 'right-0'
          )}
        >
          {items.map((item, index) =>
            item === 'separator' ? (
              <div key={`sep-${String(index)}`} role="separator" className="mx-1 my-1 h-px bg-border" />
            ) : (
              <button
                key={`${item.label}-${String(index)}`}
                type="button"
                role="menuitem"
                aria-disabled={item.disabled || undefined}
                tabIndex={-1}
                onClick={() => {
                  if (item.disabled) return
                  close(true)
                  item.onSelect()
                }}
                className={cn(
                  'flex h-9 w-full items-center rounded-sm px-2.5 text-left text-sm font-medium outline-none',
                  item.tone === 'danger' ? 'text-brand-red' : 'text-ink',
                  item.disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:bg-surface-alt focus-visible:bg-surface-alt'
                )}
              >
                {item.label}
              </button>
            )
          )}
        </div>
      )}
    </div>
  )
}
