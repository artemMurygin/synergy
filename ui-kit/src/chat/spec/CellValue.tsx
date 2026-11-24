import { HighlightedSpan } from '../HighlightedText'
import { formatCell, type Cell, type CellFormat } from './cell-format'
import { ClampText } from './ClampText'
import { FlagChip } from './FlagChip'
import { LinkifiedText } from './LinkifiedText'

export type CellValueProps = { value: Cell | undefined; format: CellFormat; label: string; lines?: 2 | 4 | undefined; linkify?: boolean }

/** Value of a cell or field: a flag that is on is a chip with the label; text is clamped when `lines` is set. */
export function CellValue({ value, format, label, lines, linkify = false }: CellValueProps) {
  if (format === 'flag' && value === true) return <FlagChip label={label} />
  const text = formatCell(value, format)
  if (lines === undefined) return linkify ? <LinkifiedText text={text} /> : <HighlightedSpan text={text} />
  return <ClampText text={text} lines={lines} linkify={linkify} />
}
