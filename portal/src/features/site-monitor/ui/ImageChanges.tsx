import { useState } from 'react'
import { addedImagesLabel, hideRestLabel, removedImagesLabel, SECTION_TITLES, showRestImagesLabel } from '../model/site-monitor.labels'
import type { ImageSide } from '../model/block-images'
import { DIFF_LINES_LIMIT, DiffLine } from './DiffLines'

interface Row {
  kind: 'removed' | 'added'
  text: string
}

function rows(kind: Row['kind'], side: ImageSide): Row[] {
  if (side.names.length > 0) return side.names.map((text) => ({ kind, text }))
  if (side.count === 0) return []
  return [{ kind, text: kind === 'removed' ? removedImagesLabel(side.count) : addedImagesLabel(side.count) }]
}

export function ImageChanges({ images }: { images: { removed: ImageSide; added: ImageSide } }) {
  const [expanded, setExpanded] = useState(false)
  const all = [...rows('removed', images.removed), ...rows('added', images.added)]
  if (all.length === 0) return null
  const shown = expanded ? all : all.slice(0, DIFF_LINES_LIMIT)
  const hidden = all.length - shown.length

  return (
    <>
      <h4 className="mt-1 text-xs font-bold tracking-[0.03em] text-ink-60">{SECTION_TITLES.images}</h4>
      <div className="flex flex-col gap-1.5">
        {shown.map((row, index) => (
          <DiffLine key={`${row.kind}${String(index)}`} kind={row.kind}>
            {row.text}
          </DiffLine>
        ))}
        {hidden > 0 ? (
          <button type="button" onClick={() => setExpanded(true)} className="self-start py-1 text-[13px] font-semibold text-info">
            {showRestImagesLabel(hidden)}
          </button>
        ) : expanded && all.length > DIFF_LINES_LIMIT ? (
          <button type="button" onClick={() => setExpanded(false)} className="self-start py-1 text-[13px] font-semibold text-info">
            {hideRestLabel}
          </button>
        ) : null}
      </div>
    </>
  )
}
