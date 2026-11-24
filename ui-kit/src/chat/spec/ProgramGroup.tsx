import { HighlightedSpan } from '../HighlightedText'
import type { ProgramColumn, ProgramRow } from './program-data'
import { ProgramCarousel } from './ProgramCarousel'
import { ProgramTable } from './ProgramTable'

export type ProgramGroupProps = {
  label?: string | undefined
  /** List title, used by an unnamed single group only. */
  title?: string | undefined
  count: number
  columns: ProgramColumn[]
  rows: ProgramRow[]
  visibleRows: number
  layout: 'table' | 'carousel'
}

/** One education level of the list: a heading "<group> · N" and its own table or carousel (empty columns hidden per group). */
export function ProgramGroup({ label, title, count, columns, rows, visibleRows, layout }: ProgramGroupProps) {
  const body =
    layout === 'table' ? (
      <ProgramTable title={title} ariaLabel={label} columns={columns} rows={rows} visibleRows={visibleRows} />
    ) : (
      <ProgramCarousel title={title} ariaLabel={label} columns={columns} rows={rows} />
    )
  if (label === undefined) return body
  return (
    <div role="group" aria-label={label} className="flex w-full max-w-full min-w-0 flex-col gap-2">
      <h4 className="text-sm leading-[1.2] font-semibold text-ink">
        <HighlightedSpan text={label} />
        <span className="font-medium text-ink-60">{` · ${String(count)}`}</span>
      </h4>
      {body}
    </div>
  )
}
