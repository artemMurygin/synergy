import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BottomSheet } from './bottom-sheet'

afterEach(() => {
  cleanup()
  document.body.style.overflow = ''
})

function Harness({ onClose = () => {} }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <div>
      <button onClick={() => setOpen(true)}>Открыть</button>
      <BottomSheet
        open={open}
        onClose={() => {
          onClose()
          setOpen(false)
        }}
        title="Фильтры"
        action={<button>Сбросить</button>}
        body={<p>Содержимое</p>}
        footer={<button>Показать</button>}
      />
    </div>
  )
}

describe('BottomSheet', () => {
  it('renders nothing while closed', () => {
    render(<Harness />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('shows a labelled modal with title, action, body and footer', async () => {
    render(<Harness />)
    await userEvent.click(screen.getByRole('button', { name: 'Открыть' }))
    const dialog = screen.getByRole('dialog', { name: 'Фильтры' })
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(screen.getByRole('heading', { name: 'Фильтры' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Сбросить' })).toBeTruthy()
    expect(screen.getByText('Содержимое')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Показать' })).toBeTruthy()
  })

  it('is limited to 90% of the screen height and scrolls inside', async () => {
    render(<Harness />)
    await userEvent.click(screen.getByRole('button', { name: 'Открыть' }))
    expect(screen.getByRole('dialog').className).toContain('max-h-[90dvh]')
    expect(screen.getByText('Содержимое').parentElement?.className).toContain('overflow-y-auto')
  })

  it('closes on Esc and on the scrim, not on a click inside', async () => {
    const onClose = vi.fn()
    render(<Harness onClose={onClose} />)
    await userEvent.click(screen.getByRole('button', { name: 'Открыть' }))
    await userEvent.click(screen.getByText('Содержимое'))
    expect(onClose).not.toHaveBeenCalled()
    await userEvent.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(1)
    await userEvent.click(screen.getByRole('button', { name: 'Открыть' }))
    await userEvent.click(screen.getByTestId('bottom-sheet-scrim'))
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('returns focus to the opener', async () => {
    render(<Harness />)
    const opener = screen.getByRole('button', { name: 'Открыть' })
    await userEvent.click(opener)
    await userEvent.keyboard('{Escape}')
    expect(document.activeElement).toBe(opener)
  })
})
