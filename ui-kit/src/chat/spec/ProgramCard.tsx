import type { SpecComponentProps } from 'generative-frame/spec/react'
import { HighlightedSpan } from '../HighlightedText'
import { BlockStub } from './block-stub'
import { CellValue } from './CellValue'
import { ClampText } from './ClampText'
import { toProgramCardData, type ProgramField } from './program-data'

function FieldList({ fields }: { fields: ProgramField[] }) {
  return (
    <dl className="flex flex-col gap-2">
      {fields.map((field, index) => (
        <div key={index} className="flex gap-3 text-[13px] leading-[1.4]">
          <dt className="w-[120px] shrink-0 text-ink-60 @[480px]:w-[168px]">
            <HighlightedSpan text={field.label} />
          </dt>
          <dd className="min-w-0 flex-1 font-medium break-words text-ink">
            <CellValue value={field.value} format={field.format} label={field.label} linkify />
          </dd>
        </div>
      ))}
    </dl>
  )
}

/** Program card of the catalog: title, subtitle, "label: value" fields and sections; values wrap, never widen the chat. */
export function ProgramCard({ props }: SpecComponentProps) {
  const data = toProgramCardData(props)
  // No title, or every field the agent sent was unusable: show the stub instead of a card with a bare heading.
  if (!data || (data.suppliedFields > 0 && data.fields.length === 0 && data.sections.every((s) => s.fields.length === 0 && s.text === undefined))) {
    return <BlockStub reason="invalid-props" />
  }
  return (
    <div className="@container flex w-full max-w-full min-w-0 flex-col gap-3.5 rounded-md border border-border bg-surface p-4 font-chat text-ink">
      <div className="flex flex-col gap-1">
        <h3 className="text-lg leading-[1.25] font-semibold break-words">
          <HighlightedSpan text={data.title} />
        </h3>
        {data.subtitle !== undefined && (
          <p className="text-[13px] break-words text-ink-60">
            <HighlightedSpan text={data.subtitle} />
          </p>
        )}
      </div>
      {data.fields.length > 0 && <FieldList fields={data.fields} />}
      {data.sections.map((section, index) => (
        <section
          key={index}
          role="group"
          aria-label={section.title}
          className="flex flex-col gap-2 border-t border-border pt-3.5"
        >
          <h4 className="text-[13px] font-semibold break-words">
            <HighlightedSpan text={section.title} />
          </h4>
          {section.fields.length > 0 && <FieldList fields={section.fields} />}
          {section.text !== undefined && <ClampText text={section.text} lines={4} className="text-ink-80" linkify />}
        </section>
      ))}
    </div>
  )
}
