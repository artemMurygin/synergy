import type { SpecComponentProps } from 'generative-frame/spec/react'
import { Inbox } from '../../icons'
import { useOptionalLayoutMode } from '../../layout/layout-mode'
import { BlockStub } from './block-stub'
import { toProgramListData } from './program-data'
import { ProgramCarousel } from './ProgramCarousel'
import { ProgramTable } from './ProgramTable'

/** Empty list: one line in a bordered card (design frames NG69M / is3Em). */
function EmptyList() {
  return (
    <div className="flex w-full items-center justify-center gap-2 rounded-md border border-border bg-surface p-3.5 font-chat">
      <Inbox size={16} className="text-ink-40" />
      <span className="text-[13px] text-ink-60">Нет данных</span>
    </div>
  )
}

/**
 * Program list block of the catalog: desktop draws a table, tablet and mobile a carousel.
 * Without a layout provider (a bare tree) the table is used.
 */
export function ProgramList({ props }: SpecComponentProps) {
  const mode = useOptionalLayoutMode() ?? 'desktop'
  const data = toProgramListData(props)
  // No usable columns, or every row the agent sent was unusable: show the stub, not an empty or "no data" block.
  if (!data || (data.suppliedRows > 0 && data.rows.length === 0)) return <BlockStub reason="invalid-props" />
  if (data.rows.length === 0) return <EmptyList />
  return mode === 'desktop' ? (
    <ProgramTable title={data.title} columns={data.columns} rows={data.rows} visibleRows={data.visibleRows} />
  ) : (
    <ProgramCarousel title={data.title} columns={data.columns} rows={data.rows} />
  )
}
