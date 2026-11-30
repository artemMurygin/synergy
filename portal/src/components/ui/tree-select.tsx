import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

export interface TreeSelectNode {
  /** full path, unique key and the value passed to onChange */
  value: string
  /** human name shown next to the path */
  label?: string
  count: number
  children?: readonly TreeSelectNode[]
}

export interface TreeSelectProps {
  nodes: readonly TreeSelectNode[]
  /** null — "all" */
  value: string | null
  onChange: (value: string | null) => void
  searchPlaceholder: string
  allLabel: string
  ariaLabel?: string
  resetLabel?: string
  emptyLabel?: string
  className?: string
  /** the popover takes part in the flow (inside a scrolling sheet) instead of floating over it */
  inline?: boolean
}

interface Row {
  key: string | null
  node: TreeSelectNode | null
  depth: number
  expandable: boolean
  expanded: boolean
}

function Icon({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      {children}
    </svg>
  )
}

const sum = (nodes: readonly TreeSelectNode[]) => nodes.reduce((acc, n) => acc + n.count, 0)

function matches(node: TreeSelectNode, q: string) {
  return node.value.toLowerCase().includes(q) || (node.label?.toLowerCase().includes(q) ?? false)
}

/* a node is kept when it matches (with its whole subtree) or has matching descendants */
function filterTree(nodes: readonly TreeSelectNode[], q: string): TreeSelectNode[] {
  const out: TreeSelectNode[] = []
  for (const node of nodes) {
    if (matches(node, q)) out.push(node)
    else {
      const children = filterTree(node.children ?? [], q)
      if (children.length) out.push({ ...node, children })
    }
  }
  return out
}

function ancestorsOf(nodes: readonly TreeSelectNode[], target: string, trail: string[] = []): string[] | null {
  for (const node of nodes) {
    if (node.value === target) return trail
    const found = ancestorsOf(node.children ?? [], target, [...trail, node.value])
    if (found) return found
  }
  return null
}

function findNode(nodes: readonly TreeSelectNode[], target: string): TreeSelectNode | null {
  for (const node of nodes) {
    if (node.value === target) return node
    const found = findNode(node.children ?? [], target)
    if (found) return found
  }
  return null
}

/* Site Tree Popover / Master (StrlX): 400px, r12, search 36px, rows 34px (chevron, folder, path 13/600 + human 12, count 12/600),
   active row surface-alt, selected row brand-red-soft with check, footer with reset, key hints. No "with subsections" switch. */
