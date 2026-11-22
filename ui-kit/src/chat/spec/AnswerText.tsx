import { parseSpecStream } from 'generative-frame/spec'
import { SpecRenderer, type SpecComponentProps, type SpecPlaceholderProps } from 'generative-frame/spec/react'
import { useMemo } from 'react'
import { MarkdownText } from '../MarkdownText'
import { catalog } from './catalog'
import { hasSpecBlocks, splitAnswer } from './split-answer'
import { toProgramListData } from './program-data'
import { TableWidget } from './TableWidget'

/** Temporary bridge: ProgramList is drawn by the spike table until ProgramList/ProgramCard land (group 6). */
function ProgramListBridge(component: SpecComponentProps) {
  const data = toProgramListData(component.props)
  if (!data) return null
  return (
    <TableWidget
      {...component}
      props={{ title: data.title, columns: data.columns, rows: data.rows.map((row) => row.values) }}
    />
  )
}

const COMPONENTS = { ProgramList: ProgramListBridge }

/** Neutral stand-in for an element that cannot be drawn: unknown component or invalid data. */
function BlockStub({ reason }: SpecPlaceholderProps) {
  if (reason === 'pending') return null
  return (
    <div role="note" className="w-full rounded-lg border border-border px-3 py-2 font-chat text-xs text-ink-60">
      Не удалось показать блок
    </div>
  )
}

const BUBBLE_BASE = 'rounded-2xl bg-surface-alt py-3 font-chat text-sm leading-[1.4] break-words text-ink'
const BUBBLE = `${BUBBLE_BASE} max-w-[85%] self-start px-[18px]`
/** Bubble with blocks: the full column width, padding 12/14 and gap 12 as in the design. */
const BLOCK_BUBBLE = `${BUBBLE_BASE.replace('rounded-2xl', 'rounded-lg')} flex w-full min-w-0 flex-col gap-3 px-[14px]`

function ProseBubble({ text }: { text: string }) {
  return (
    <div className={BUBBLE}>
      <MarkdownText text={text} />
    </div>
  )
}

/** One spec block parsed on its own, so several blocks never overwrite each other's root. */
function SpecBlock({ body, streaming }: { body: string; streaming: boolean }) {
  const parsed = useMemo(() => {
    try {
      const { spec } = parseSpecStream(body, { mode: 'inline' })
      return spec.root !== '' && spec.elements[spec.root] !== undefined ? spec : null
    } catch {
      return null
    }
  }, [body])

  if (parsed) {
    return (
      <div className="w-full min-w-0">
        <SpecRenderer spec={parsed} catalog={catalog} components={COMPONENTS} placeholder={BlockStub} streaming={streaming} />
      </div>
    )
  }
  if (streaming) return null
  return (
    <pre className="max-w-full overflow-x-auto rounded-lg bg-surface-sunken px-3 py-2 font-mono text-xs whitespace-pre-wrap text-ink-80">
      <code>{body}</code>
    </pre>
  )
}

/**
 * Text part of an answer: markdown and widgets in the order of the source text, all inside one bubble.
 * Without spec blocks it renders the same single bubble as before.
 */
export function AnswerText({ text, streaming = false }: { text: string; streaming?: boolean }) {
  if (!hasSpecBlocks(text)) {
    // an incomplete opening line at the end of a streaming text is hidden, the rest stays as it was
    const prose = streaming ? splitAnswer(text, true)[0] : undefined
    const shown = prose?.kind === 'prose' ? prose.text : text
    return prose === undefined && streaming ? null : <ProseBubble text={shown} />
  }
  return (
    <div className={BLOCK_BUBBLE}>
      {splitAnswer(text, streaming).map((segment, index) =>
        segment.kind === 'prose' ? (
          segment.text.trim() === '' ? null : <MarkdownText key={index} text={segment.text} />
        ) : (
          <SpecBlock key={index} body={segment.body} streaming={streaming} />
        ),
      )}
    </div>
  )
}
