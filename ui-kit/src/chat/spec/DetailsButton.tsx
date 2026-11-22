import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight } from '../../icons'
import { Chip } from '../../primitives/Chip'
import { useChatSend } from './use-chat-send'

type DetailsButtonProps = {
  title: string
  id?: string
}

export function detailsMessage(title: string, id?: string): string {
  return `Расскажи подробнее о программе «${title}»${id ? ` (${id})` : ''}`
}

/** "Подробнее": asks the agent about the program; blocked until the answer (no double send). */
export function DetailsButton({ title, id }: DetailsButtonProps) {
  const { send, disabled } = useChatSend()
  const [sent, setSent] = useState(false)
  const sentRef = useRef(false)
  const started = useRef(false)

  useEffect(() => {
    if (!sent) return
    if (disabled) started.current = true
    else if (started.current) {
      started.current = false
      sentRef.current = false
      setSent(false)
    }
  }, [sent, disabled])

  return (
    <Chip
      aria-label={`Подробнее о программе «${title}»`}
      disabled={disabled || sent}
      onClick={() => {
        if (sentRef.current || disabled) return
        sentRef.current = true
        setSent(true)
        send(detailsMessage(title, id))
      }}
      className="h-7 gap-1 rounded-sm border-transparent bg-surface-alt pr-2 pl-2.5 text-xs text-ink-80 hover:border-border hover:bg-surface-alt"
    >
      Подробнее
      <ArrowUpRight size={14} className="text-ink-40" />
    </Chip>
  )
}
