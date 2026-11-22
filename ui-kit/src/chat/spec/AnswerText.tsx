import { parseSpecStream } from 'generative-frame/spec'
import { SpecRenderer } from 'generative-frame/spec/react'
import { useMemo } from 'react'
import { MarkdownText } from '../MarkdownText'
import { catalog } from './catalog'
import { hasSpecBlocks, splitAnswer } from './split-answer'
import { TableWidget } from './TableWidget'

const COMPONENTS = { Table: TableWidget }

const BUBBLE =
  'max-w-[85%] self-start rounded-2xl bg-surface-alt px-[18px] py-3 font-chat text-sm leading-[1.4] break-words text-ink'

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
        <SpecRenderer spec={parsed} catalog={catalog} components={COMPONENTS} streaming={streaming} />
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
  if (!hasSpecBlocks(text)) return <ProseBubble text={text} />
  return (
    <div className={`${BUBBLE} flex flex-col gap-3`}>
      {splitAnswer(text).map((segment, index) =>
        segment.kind === 'prose' ? (
          segment.text.trim() === '' ? null : <MarkdownText key={index} text={segment.text} />
        ) : (
          <SpecBlock key={index} body={segment.body} streaming={streaming} />
        ),
      )}
    </div>
  )
}
