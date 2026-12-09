import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { formatSize, UpdateGate } from './UpdateGate'
import { installUpdateBridgeMock } from './update-test-utils'
import type { UpdateStateView } from './update.api'

afterEach(cleanup)

const MB = 1024 * 1024

async function mountWith(state: UpdateStateView) {
  const mock = installUpdateBridgeMock(state)
  render(<UpdateGate />)
  await waitFor(() => { expect(mock.bridge.getState).toHaveBeenCalled() })
  return { mock, user: userEvent.setup() }
}

describe('formatSize', () => {
  it('formats transferred and total in megabytes with a shared unit', () => {
    expect(formatSize(29 * MB, 85 * MB)).toBe('29 из 85 МБ')
  })
})

describe('UpdateGate', () => {
  it('renders nothing when idle', async () => {
    await mountWith({ status: 'idle' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('available: shows the dialog with versions; "Обновить" calls accept', async () => {
    const { mock, user } = await mountWith({ status: 'available', version: '0.1.7', currentVersion: '0.1.6' })
    const dialog = await screen.findByRole('dialog')
    expect(dialog.textContent).toContain('Доступно обновление')
    expect(dialog.textContent).toContain('Вышла версия 0.1.7. У вас 0.1.6.')
    await user.click(screen.getByRole('button', { name: 'Обновить' }))
    expect(mock.bridge.accept).toHaveBeenCalledTimes(1)
    expect(mock.bridge.postpone).not.toHaveBeenCalled()
  })

  it('available: "Позже" calls postpone', async () => {
    const { mock, user } = await mountWith({ status: 'available', version: '0.1.7', currentVersion: '0.1.6' })
    await user.click(await screen.findByRole('button', { name: 'Позже' }))
    expect(mock.bridge.postpone).toHaveBeenCalledTimes(1)
  })

  it('downloading: toast with version, percent and sizes, no dialog', async () => {
    await mountWith({ status: 'downloading', version: '0.1.7', percent: 34, transferred: 29 * MB, total: 85 * MB })
    expect(await screen.findByText('Загрузка обновления 0.1.7')).toBeTruthy()
    expect(screen.getByText('34% · 29 из 85 МБ')).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })

  describe('ready', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
      vi.setSystemTime(new Date('2026-12-09T10:00:00.000Z'))
    })
    afterEach(() => {
      vi.useRealTimers()
    })

    it('shows the countdown and restarts on demand', async () => {
      const restartAt = Date.now() + 5000
      const mock = installUpdateBridgeMock({ status: 'ready', version: '0.1.7', restartAt })
      render(<UpdateGate />)
      await act(async () => { await Promise.resolve() })
      expect(screen.getByText('Обновление загружено')).toBeTruthy()
      expect(screen.getByText('Перезапуск через 5 с')).toBeTruthy()
      act(() => { vi.advanceTimersByTime(2000) })
      expect(screen.getByText('Перезапуск через 3 с')).toBeTruthy()
      act(() => { screen.getByRole('button', { name: 'Перезапустить сейчас' }).click() })
      expect(mock.bridge.restartNow).toHaveBeenCalledTimes(1)
    })
  })

  it('failed: error toast; "Повторить" calls retry, close calls dismissError', async () => {
    const { mock, user } = await mountWith({ status: 'failed', version: '0.1.7' })
    expect(await screen.findByText('Не удалось загрузить обновление')).toBeTruthy()
    expect(screen.getByText('Проверьте подключение к интернету.')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: 'Повторить' }))
    expect(mock.bridge.retry).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: 'Закрыть' }))
    expect(mock.bridge.dismissError).toHaveBeenCalledTimes(1)
  })

  it('follows pushed state changes', async () => {
    const { mock } = await mountWith({ status: 'idle' })
    act(() => { mock.emit({ status: 'failed', version: '0.1.7' }) })
    expect(await screen.findByText('Не удалось загрузить обновление')).toBeTruthy()
    act(() => { mock.emit({ status: 'idle' }) })
    expect(screen.queryByRole('status')).toBeNull()
  })
})
