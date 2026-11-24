import { ChevronLeft, ChevronRight } from '../../icons'
import { Chip } from '../../primitives/Chip'
import { HighlightedSpan } from '../HighlightedText'
import { CellValue } from './CellValue'
import { DetailsButton } from './DetailsButton'
import { filledFields, type ProgramColumn, type ProgramField, type ProgramRow } from './program-data'
import { useCarouselScroll } from './use-carousel-scroll'

type ProgramMiniCardProps = { title: string; id?: string; fields: ProgramField[] }

/** Mini card of the carousel (280 wide, height by content, equal along the strip): title, id, all filled fields, "Подробнее". */
export function ProgramMiniCard({ title, id, fields }: ProgramMiniCardProps) {
  return (
    <div
      role="listitem"
      className="flex w-[280px] shrink-0 snap-start flex-col gap-3.5 rounded-md border border-border bg-surface px-3 pt-3.5 pb-3"
    >
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-col gap-0.5">
          {id !== undefined && (
            <span className="text-xs text-ink-60">
              <HighlightedSpan text={id} />
            </span>
          )}
          <span className="line-clamp-2 text-sm leading-[1.35] font-semibold text-ink">
            <HighlightedSpan text={title} />
          </span>
        </div>
        <dl className="flex flex-col gap-1.5 text-xs">
          {fields.map((field, position) => (
            <div key={position} className="flex gap-2">
              <dt className="w-24 shrink-0 text-ink-60">
                <HighlightedSpan text={field.label} />
              </dt>
              <dd className="min-w-0 flex-1 font-medium text-ink">
                <CellValue value={field.value} format={field.format} label={field.label} lines={2} />
              </dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="mt-auto flex">
        <DetailsButton title={title} id={id} />
      </div>
    </div>
  )
}

type ProgramCarouselProps = { title?: string | undefined; ariaLabel?: string | undefined; columns: ProgramColumn[]; rows: ProgramRow[] }

/** `aria-disabled` rather than `disabled`: the pressed arrow keeps the keyboard focus when it reaches the edge. */
const arrowClass =
  'size-7 rounded-sm border-border-strong p-0 text-ink-80 hover:bg-surface-alt aria-disabled:pointer-events-none aria-disabled:opacity-40'

/** Carousel layout of the program list for narrow screens: all programs in a horizontal scroll-snap strip. */
export function ProgramCarousel({ title, ariaLabel, columns, rows }: ProgramCarouselProps) {
  const { index, total, canPrev, canNext, prev, next, setStrip } = useCarouselScroll(rows.length)
  const position = `${String(index + 1)} из ${String(total)}`
  return (
    <div
      role="group"
      aria-roledescription="карусель"
      aria-label={title ?? ariaLabel ?? 'Список программ'}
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
        className="flex w-full max-w-full snap-x items-stretch snap-mandatory gap-2 overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {rows.map((row, index) => (
          <ProgramMiniCard
            key={index}
            title={row.title}
            id={row.id}
            fields={filledFields(columns, row)}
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
