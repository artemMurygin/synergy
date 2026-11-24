import type { ChatModelAdapter } from '@assistant-ui/react'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { ThreadActionsContext, type ThreadActions } from '../thread-context'
import { RuntimeHarness } from '../test-helpers'
import { DetailsButton, detailsMessage } from './DetailsButton'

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

const base: ThreadActions = { serverRunning: false, onRetry: () => undefined, onCancel: () => undefined }

function setup(props: { title: string; id?: string }, actions: Partial<ThreadActions> = {}) {
  received.length = 0
  release = null
  render(
    <RuntimeHarness adapter={adapter}>
      <ThreadActionsContext.Provider value={{ ...base, ...actions }}>
        <DetailsButton {...props} />
      </ThreadActionsContext.Provider>
    </RuntimeHarness>,
  )
  const button = screen.getByRole('button', { name: /Подробнее/ })
  if (!(button instanceof HTMLButtonElement)) throw new Error('expected a button')
  return button
}

describe('detailsMessage', () => {
  it('asks about a course for a КРС- id and about a program otherwise', () => {
    expect(detailsMessage('Excel', 'КРС-0012')).toBe('Расскажи подробнее о курсе «Excel» (КРС-0012)')
    expect(detailsMessage('Менеджмент', 'БАК-1')).toBe('Расскажи подробнее о программе «Менеджмент» (БАК-1)')
    expect(detailsMessage('Менеджмент')).toBe('Расскажи подробнее о программе «Менеджмент»')
  })
})

describe('DetailsButton', () => {
  it('names the button after a course or a program', () => {
    expect(setup({ title: 'Excel', id: 'КРС-1' }).getAttribute('aria-label')).toBe('Подробнее о курсе «Excel»')
  })

  it('names the button after a program', () => {
    expect(setup({ title: 'Менеджмент', id: 'БАК-1' }).getAttribute('aria-label')).toBe('Подробнее о программе «Менеджмент»')
  })

  it('has an accessible name with the program title', () => {
    const button = setup({ title: 'Менеджмент', id: 'БАК-1' })
    expect(button.getAttribute('aria-label')).toContain('Менеджмент')
    expect(button.textContent).toContain('Подробнее')
  })

  it('sends the message with the title and the id', async () => {
    const button = setup({ title: 'Менеджмент', id: 'БАК-1' })
    await userEvent.click(button)
    await waitFor(() => {
      expect(received).toEqual(['Расскажи подробнее о программе «Менеджмент» (БАК-1)'])
    })
  })

  it('omits the brackets without an id', async () => {
    const button = setup({ title: 'Менеджмент' })
    await userEvent.click(button)
    await waitFor(() => {
      expect(received).toEqual(['Расскажи подробнее о программе «Менеджмент»'])
    })
  })

  it('is inactive while the agent answers on the server', async () => {
    const button = setup({ title: 'Менеджмент' }, { serverRunning: true })
    expect(button.disabled).toBe(true)
    await userEvent.click(button)
    expect(received).toEqual([])
  })

  it('is inactive when offline', () => {
    expect(setup({ title: 'Менеджмент' }, { offline: true }).disabled).toBe(true)
  })

  it('blocks after the click until the answer and sends once on a double click', async () => {
    const button = setup({ title: 'Менеджмент', id: 'БАК-1' })
    await userEvent.dblClick(button)
    await waitFor(() => {
      expect(received).toHaveLength(1)
    })
    expect(button.disabled).toBe(true)
    await act(async () => {
      release?.()
      await Promise.resolve()
    })
    await waitFor(() => {
      expect(button.disabled).toBe(false)
    })
    expect(received).toHaveLength(1)
  })

  it('is reachable and pressable with the keyboard', async () => {
    const button = setup({ title: 'Менеджмент' })
    await userEvent.tab()
    expect(document.activeElement).toBe(button)
    await userEvent.keyboard('{Enter}')
    await waitFor(() => {
      expect(received).toHaveLength(1)
    })
  })
})
