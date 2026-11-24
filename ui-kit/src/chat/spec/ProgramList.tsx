import type { SpecComponentProps } from 'generative-frame/spec/react'
import { Inbox } from '../../icons'
import { useOptionalLayoutMode } from '../../layout/layout-mode'
import { BlockStub } from './block-stub'
import { groupRows, toProgramListData } from './program-data'
import { ProgramGroup } from './ProgramGroup'
import { HighlightedSpan } from '../HighlightedText'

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
  const layout = mode === 'desktop' ? 'table' : 'carousel'
  const groups = groupRows(data.rows)
  const [only] = groups
  // One group: no level heading, the list is the whole block.
  if (groups.length === 1 && only !== undefined) {
    return (
      <ProgramGroup
        title={data.title}
        count={only.rows.length}
        columns={data.columns}
        rows={only.rows}
        visibleRows={data.visibleRows}
        layout={layout}
      />
    )
  }
  return (
    <div className="flex w-full max-w-full min-w-0 flex-col gap-3.5 font-chat">
      {data.title !== undefined && (
        <p className="text-[13px] leading-[1.35] font-semibold text-ink">
          <HighlightedSpan text={data.title} />
        </p>
      )}
      {groups.map((group, index) => (
        <ProgramGroup
          key={group.label ?? `ungrouped-${String(index)}`}
          label={group.label}
          count={group.rows.length}
          columns={data.columns}
          rows={group.rows}
          visibleRows={data.visibleRows}
          layout={layout}
        />
      ))}
    </div>
  )
}
