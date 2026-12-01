import { META_COLUMNS } from '../model/site-monitor.labels'
import type { ChangeCard } from '../model/site-monitor.schema'
import { DiffLine } from './DiffLines'

function Side({ kind, value }: { kind: 'removed' | 'added'; value: string | null }) {
  if (value === null || value === '') return <span className="px-3 py-[7px] text-sm text-ink-40">—</span>
  return <DiffLine kind={kind}>{value}</DiffLine>
}

/* Meta Table: «поле — было — стало» in three columns; below 640px each field is a pair under its name. */
export function MetaTable({ meta }: { meta: ChangeCard['meta'] }) {
  return (
    <div className="overflow-hidden rounded-md border border-border">
      <div aria-hidden="true" className="hidden gap-4 bg-surface-alt px-3.5 py-2 text-[11px] font-bold tracking-[0.06em] text-ink-60 sm:flex">
        <span className="w-[220px] shrink-0">{META_COLUMNS.field}</span>
        <span className="flex-1">{META_COLUMNS.old}</span>
        <span className="flex-1">{META_COLUMNS.new}</span>
      </div>
      {meta.map((row, index) => (
        <div
          key={`${row.field}${String(index)}`}
          data-testid="meta-row"
          className="flex flex-col gap-1.5 border-t border-border px-3.5 py-2.5 first:border-t-0 sm:flex-row sm:gap-4 sm:first:border-t"
        >
          <div className="text-[13px] font-semibold text-ink sm:w-[220px] sm:shrink-0">{row.field}</div>
          <div className="min-w-0 sm:flex-1">
            <Side kind="removed" value={row.old} />
          </div>
          <div className="min-w-0 sm:flex-1">
            <Side kind="added" value={row.new} />
          </div>
        </div>
      ))}
    </div>
  )
}
