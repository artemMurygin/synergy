import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { PermissionScope } from '@/lib/schemas'
import { cn } from '@/lib/utils'

export type ScopeValue = PermissionScope | null

const SCOPE_TEXT: Record<'none' | PermissionScope, { label: string; hint: string }> = {
  none: { label: 'Нет', hint: 'права нет' },
  own: { label: 'Свои', hint: 'где сотрудник владелец' },
  department: { label: 'Отдела', hint: 'владелец из того же отдела' },
  subordinates: { label: 'Подчинённые', hint: 'свои и всех подчинённых по иерархии' },
  all: { label: 'Все', hint: 'все записи' }
}

export const scopeLabel = (value: ScopeValue): string => SCOPE_TEXT[value ?? 'none'].label

export interface ScopeSelectProps {
  value: ScopeValue
  /** scopes available besides "Нет" */
  options: readonly PermissionScope[]
  onChange: (value: ScopeValue) => void
  disabled?: boolean
  'aria-label'?: string
  className?: string
}

function Chevron({ up, className }: { up: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d={up ? 'm18 15-6-6-6 6' : 'm6 9 6 6 6-6'} />
    </svg>
  )
}

/* ScopeSelect / Master (CIWd7): trigger 40px r24 on surface-alt, value 14/600; list — Listbox of inmh7 */
export function ScopeSelect({ value, options, onChange, disabled, 'aria-label': ariaLabel, className }: ScopeSelectProps) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const listId = useId()
  const items: ScopeValue[] = [null, ...options]

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false)
    if (returnFocus) triggerRef.current?.focus()
  }, [])

  const show = () => {
    setActive(Math.max(0, items.indexOf(value)))
    setOpen(true)
  }

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [open, close])

  const choose = (next: ScopeValue) => {
    onChange(next)
    close(true)
  }

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (disabled) return
    const { key } = event
    if (!open) {
      if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Enter' || key === ' ') {
        event.preventDefault()
        show()
      }
      return
    }
    if (key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      event.nativeEvent.stopImmediatePropagation()
      close(true)
    } else if (key === 'Tab') {
      close(false)
    } else if (key === 'ArrowDown') {
      event.preventDefault()
      setActive((i) => (i + 1) % items.length)
    } else if (key === 'ArrowUp') {
      event.preventDefault()
      setActive((i) => (i - 1 + items.length) % items.length)
    } else if (key === 'Home') {
      event.preventDefault()
      setActive(0)
    } else if (key === 'End') {
      event.preventDefault()
      setActive(items.length - 1)
    } else if (key === 'Enter' || key === ' ') {
      event.preventDefault()
      choose(items[active])
    }
  }

  const empty = value === null
  return (
    <div ref={rootRef} className={cn('relative w-full', className)} onKeyDown={onKeyDown}>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        disabled={disabled}
        onClick={() => (open ? close(false) : show())}
        className={cn(
          'flex h-10 w-full cursor-pointer items-center gap-2.5 rounded-pill border border-transparent bg-surface-alt px-3.5 text-left text-sm outline-none transition-colors focus-visible:border-2 focus-visible:border-info',
          open && 'border-2 border-info',
          disabled && 'cursor-not-allowed bg-surface-sunken opacity-60'
        )}
      >
        <span className={cn('min-w-0 flex-1 truncate', empty ? 'font-normal text-ink-40' : 'font-semibold text-ink', disabled && 'text-ink-60')}>
          {scopeLabel(value)}
        </span>
        {disabled ? (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-3.5 shrink-0 text-ink-40">
            <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </svg>
        ) : (
          <Chevron up={open} className="size-[18px] shrink-0 text-ink-60" />
        )}
      </button>
      {open ? (
        <div
          id={listId}
          role="listbox"
          aria-label={ariaLabel}
          className="absolute left-0 top-full z-30 mt-1 flex min-w-[260px] flex-col gap-0.5 rounded-md border border-border bg-surface p-1.5 shadow-[0_8px_24px_#0000001f]"
        >
          {items.map((item, index) => {
            const text = SCOPE_TEXT[item ?? 'none']
            const selected = item === value
            return (
              <div
                key={item ?? 'none'}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={selected}
                onMouseEnter={() => setActive(index)}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choose(item)}
                className={cn(
                  'flex cursor-pointer items-center gap-2.5 rounded-sm px-2.5 py-2',
                  selected ? 'bg-brand-red-soft' : active === index && 'bg-surface-alt'
                )}
              >
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span data-label className={cn('text-sm font-semibold', selected ? 'text-brand-red' : 'text-ink')}>
                    {text.label}
                  </span>
                  <span className="text-xs text-ink-60">{text.hint}</span>
                </div>
                {selected ? (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-4 shrink-0 text-brand-red">
                    <path d="M20 6 9 17l-5-5" />
                  </svg>
                ) : null}
              </div>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}
