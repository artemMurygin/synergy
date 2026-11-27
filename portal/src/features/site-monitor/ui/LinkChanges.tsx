import { LINK_ADDED_PREFIX, LINK_REMOVED_PREFIX } from '../model/site-monitor.labels'
import type { ChangeBlock } from '../model/site-monitor.schema'
import { DiffLine } from './DiffLines'

export function LinkChanges({ links }: { links: NonNullable<ChangeBlock['links']> }) {
  return (
    <div className="flex flex-col gap-1.5">
      {links.pairs.map((pair, index) => (
        <div key={`${pair.text}${String(index)}`} className="flex flex-wrap items-center gap-2 rounded-sm bg-surface-alt px-3 py-[7px]">
          <span className="text-sm font-semibold text-ink">{pair.text}</span>
          <span className="break-all font-mono text-xs text-brand-red-hover">{pair.old}</span>
          <span aria-hidden="true" className="text-ink-60">→</span>
          <span className="break-all font-mono text-xs font-semibold text-success">{pair.new}</span>
        </div>
      ))}
      {links.removed.map((link, index) => (
        <DiffLine key={`r${String(index)}`} kind="removed">
          <span>{LINK_REMOVED_PREFIX}</span>
          {link.text ? `${link.text} ` : ''}
          <span className="break-all font-mono text-xs">{link.href}</span>
        </DiffLine>
      ))}
      {links.added.map((link, index) => (
        <DiffLine key={`a${String(index)}`} kind="added">
          <span>{LINK_ADDED_PREFIX}</span>
          {link.text ? `${link.text} ` : ''}
          <span className="break-all font-mono text-xs">{link.href}</span>
        </DiffLine>
      ))}
    </div>
  )
}
