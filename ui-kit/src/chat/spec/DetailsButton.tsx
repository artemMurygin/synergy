import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight } from '../../icons'
import { Chip } from '../../primitives/Chip'
import { useChatSend } from './use-chat-send'

type DetailsButtonProps = {
  title: string
  id?: string
}

/** How long the button waits for the run to start before it is unlocked again. */
const NO_RUN_UNLOCK_MS = 3000

function subject(id?: string): string {
  return id?.startsWith('КРС-') ? 'курсе' : 'программе'
}

export function detailsMessage(title: string, id?: string): string {
  return `Расскажи подробнее о ${subject(id)} «${title}»${id ? ` (${id})` : ''}`
}

/** "Подробнее": asks the agent about the program; blocked until the answer (no double send). */
export function DetailsButton({ title, id }: DetailsButtonProps) {
  const { send, disabled } = useChatSend()
  const [sent, setSent] = useState(false)
  const sentRef = useRef(false)
  const started = useRef(false)

  useEffect(() => {
    if (!sent) return
    const unlock = () => {
      started.current = false
      sentRef.current = false
      setSent(false)
    }
    if (disabled) {
      started.current = true
      return
    }
    if (started.current) {
      unlock()
      return
    }
    // the send did not start a run (it failed or was refused): do not keep the button locked for good
    const timer = setTimeout(unlock, NO_RUN_UNLOCK_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [sent, disabled])

  return (
    <Chip
      aria-label={`Подробнее о ${subject(id)} «${title}»`}
      disabled={disabled || sent}
      onClick={() => {
        if (sentRef.current || disabled) return
        sentRef.current = true
        setSent(true)
        send(detailsMessage(title, id))
      }}
      className="h-8 gap-1 rounded-sm border-transparent bg-surface-alt pr-2 pl-3 text-[13px] text-ink-80 hover:border-border hover:bg-surface-alt"
    >
      Подробнее
      <ArrowUpRight size={14} className="text-ink-40" />
    </Chip>
  )
}
