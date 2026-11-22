import { useAui, useAuiState } from '@assistant-ui/react'
import { useCallback } from 'react'
import { useThreadActions } from '../thread-context'

export type ChatSend = {
  send: (text: string) => void
  /** The agent is answering (local run or server) or there is no connection. */
  disabled: boolean
}

/** null: outside of the chat provider. */
function useSafeRunning(): boolean | null {
  try {
    return useAuiState((s) => s.thread.isRunning)
  } catch {
    return null
  }
}

/** Sends a user message through assistant-ui; outside of the chat provider it is disabled. */
export function useChatSend(): ChatSend {
  const aui = useAui()
  const running = useSafeRunning()
  const { serverRunning, offline = false } = useThreadActions()
  const send = useCallback(
    (text: string) => {
      if (running !== null) aui.thread.append(text)
    },
    [aui, running],
  )
  return { send, disabled: running === null || running || serverRunning || offline }
}
