import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DetailsButton } from './DetailsButton'

const send = vi.fn()

// a send that never starts a run: `disabled` stays false the whole time
vi.mock('./use-chat-send', () => ({ useChatSend: () => ({ send, disabled: false }) }))

describe('DetailsButton when the send does not start a run', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    send.mockClear()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('unlocks again after a short wait instead of staying blocked for good', () => {
    render(<DetailsButton title="Менеджмент" />)
    const button = screen.getByRole('button', { name: /Подробнее/ })
    fireEvent.click(button)
    expect(send).toHaveBeenCalledTimes(1)
    expect(button).toHaveProperty('disabled', true)
    act(() => {
      vi.advanceTimersByTime(3100)
    })
    expect(button).toHaveProperty('disabled', false)
    fireEvent.click(button)
    expect(send).toHaveBeenCalledTimes(2)
  })
})
