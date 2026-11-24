import { useState } from 'react'
import { cn } from '../../lib/cn'
import { HighlightedSpan } from '../HighlightedText'
import { LinkifiedText } from './LinkifiedText'
import { useOverflow } from './use-overflow'

export type ClampTextProps = {
  text: string
  lines: 2 | 4
  className?: string
  linkify?: boolean
}

/** Text clamped to `lines` lines; "ещё"/"свернуть" appears only when the text is cut. */
export function ClampText({ text, lines, className, linkify = false }: ClampTextProps) {
  const [expanded, setExpanded] = useState(false)
  const { ref, overflowing } = useOverflow<HTMLSpanElement>(`${String(lines)}:${text}`)
  return (
    <span className={cn('flex flex-col items-start gap-0.5 text-ink', className)}>
      <span
        ref={ref}
        className="block w-full overflow-hidden text-[13px] leading-[1.4] break-words"
        style={expanded ? undefined : { display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: lines }}
      >
        {linkify ? <LinkifiedText text={text} /> : <HighlightedSpan text={text} />}
      </span>
      {(overflowing || expanded) && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => {
            setExpanded((value) => !value)
          }}
          className="cursor-pointer rounded-sm text-xs leading-[1.4] font-medium text-accent-blue outline-none focus-visible:ring-2 focus-visible:ring-brand-red/40"
        >
          {expanded ? 'свернуть' : 'ещё'}
        </button>
      )}
    </span>
  )
}
