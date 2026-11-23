import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useRef, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ConfirmDialog } from './confirm-dialog'
import { Sheet } from './sheet'

afterEach(() => {
  cleanup()
  document.body.style.overflow = ''
})

function Harness({ onClose = () => {}, withFallback = false }: { onClose?: () => void; withFallback?: boolean }) {
  const [open, setOpen] = useState(false)
  const fb = useRef<HTMLButtonElement>(null)
  return (
    <div>
      <button onClick={() => setOpen(true)}>Навык</button>
      <button ref={fb}>Запасной</button>
      <Sheet
        open={open}
        onClose={() => {
          onClose()
          setOpen(false)
        }}
        title="Сводка встречи"
        header={<span>В разработке</span>}
        body={<p>Описание навыка</p>}
        footer={<button>Действие</button>}
        returnFocusTo={withFallback ? fb : undefined}
      />
    </div>
  )
}

describe('Sheet', () => {
  it('renders nothing while closed', () => {
    render(<Sheet open={false} onClose={() => {}} title="T" body="x" />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('is a modal dialog named by its title with header, body and footer', () => {
    render(<Sheet open onClose={() => {}} title="Сводка встречи" header={<span>В разработке</span>} body={<p>Описание</p>} footer={<button>Действие</button>} />)
    const dialog = screen.getByRole('dialog', { name: 'Сводка встречи' })
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(screen.getByText('В разработке')).toBeTruthy()
    expect(screen.getByText('Описание')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Действие' })).toBeTruthy()
  })

  it('omits the footer when it is not given', () => {
    render(<Sheet open onClose={() => {}} title="T" body="x" />)
    expect(screen.queryByTestId('sheet-footer')).toBeNull()
  })

  it('is full width below 640px and 480px wide above', () => {
    render(<Sheet open onClose={() => {}} title="T" body="x" />)
    const cls = screen.getByRole('dialog').className
    expect(cls).toContain('w-full')
    expect(cls).toContain('sm:max-w-[480px]')
  })

  it('closes on the close button, on the backdrop and on Escape', async () => {
    const onClose = vi.fn()
    const user = userEvent.setup()
    render(<Harness onClose={onClose} />)
    await user.click(screen.getByText('Навык'))
    await user.click(screen.getByRole('button', { name: 'Закрыть' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    await user.click(screen.getByText('Навык'))
    await user.click(screen.getByTestId('sheet-backdrop'))
    expect(onClose).toHaveBeenCalledTimes(2)
    await user.click(screen.getByText('Навык'))
    await user.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledTimes(3)
  })

  it('does not close on a click inside the panel', async () => {
    const onClose = vi.fn()
    const user = userEvent.setup()
    render(<Harness onClose={onClose} />)
    await user.click(screen.getByText('Навык'))
    await user.click(screen.getByText('Описание навыка'))
    expect(onClose).not.toHaveBeenCalled()
  })

  it('moves focus into the panel and traps Tab', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(screen.getByText('Навык'))
    const dialog = screen.getByRole('dialog')
    expect(dialog.contains(document.activeElement)).toBe(true)
    for (let i = 0; i < 4; i++) {
      await user.tab()
      expect(dialog.contains(document.activeElement)).toBe(true)
    }
  })

  it('returns focus to the opener on close', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(screen.getByText('Навык'))
    await user.keyboard('{Escape}')
    expect(document.activeElement).toBe(screen.getByText('Навык'))
  })

  it('returns focus to returnFocusTo when nothing was focused at open', () => {
    function Direct() {
      const [open, setOpen] = useState(true)
      const fb = useRef<HTMLButtonElement>(null)
      return (
        <div>
          <button ref={fb}>Запасной</button>
          <Sheet open={open} onClose={() => setOpen(false)} title="T" body="x" returnFocusTo={fb} />
        </div>
      )
    }
    const user = userEvent.setup()
    render(<Direct />)
    return user.keyboard('{Escape}').then(() => {
      expect(document.activeElement).toBe(screen.getByText('Запасной'))
    })
  })

  it('Escape with a ConfirmDialog on top closes only the dialog', async () => {
    const onClose = vi.fn()
    const onCancel = vi.fn()
    const user = userEvent.setup()
    render(
      <div>
        <Sheet open onClose={onClose} title="Панель" body="x" />
        <ConfirmDialog open title="Архивировать?" description="d" confirmLabel="Да" onConfirm={() => {}} onCancel={onCancel} />
      </div>
    )
    await user.keyboard('{Escape}')
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onClose).not.toHaveBeenCalled()
  })
})
