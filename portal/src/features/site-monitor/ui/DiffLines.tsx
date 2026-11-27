import { useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { hideRestLabel, showRestLabel } from '../model/site-monitor.labels'
import type { ChangeBlock } from '../model/site-monitor.schema'

export const DIFF_LINES_LIMIT = 12

/* Diff Line / Master: «−» on brand-red-soft for the old line, «+» on success-soft for the new one. */
export function DiffLine({ kind, children }: { kind: 'removed' | 'added'; children: ReactNode }) {
  const removed = kind === 'removed'
  return (
    <div
      data-kind={kind}
      className={cn('flex w-full gap-2.5 rounded-sm px-3 py-[7px] text-sm leading-[1.4]', removed ? 'bg-brand-red-soft' : 'bg-success-soft')}
    >
      <span aria-hidden="true" className={cn('font-bold', removed ? 'text-brand-red-hover' : 'text-success')}>
        {removed ? '−' : '+'}
      </span>
      <span className="min-w-0 flex-1 break-words text-ink-80">{children}</span>
    </div>
  )
}

export interface DiffLinesProps {
  text: NonNullable<ChangeBlock['text']>
  limit?: number
}

export function DiffLines({ text, limit = DIFF_LINES_LIMIT }: DiffLinesProps) {
  const [expanded, setExpanded] = useState(false)
  const removed = expanded ? text.removedLines : text.removedLines.slice(0, limit)
  const added = expanded ? text.addedLines : text.addedLines.slice(0, limit)
  const hidden = text.removedLines.length - removed.length + (text.addedLines.length - added.length)

  return (
    <div className="flex flex-col gap-1.5">
      {removed.map((line, index) => (
        <DiffLine key={`r${String(index)}`} kind="removed">
          {line}
        </DiffLine>
      ))}
      {added.map((line, index) => (
        <DiffLine key={`a${String(index)}`} kind="added">
          {line}
        </DiffLine>
      ))}
      {hidden > 0 ? (
        <button type="button" onClick={() => setExpanded(true)} className="self-start py-1 text-[13px] font-semibold text-info">
          {showRestLabel(hidden)}
        </button>
      ) : expanded && (text.removedLines.length > limit || text.addedLines.length > limit) ? (
        <button type="button" onClick={() => setExpanded(false)} className="self-start py-1 text-[13px] font-semibold text-info">
          {hideRestLabel}
        </button>
      ) : null}
    </div>
  )
}
