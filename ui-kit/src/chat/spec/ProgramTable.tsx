import { useState } from 'react'
import { ChevronDown } from '../../icons'
import { cn } from '../../lib/cn'
import { HighlightedSpan } from '../HighlightedText'
import { formatCell } from './cell-format'
import { DetailsButton } from './DetailsButton'
import { DEFAULT_VISIBLE_ROWS, type ProgramColumn, type ProgramRow } from './program-data'

export type ProgramTableProps = {
  title?: string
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
export function ProgramTable({ title, columns, rows, visibleRows = DEFAULT_VISIBLE_ROWS }: ProgramTableProps) {
  const [expanded, setExpanded] = useState(false)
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
          <div
            role="region"
            tabIndex={0}
            aria-label={title ?? 'Список программ'}
            className="overflow-x-auto outline-none focus-visible:ring-2 focus-visible:ring-brand-red/40 focus-visible:ring-inset"
          >
            <table className="w-full min-w-max border-collapse text-left">
              {title !== undefined && (
                <caption className="px-3.5 py-2.5 text-left text-[13px] font-semibold text-ink">
                  <HighlightedSpan text={title} />
                </caption>
              )}
              <thead className="bg-surface-alt">
                <tr className="border-b border-border">
                  <th scope="col" className="px-3 py-2 pl-3.5 text-left text-xs font-medium whitespace-nowrap text-ink-60">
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
                    <td className="min-w-[188px] px-3 py-2.5 pl-3.5 align-middle">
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
                          'px-3 py-2.5 align-middle text-[13px] text-ink-80',
                          column.align === 'right' ? 'text-right tabular-nums' : 'text-left',
                        )}
                      >
                        <HighlightedSpan text={formatCell(row.values[column.key], column.format)} />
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
