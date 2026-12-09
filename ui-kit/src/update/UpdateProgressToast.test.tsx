import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { UpdateProgressToast } from './UpdateProgressToast'

describe('UpdateProgressToast', () => {
  it('is a polite status region', () => {
    render(<UpdateProgressToast variant="ready" title="Обновление загружено" />)
    const status = screen.getByRole('status')
    expect(status.getAttribute('aria-live')).toBe('polite')
    expect(status.className).toContain('fixed')
    expect(status.className).toContain('right-6')
    expect(status.className).toContain('bottom-40')
    expect(status.className).not.toContain('bottom-6')
  })

  it('downloading: progressbar with value, description, no close and no action', () => {
    render(
      <UpdateProgressToast
        variant="downloading"
        title="Загрузка обновления 0.1.7"
        description="34% · 29 из 85 МБ"
        percent={34}
        onClose={() => {}}
      />,
    )
    const bar = screen.getByRole('progressbar')
    expect(bar.getAttribute('aria-valuenow')).toBe('34')
    expect(bar.getAttribute('aria-valuemin')).toBe('0')
    expect(bar.getAttribute('aria-valuemax')).toBe('100')
    expect(screen.getByText('34% · 29 из 85 МБ')).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('downloading: clamps percent to 0..100', () => {
    render(<UpdateProgressToast variant="downloading" title="t" percent={140} />)
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('100')
  })

  it('ready: description and action, no progressbar, no close', async () => {
    const onAction = vi.fn()
    render(
      <UpdateProgressToast
        variant="ready"
        title="Обновление загружено"
        description="Перезапуск через 5 с"
        actionLabel="Перезапустить сейчас"
        onAction={onAction}
        onClose={() => {}}
      />,
    )
    expect(screen.getByText('Перезапуск через 5 с')).toBeTruthy()
    expect(screen.queryByRole('progressbar')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Закрыть' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Перезапустить сейчас' }))
    expect(onAction).toHaveBeenCalledTimes(1)
  })

  it('error: description, action and close', async () => {
    const onAction = vi.fn()
    const onClose = vi.fn()
    render(
      <UpdateProgressToast
        variant="error"
        title="Не удалось загрузить обновление"
        description="Проверьте подключение к интернету."
        actionLabel="Повторить"
        onAction={onAction}
        onClose={onClose}
      />,
    )
    expect(screen.getByText('Проверьте подключение к интернету.')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Повторить' }))
    expect(onAction).toHaveBeenCalledTimes(1)
    await userEvent.click(screen.getByRole('button', { name: 'Закрыть' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})
