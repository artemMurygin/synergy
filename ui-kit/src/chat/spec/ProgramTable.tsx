import { useState } from 'react'
import { ChevronDown } from '../../icons'
import { cn } from '../../lib/cn'
import { HighlightedSpan } from '../HighlightedText'
import { CellValue } from './CellValue'
import { DetailsButton } from './DetailsButton'
import { DEFAULT_VISIBLE_ROWS, visibleColumns, type ProgramColumn, type ProgramRow } from './program-data'

export type ProgramTableProps = {
  title?: string | undefined
  /** Accessible name of the scroll region when there is no title (a named group). */
  ariaLabel?: string | undefined
  columns: ProgramColumn[]
  rows: ProgramRow[]
  /** Rows shown before the spoiler. */
  visibleRows?: number
}

type SpoilerProps = { hiddenCount: number; expanded: boolean; onExpand: () => void }

/** "Показать ещё N": reveals all hidden rows at once; absent once expanded. */
function Spoiler({ hiddenCount, expanded, onExpand }: SpoilerProps) {
  if (expanded || hiddenCount <= 0) return null
  return (
    <button
      type="button"
      onClick={onExpand}
      className="flex h-10 w-full items-center justify-center gap-1.5 bg-surface px-3.5 text-[13px] font-medium text-ink-80 outline-none hover:bg-surface-alt focus-visible:ring-2 focus-visible:ring-brand-red/40 focus-visible:ring-inset"
    >
      <ChevronDown size={16} className="text-ink-60" />
      {`Показать ещё ${String(hiddenCount)}`}
    </button>
  )
}

/** Desktop layout of ProgramList: a table inside the answer bubble, scrolls horizontally when wide. */
export function ProgramTable({ title, ariaLabel, columns: allColumns, rows, visibleRows = DEFAULT_VISIBLE_ROWS }: ProgramTableProps) {
  const columns = visibleColumns(allColumns, rows)
  const [expanded, setExpanded] = useState(false)
  // the pinned "Программа" column casts a shadow only once the table is scrolled sideways
  const [scrolled, setScrolled] = useState(false)
  const pinned = cn('sticky left-0 z-10 border-r border-border', scrolled && 'shadow-[4px_0_6px_-2px_var(--color-shadow-card)]')
  const shown = expanded ? rows : rows.slice(0, visibleRows)
  const hiddenCount = rows.length - shown.length
  return (
    <div className="w-full max-w-full overflow-hidden rounded-md border border-border bg-surface font-chat text-ink">
      {rows.length === 0 ? (
        <p className="px-3.5 py-2.5 text-[13px] text-ink-60">
          {title !== undefined && (
            <span className="mr-2 font-semibold text-ink">
              <HighlightedSpan text={title} />.
            </span>
          )}
          Нет данных
        </p>
      ) : (
        <>
          {/* the visible title stays outside the horizontal scroll, otherwise it slides away with the columns */}
          {title !== undefined && (
            <p aria-hidden="true" className="px-3.5 py-2.5 text-[13px] font-semibold text-ink">
              <HighlightedSpan text={title} />
            </p>
          )}
          <div
            role="region"
            tabIndex={0}
            aria-label={title ?? ariaLabel ?? 'Список программ'}
            className="overflow-x-auto outline-none focus-visible:ring-2 focus-visible:ring-brand-red/40 focus-visible:ring-inset"
            onScroll={(event) => {
              setScrolled(event.currentTarget.scrollLeft > 0)
            }}
          >
            <table className="w-full min-w-max border-collapse text-left">
              {title !== undefined && (
                <caption className="sr-only">{title}</caption>
              )}
              <thead className="bg-surface-alt">
                <tr className="border-b border-border">
                  <th
                    scope="col"
                    className={cn(pinned, 'bg-surface-alt px-3 py-2 pl-3.5 text-left text-xs font-medium whitespace-nowrap text-ink-60')}
                  >
                    <HighlightedSpan text="Программа" />
                  </th>
                  {columns.map((column) => (
                    <th
                      key={column.key}
                      scope="col"
                      className={cn(
                        'px-3 py-2 text-xs font-medium whitespace-nowrap text-ink-60',
                        column.align === 'right' ? 'text-right' : 'text-left',
                      )}
                    >
                      <HighlightedSpan text={column.label} />
                    </th>
                  ))}
                  <th scope="col" className="px-3 py-2 pr-3.5">
                    <span className="sr-only">Действие</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((row, index) => (
                  <tr key={index} className="border-b border-border last:border-b-0">
                    <td className={cn(pinned, 'min-w-[188px] max-w-[226px] bg-surface px-3 py-2.5 pl-3.5 align-top')}>
                      <div className="text-[13px] leading-[18px] font-medium text-ink">
                        <HighlightedSpan text={row.title} />
                      </div>
                      {row.id !== undefined && (
                        <div className="text-xs leading-[15px] text-ink-60">
                          <HighlightedSpan text={row.id} />
                        </div>
                      )}
                    </td>
                    {columns.map((column) => (
                      <td
                        key={column.key}
                        className={cn(
                          'px-3 py-2.5 align-top text-[13px] text-ink-80',
                          column.align === 'right' ? 'text-right tabular-nums whitespace-nowrap' : 'text-left',
                        )}
                      >
                        {/* text cells are capped so that long values wrap and ClampText can cut them to two lines */}
                        <div className={column.format === 'text' ? 'max-w-[220px] min-w-[88px]' : undefined}>
                          <CellValue value={row.values[column.key]} format={column.format} label={column.label} lines={2} />
                        </div>
                      </td>
                    ))}
                    <td className="px-3 py-2.5 pr-3.5 text-right align-middle">
                      <DetailsButton title={row.title} id={row.id} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Spoiler hiddenCount={hiddenCount} expanded={expanded} onExpand={() => {
              setExpanded(true)
            }} />
        </>
      )}
    </div>
  )
}
