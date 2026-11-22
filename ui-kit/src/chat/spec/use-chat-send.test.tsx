import type { ChatModelAdapter } from '@assistant-ui/react'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { ThreadActionsContext, type ThreadActions } from '../thread-context'
import { RuntimeHarness } from '../test-helpers'
import { useChatSend } from './use-chat-send'

const received: string[] = []
let release: (() => void) | null = null

const adapter: ChatModelAdapter = {
  async *run({ messages }) {
    const part = messages.at(-1)?.content.at(0)
    received.push(part?.type === 'text' ? part.text : '')
    await new Promise<void>((resolve) => {
      release = resolve
    })
    yield { content: [{ type: 'text', text: 'ok' }] }
  },
}

function Probe() {
  const { send, disabled } = useChatSend()
  return (
    <button
      type="button"
      data-disabled={String(disabled)}
      onClick={() => {
        send('Привет')
      }}
    >
      go
    </button>
  )
}

const base: ThreadActions = { serverRunning: false, onRetry: () => undefined, onCancel: () => undefined }

function setup(actions: Partial<ThreadActions> = {}) {
  received.length = 0
  release = null
  render(
    <RuntimeHarness adapter={adapter}>
      <ThreadActionsContext.Provider value={{ ...base, ...actions }}>
        <Probe />
      </ThreadActionsContext.Provider>
    </RuntimeHarness>,
  )
  return screen.getByRole('button', { name: 'go' })
}

describe('useChatSend', () => {
  it('sends the text as a user message and is disabled while the local run lasts', async () => {
    const button = setup()
    expect(button.getAttribute('data-disabled')).toBe('false')
    await userEvent.click(button)
    await waitFor(() => {
      expect(received).toEqual(['Привет'])
    })
    await waitFor(() => {
      expect(button.getAttribute('data-disabled')).toBe('true')
    })
    await act(async () => {
      release?.()
      await Promise.resolve()
    })
    await waitFor(() => {
      expect(button.getAttribute('data-disabled')).toBe('false')
    })
  })

  it('is disabled while the server runs the agent', () => {
    expect(setup({ serverRunning: true }).getAttribute('data-disabled')).toBe('true')
  })

  it('is disabled when offline', () => {
    expect(setup({ offline: true }).getAttribute('data-disabled')).toBe('true')
  })

  it('is safely disabled outside of the chat provider', async () => {
    render(<Probe />)
    const button = screen.getByRole('button', { name: 'go' })
    expect(button.getAttribute('data-disabled')).toBe('true')
    await userEvent.click(button)
  })
})
