import type { SpecPlaceholderProps } from 'generative-frame/spec/react'

/** Neutral stand-in for a block that cannot be drawn: unknown component or no usable data. */
export function BlockStub({ reason }: { reason?: SpecPlaceholderProps['reason'] }) {
  if (reason === 'pending') return null
  return (
    <div role="note" className="w-full rounded-lg border border-border px-3 py-2 font-chat text-xs text-ink-60">
      Не удалось показать блок
    </div>
  )
}
