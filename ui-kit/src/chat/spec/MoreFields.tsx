import { useId, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronUp } from '../../icons'
import { HighlightedSpan } from '../HighlightedText'
import { CellValue } from './CellValue'
import type { ProgramField } from './program-data'

export type MoreFieldsProps = {
  fields: readonly ProgramField[]
  /** Toolbar content before the toggle. */
  before?: ReactNode
  /** Toolbar content after the toggle. */
  after?: ReactNode
}

/** "Ещё 1 поле / 2 поля / 5 полей": Russian plural by the count. */
export function moreFieldsLabel(count: number): string {
  const last = count % 10
  const tens = count % 100
  const word = last === 1 && tens !== 11 ? 'поле' : last >= 2 && last <= 4 && (tens < 12 || tens > 14) ? 'поля' : 'полей'
  return `Ещё ${String(count)} ${word}`
}

/**
 * Toolbar of a row or a card with the "Ещё N полей" toggle and the folded fields under it. No fields: no toggle.
 * The label column is 84 wide on a card and 140 on a wide row (container query of the host).
 */
export function MoreFields({ fields, before, after }: MoreFieldsProps) {
  const [expanded, setExpanded] = useState(false)
  const panelId = useId()
  const hasFields = fields.length > 0
  return (
    <>
      <div className="flex items-center gap-2">
        {before}
        {hasFields && (
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={panelId}
            onClick={() => {
              setExpanded((value) => !value)
            }}
            className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-sm text-[13px] font-medium text-accent-blue outline-none @[480px]:px-1.5 focus-visible:ring-2 focus-visible:ring-brand-red/40"
          >
            {expanded ? 'Свернуть' : moreFieldsLabel(fields.length)}
            {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        )}
        {after}
      </div>
      {hasFields && expanded && (
        <dl id={panelId} className="flex flex-col gap-2 @[480px]:pt-1.5">
          {fields.map((field, index) => (
            <div key={index} className="flex gap-3">
              <dt className="w-[84px] shrink-0 text-xs text-ink-60 @[480px]:w-[140px]">
                <HighlightedSpan text={field.label} />
              </dt>
              <dd className="min-w-0 flex-1 text-[13px] font-medium break-words text-ink-80">
                <CellValue value={field.value} format={field.format} label={field.label} lines={2} />
              </dd>
            </div>
          ))}
        </dl>
      )}
    </>
  )
}
