import { useState } from 'react'
import { ChevronDown } from '../../icons'
import { HighlightedSpan } from '../HighlightedText'
import { DEFAULT_VISIBLE_ROWS, visibleColumns, type ProgramColumn, type ProgramRow as ProgramRowData } from './program-data'
import { ProgramRow } from './ProgramRow'

export type ProgramRowsProps = {
  title?: string | undefined
  /** Accessible name of the list when there is no title (a named group). */
  ariaLabel?: string | undefined
  columns: ProgramColumn[]
  rows: ProgramRowData[]
  /** Rows shown before the spoiler. */
  visibleRows?: number
}

/** "Показать ещё N": reveals all hidden rows at once; absent once expanded. */
function Spoiler({ hiddenCount, onExpand }: { hiddenCount: number; onExpand: () => void }) {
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

/** Wide-screen layout of ProgramList: rows with a spoiler instead of a table (variant A). */
export function ProgramRows({ title, ariaLabel, columns: allColumns, rows, visibleRows = DEFAULT_VISIBLE_ROWS }: ProgramRowsProps) {
  const columns = visibleColumns(allColumns, rows)
  const [expanded, setExpanded] = useState(false)
  const shown = expanded ? rows : rows.slice(0, visibleRows)
  const hiddenCount = rows.length - shown.length
  if (rows.length === 0) {
    return (
      <p className="rounded-md border border-border bg-surface px-3.5 py-2.5 font-chat text-[13px] text-ink-60">
        {title !== undefined && (
          <span className="mr-2 font-semibold text-ink">
            <HighlightedSpan text={title} />.
          </span>
        )}
        Нет данных
      </p>
    )
  }
  return (
    <div className="flex w-full max-w-full min-w-0 flex-col gap-2 font-chat text-ink">
      {title !== undefined && (
        <p aria-hidden="true" className="text-[13px] leading-[1.35] font-semibold text-ink">
          <HighlightedSpan text={title} />
        </p>
      )}
      <div className="flex flex-col gap-px overflow-hidden rounded-md border border-border bg-border">
        <div role="list" aria-label={title ?? ariaLabel ?? 'Список программ'} className="flex flex-col gap-px">
          {shown.map((row, index) => (
            <ProgramRow key={index} row={row} columns={columns} />
          ))}
        </div>
        {hiddenCount > 0 && (
          <Spoiler
            hiddenCount={hiddenCount}
            onExpand={() => {
              setExpanded(true)
            }}
          />
        )}
      </div>
    </div>
  )
}
