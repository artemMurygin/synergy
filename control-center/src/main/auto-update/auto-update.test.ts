import { describe, expect, it, vi } from 'vitest'
import { installAutoUpdate, type AutoUpdaterPort } from './auto-update'

function createFakeUpdater(overrides: Partial<AutoUpdaterPort> = {}): AutoUpdaterPort & {
  listeners: Record<string, Array<(...args: unknown[]) => void>>
} {
  const listeners: Record<string, Array<(...args: unknown[]) => void>> = {}
  return {
    autoDownload: false,
    on: vi.fn((event: string, listener: (...args: unknown[]) => void) => {
      (listeners[event] ??= []).push(listener)
      return undefined
    }),
    checkForUpdatesAndNotify: vi.fn(() => Promise.resolve(undefined)),
    listeners,
    ...overrides
  }
}

describe('installAutoUpdate', () => {
  it('включает автозакачку и запускает проверку обновлений', () => {
    const updater = createFakeUpdater()

    installAutoUpdate({ updater })

    expect(updater.autoDownload).toBe(true)
    expect(updater.checkForUpdatesAndNotify).toHaveBeenCalledOnce()
  })

  it('подписывается на ключевые события жизненного цикла обновления', () => {
    const updater = createFakeUpdater()

    installAutoUpdate({ updater })

    expect(Object.keys(updater.listeners).sort()).toEqual(['error', 'update-available', 'update-downloaded'].sort())
  })

  it('не падает, если проверка обновлений завершилась ошибкой', async () => {
    const updater = createFakeUpdater({
      checkForUpdatesAndNotify: vi.fn(() => Promise.reject(new Error('network down')))
    })
    const logger = { info: vi.fn(), warn: vi.fn() }

    installAutoUpdate({ updater, logger })
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('не удалось проверить обновления'), expect.any(Error))
  })

  it('логирует ошибку обновления через событие error', () => {
    const updater = createFakeUpdater()
    const logger = { info: vi.fn(), warn: vi.fn() }

    installAutoUpdate({ updater, logger })
    const errorListener = updater.listeners['error']?.[0]
    errorListener?.(new Error('boom'))

    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('ошибка проверки обновлений'), expect.any(Error))
  })
})
