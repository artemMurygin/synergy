import { useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { groupPagesBySection } from '../model/page-groups'
import { OPEN_PAGE_LABEL, formatNumber, hidePagesLabel, showMorePagesLabel } from '../model/site-monitor.labels'
import { ChevronDown, ExternalLink, Folder, Minus, Plus } from './icons'

export const GROUP_PAGES_LIMIT = 3

export interface GroupPage {
  url: string
  title: string | null
  section: string
}

interface PageGroupListProps<T extends GroupPage> {
  items: readonly T[]
  /** added pages get a green plus, removed ones a red minus */
  variant: 'added' | 'removed'
  limit?: number
  /** the right part of a row (the removal reason) */
  renderTrailing?: (item: T) => ReactNode
}

/** the page title, or null when it is missing or blank */
export function pageTitle(title: string | null): string | null {
  return title === null || title.trim() === '' ? null : title
}

/** the path of a page address: `/about/blog/post` */
export function pagePath(url: string): string {
  try {
    const { pathname, search } = new URL(url)
    return pathname + search
  } catch {
    return url
  }
}

/** Pages grouped by site section (frames Jtmo0, slwQt): the first rows of a group, the rest behind a "show more" link. */
export function PageGroupList<T extends GroupPage>({ items, variant, limit = GROUP_PAGES_LIMIT, renderTrailing }: PageGroupListProps<T>) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const groups = groupPagesBySection(items, limit)
  const toggle = (section: string) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (!next.delete(section)) next.add(section)
      return next
    })

  return (
    <div className="flex flex-col gap-5">
      {groups.map((group) => {
        const open = expanded.has(group.section)
        const rows = open ? items.filter((item) => item.section === group.section) : group.items
        return (
          <section key={group.section} aria-label={group.section} className="flex flex-col rounded-lg bg-surface px-5 pt-1.5 pb-2.5">
            <header className="flex items-center gap-2.5 py-2.5">
              <span className="text-ink-60"><Folder /></span>
              <h3 className="text-[13px] leading-4 font-semibold text-ink-80">{group.section}</h3>
              <span
                data-testid={`group-count-${group.section}`}
                className="inline-flex items-center rounded-pill bg-surface-sunken px-3 py-1.5 text-xs leading-3.5 font-semibold text-ink-60"
              >
                {formatNumber(group.total)}
              </span>
            </header>
            {rows.map((item) => (
              <div key={item.url} className="flex items-center gap-3 py-2.5">
                <span
                  aria-hidden="true"
                  className={cn(
                    'flex size-6 shrink-0 items-center justify-center rounded-pill',
                    variant === 'added' ? 'bg-success-soft text-success' : 'bg-brand-red-soft text-brand-red'
                  )}
                >
                  {variant === 'added' ? <Plus /> : <Minus />}
                </span>
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={OPEN_PAGE_LABEL}
                  className="group flex min-w-0 flex-1 items-center gap-3 rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className={cn('truncate text-[15px] leading-[18px] font-semibold group-hover:underline', variant === 'added' ? 'text-info' : 'text-ink')}>
                      {pageTitle(item.title) ?? pagePath(item.url)}
                    </span>
                    {pageTitle(item.title) !== null && <span className="truncate text-xs leading-[15px] text-ink-60">{pagePath(item.url)}</span>}
                  </span>
                  <span className="shrink-0 text-ink-40"><ExternalLink /></span>
                </a>
                {renderTrailing?.(item)}
              </div>
            ))}
            {group.hiddenCount > 0 && (
              <button
                type="button"
                aria-expanded={open}
                onClick={() => toggle(group.section)}
                className="flex items-center gap-1.5 self-start rounded-sm pt-2.5 pb-1 text-[13px] leading-[15px] font-semibold text-info hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <span className={cn(open && 'rotate-180')}><ChevronDown size={14} /></span>
                {open ? hidePagesLabel : showMorePagesLabel(group.hiddenCount)}
              </button>
            )}
          </section>
        )
      })}
    </div>
  )
}
