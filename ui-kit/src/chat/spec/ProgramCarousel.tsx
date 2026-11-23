import { ChevronLeft, ChevronRight } from '../../icons'
import { Chip } from '../../primitives/Chip'
import { HighlightedSpan } from '../HighlightedText'
import { formatCell } from './cell-format'
import { DetailsButton } from './DetailsButton'
import type { ProgramColumn, ProgramField, ProgramRow } from './program-data'
import { useCarouselScroll } from './use-carousel-scroll'

/** Fields of a mini card: the first columns of the agent. */
const MINI_CARD_FIELDS = 3

type ProgramMiniCardProps = { title: string; id?: string; fields: ProgramField[] }

/** Mini card of the carousel (260 x 204): title up to two lines, id, first three fields, "Подробнее". */
export function ProgramMiniCard({ title, id, fields }: ProgramMiniCardProps) {
  return (
    <div
      role="listitem"
      className="flex h-[204px] w-[260px] shrink-0 snap-start flex-col justify-between rounded-md border border-border bg-surface p-3.5"
    >
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-col gap-0.5">
          {id !== undefined && (
            <span className="text-xs text-ink-60">
              <HighlightedSpan text={id} />
            </span>
          )}
          <span className="line-clamp-2 h-[38px] text-sm leading-[1.35] font-semibold text-ink">
            <HighlightedSpan text={title} />
          </span>
        </div>
        <dl className="flex flex-col gap-1 text-[13px]">
          {fields.map((field, position) => (
            <div key={position} className="flex gap-2">
              <dt className="w-[116px] shrink-0 text-ink-60">
                <HighlightedSpan text={field.label} />
              </dt>
              <dd className="min-w-0 flex-1 font-medium text-ink">
                <HighlightedSpan text={formatCell(field.value, field.format)} />
              </dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="flex">
        <DetailsButton title={title} id={id} />
      </div>
    </div>
  )
}

type ProgramCarouselProps = { title?: string; columns: ProgramColumn[]; rows: ProgramRow[] }

/** `aria-disabled` rather than `disabled`: the pressed arrow keeps the keyboard focus when it reaches the edge. */
const arrowClass =
  'size-7 rounded-sm border-border-strong p-0 text-ink-80 hover:bg-surface-alt aria-disabled:pointer-events-none aria-disabled:opacity-40'

/** Carousel layout of the program list for narrow screens: all programs in a horizontal scroll-snap strip. */
export function ProgramCarousel({ title, columns, rows }: ProgramCarouselProps) {
  const { index, total, canPrev, canNext, prev, next, setStrip } = useCarouselScroll(rows.length)
  const shown = columns.slice(0, MINI_CARD_FIELDS)
  const position = `${String(index + 1)} из ${String(total)}`
  return (
    <div
      role="group"
      aria-roledescription="карусель"
      aria-label={title ?? 'Список программ'}
      className="flex w-full max-w-full min-w-0 flex-col gap-2.5 font-chat"
    >
      {title !== undefined && (
        <p className="text-[13px] leading-[1.35] font-semibold text-ink">
          <HighlightedSpan text={title} />
        </p>
      )}
      <div
        ref={setStrip}
        role="list"
        className="flex w-full max-w-full snap-x snap-mandatory gap-2 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {rows.map((row, index) => (
          <ProgramMiniCard
            key={index}
            title={row.title}
            id={row.id}
            fields={shown.map((column) => ({
              label: column.label,
              value: row.values[column.key] ?? null,
              format: column.format,
            }))}
          />
        ))}
      </div>
      <div className="flex items-center justify-between">
        <span aria-hidden="true" className="text-xs font-medium text-ink-60">
          {position}
        </span>
        <span role="status" className="sr-only">
          {position}
        </span>
        <div className="flex gap-1.5">
          <Chip aria-label="Назад" aria-disabled={!canPrev} onClick={prev} className={arrowClass}>
            <ChevronLeft size={16} />
          </Chip>
          <Chip aria-label="Вперёд" aria-disabled={!canNext} onClick={next} className={arrowClass}>
            <ChevronRight size={16} />
          </Chip>
        </div>
      </div>
    </div>
  )
}