export function TreeSelect({
  nodes,
  value,
  onChange,
  searchPlaceholder,
  allLabel,
  ariaLabel,
  resetLabel = 'Сбросить',
  emptyLabel = 'Ничего не найдено',
  className,
  inline = false
}: TreeSelectProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [activeIndex, setActiveIndex] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const baseId = useId()

  const q = query.trim().toLowerCase()
  const searching = q.length > 0
  const visibleNodes = useMemo(() => (searching ? filterTree(nodes, q) : nodes), [nodes, q, searching])

  const rows = useMemo(() => {
    const list: Row[] = [{ key: null, node: null, depth: 0, expandable: false, expanded: false }]
    const walk = (items: readonly TreeSelectNode[], depth: number) => {
      for (const node of items) {
        const expandable = (node.children?.length ?? 0) > 0
        const isOpen = expandable && (searching || expanded.has(node.value))
        list.push({ key: node.value, node, depth, expandable, expanded: isOpen })
        if (isOpen) walk(node.children ?? [], depth + 1)
      }
    }
    walk(visibleNodes, 0)
    return list
  }, [visibleNodes, expanded, searching])

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false)
    setQuery('')
    if (returnFocus) triggerRef.current?.focus()
  }, [])

  const show = () => {
    const trail = value ? (ancestorsOf(nodes, value) ?? []) : []
    setExpanded(new Set(trail))
    setQuery('')
    setActiveIndex(0)
    setOpen(true)
  }

  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close(false)
    }
    // inline-дерево занимает место в потоке шторки: закрытие на mousedown меняет высоту до click,
    // и click уходит не в ту цель. Поэтому inline закрывается по click.
    const eventName = inline ? 'click' : 'mousedown'
    document.addEventListener(eventName, onPointerDown)
    return () => document.removeEventListener(eventName, onPointerDown)
  }, [open, close, inline])

  const apply = (next: string | null) => {
    onChange(next)
    close(true)
  }

  const toggle = (key: string, force?: boolean) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      const want = force ?? !next.has(key)
      if (want) next.add(key)
      else next.delete(key)
      return next
    })
  }

  const safeIndex = Math.min(activeIndex, rows.length - 1)

  const onKeyDown = (event: KeyboardEvent) => {
    const row = rows[safeIndex]
    switch (event.key) {
      case 'ArrowDown':
        setActiveIndex(Math.min(safeIndex + 1, rows.length - 1))
        break
      case 'ArrowUp':
        setActiveIndex(Math.max(safeIndex - 1, 0))
        break
      case 'ArrowRight':
        if (searching) return
        if (row?.key && row.expandable) toggle(row.key, true)
        break
      case 'ArrowLeft':
        if (searching) return
        if (row?.key && row.expandable && row.expanded) toggle(row.key, false)
        break
      case 'Enter':
        if (row) apply(row.key)
        break
      case 'Escape':
        close(true)
        break
      case 'Tab':
        /* focus stays inside the popover */
        break
      default:
        return
    }
    event.preventDefault()
    event.stopPropagation()
  }

  const current = value ? findNode(nodes, value) : null
  const total = sum(nodes)
  const optionId = (index: number) => `${baseId}-opt-${index}`

  return (
    <div ref={rootRef} className={cn('relative', className)}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={ariaLabel ? `${ariaLabel}: ${value ?? allLabel}` : undefined}
        onClick={() => (open ? close(false) : show())}
        className="flex h-10 w-full cursor-pointer items-center gap-2 rounded-pill bg-surface-alt px-3.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Icon className="size-4 shrink-0 text-ink-60">
          <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
        </Icon>
        <span className="min-w-0 flex-1 truncate font-semibold text-ink">{value ?? allLabel}</span>
        {current?.label && <span className="hidden truncate text-xs text-ink-40 sm:inline">{current.label}</span>}
        <Icon className="size-4 shrink-0 text-ink-60">
          <path d={open ? 'm18 15-6-6-6 6' : 'm6 9 6 6 6-6'} />
        </Icon>
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={ariaLabel ?? allLabel}
          onKeyDown={onKeyDown}
          className={cn(
            'z-30 mt-1.5 flex flex-col',
            inline ? 'relative w-full' : 'absolute left-0 w-[min(400px,calc(100vw-32px))]',
            'overflow-hidden rounded-md border border-border bg-surface shadow-[0_8px_24px_#0000001f]'
          )}
        >
          <div className="px-2.5 pt-2.5 pb-1.5">
            <div className="flex h-9 items-center gap-2 rounded-pill bg-surface-alt px-3">
              <Icon className="size-4 shrink-0 text-ink-60">
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </Icon>
              <input
                ref={inputRef}
                type="text"
                role="combobox"
                aria-expanded="true"
                aria-controls={`${baseId}-tree`}
                aria-activedescendant={optionId(safeIndex)}
                aria-label={searchPlaceholder}
                placeholder={searchPlaceholder}
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value)
                  setActiveIndex(0)
                }}
                className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-40"
              />
            </div>
          </div>
          <div id={`${baseId}-tree`} role="tree" aria-label={ariaLabel ?? allLabel} className="flex max-h-[404px] flex-col gap-px overflow-y-auto px-1.5 pt-1 pb-1.5">
            {rows.map((row, index) => {
              const selected = row.key === value
              const active = index === safeIndex
              const isAll = row.node === null
              return (
                <div key={row.key ?? '__all'}>
                  <div
                    id={optionId(index)}
                    role="treeitem"
                    aria-level={row.depth + 1}
                    aria-selected={selected}
                    aria-expanded={row.expandable ? row.expanded : undefined}
                    data-value={row.key ?? undefined}
                    onClick={() => apply(row.key)}
                    onMouseEnter={() => setActiveIndex(index)}
                    style={{ paddingLeft: 8 + row.depth * 20 }}
                    className={cn(
                      'flex h-[34px] cursor-pointer items-center gap-1.5 rounded-sm pr-2.5 text-ink',
                      selected ? 'bg-brand-red-soft' : active && 'bg-surface-alt'
                    )}
                  >
                    {row.expandable ? (
                      <span
                        aria-hidden="true"
                        onClick={(event) => {
                          event.stopPropagation()
                          if (row.key && !searching) toggle(row.key)
                        }}
                        className="flex size-3.5 shrink-0 items-center justify-center text-ink-60"
                      >
                        <Icon className="size-3.5">
                          <path d={row.expanded ? 'm6 9 6 6 6-6' : 'm9 18 6-6-6-6'} />
                        </Icon>
                      </span>
                    ) : (
                      <span aria-hidden="true" className="size-3.5 shrink-0" />
                    )}
                    <Icon className={cn('size-[15px] shrink-0', selected ? 'text-brand-red' : 'text-ink-60')}>
                      {isAll ? (
                        <>
                          <circle cx="12" cy="12" r="10" />
                          <path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20M2 12h20" />
                        </>
                      ) : (
                        <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
                      )}
                    </Icon>
                    <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
                      <span className={cn('truncate text-[13px]', selected ? 'font-semibold text-brand-red' : row.depth === 0 || isAll ? 'font-semibold' : 'font-medium')}>
                        {row.node ? row.node.value : allLabel}
                      </span>
                      {row.node?.label && <span className="truncate text-xs text-ink-40">{row.node.label}</span>}
                    </span>
                    <span className={cn('text-xs font-semibold', selected ? 'text-brand-red' : 'text-ink-60')}>{row.node ? row.node.count : total}</span>
                    {selected && (
                      <Icon className="size-3.5 shrink-0 text-brand-red">
                        <path d="M20 6 9 17l-5-5" />
                      </Icon>
                    )}
                  </div>
                  {isAll && <div aria-hidden="true" className="mx-1 my-1 h-px bg-border" />}
                </div>
              )
            })}
            {searching && rows.length === 1 && <p className="px-3 py-2 text-xs text-ink-60">{emptyLabel}</p>}
          </div>
          <div className="flex items-center justify-between border-t border-border bg-surface-alt px-3.5 py-2.5">
            <span className="flex items-center gap-3 text-[11px] text-ink-60">
              <span>
                <kbd className="rounded-sm border border-border-strong px-1 font-sans font-semibold text-ink-80">↑↓</kbd> выбор
              </span>
              <span>
                <kbd className="rounded-sm border border-border-strong px-1 font-sans font-semibold text-ink-80">←→</kbd> свернуть / раскрыть
              </span>
              <span>
                <kbd className="rounded-sm border border-border-strong px-1 font-sans font-semibold text-ink-80">Enter</kbd> применить
              </span>
            </span>
            <button type="button" onClick={() => apply(null)} className="cursor-pointer text-[13px] font-semibold text-info outline-none focus-visible:ring-2 focus-visible:ring-ring">
              {resetLabel}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
