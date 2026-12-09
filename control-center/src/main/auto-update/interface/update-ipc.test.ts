import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { UPDATE_CHANNELS } from '../../../preload/update-bridge'
import type { ClockPort } from '../application/clock.port'
import type { UpdateState } from '../domain/update-state'
import { registerUpdateIpc, type UpdateControllerPort } from './update-ipc'

type Handler = (event: unknown, ...args: unknown[]) => unknown

function createFakeIpcMain() {
  const handlers = new Map<string, Handler>()
  return {
    handlers,
    handle(channel: string, handler: Handler): void {
      handlers.set(channel, handler)
    },
    invoke(channel: string): unknown {
      const handler = handlers.get(channel)
      if (!handler) throw new Error(`no handler for ${channel}`)
      return handler({})
    }
  }
}

function createFakeController(initial: UpdateState = { status: 'idle' }) {
  let state = initial
  const listeners = new Set<(state: UpdateState) => void>()
  const controller = {
    getState: vi.fn(() => state),
    accept: vi.fn(),
    postpone: vi.fn(),
    retry: vi.fn(),
    dismissError: vi.fn(),
    restartNow: vi.fn(),
    onChange(listener: (next: UpdateState) => void): () => void {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    }
  } satisfies UpdateControllerPort
  return {
    controller,
    listeners,
    emit(next: UpdateState): void {
      state = next
      for (const listener of [...listeners]) listener(next)
    }
  }
}

const realClock: ClockPort = {
  now: () => Date.now(),
  setTimeout: (cb, ms) => setTimeout(cb, ms),
  setInterval: (cb, ms) => setInterval(cb, ms),
  clear: (handle) => { clearTimeout(handle as NodeJS.Timeout); }
}

function downloading(percent: number): UpdateState {
  return { status: 'downloading', version: '2.0.0', mode: 'foreground', progress: { percent, transferred: percent, total: 100 } }
}

function setup(initial?: UpdateState) {
  const ipcMain = createFakeIpcMain()
  const fake = createFakeController(initial)
  const window = { webContents: { send: vi.fn() } }
  const window2 = { webContents: { send: vi.fn() } }
  const dispose = registerUpdateIpc({
    ipcMain,
    controller: fake.controller,
    getWindows: () => [window, window2],
    getVersion: () => '1.0.0',
    clock: realClock
  })
  return { ipcMain, fake, window, window2, dispose }
}

describe('registerUpdateIpc', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('регистрирует все invoke-каналы', () => {
    const { ipcMain } = setup()
    for (const channel of ['getState', 'accept', 'postpone', 'retry', 'dismissError', 'restartNow'] as const) {
      expect(ipcMain.handlers.has(UPDATE_CHANNELS[channel])).toBe(true)
    }
  })

  it('getState возвращает view текущего состояния', () => {
    const { ipcMain } = setup({ status: 'available', version: '2.0.0' })
    expect(ipcMain.invoke(UPDATE_CHANNELS.getState)).toEqual({ status: 'available', version: '2.0.0', currentVersion: '1.0.0' })
  })

  it.each([
    ['accept', 'accept'],
    ['postpone', 'postpone'],
    ['retry', 'retry'],
    ['dismissError', 'dismissError'],
    ['restartNow', 'restartNow']
  ] as const)('канал %s вызывает метод контроллера', (channel, method) => {
    const { ipcMain, fake } = setup()
    ipcMain.invoke(UPDATE_CHANNELS[channel])
    expect(fake.controller[method]).toHaveBeenCalledTimes(1)
  })

  it('смена статуса рассылается во все окна сразу как view', () => {
    const { fake, window, window2 } = setup()
    fake.emit({ status: 'available', version: '2.0.0' })
    const view = { status: 'available', version: '2.0.0', currentVersion: '1.0.0' }
    expect(window.webContents.send).toHaveBeenCalledWith(UPDATE_CHANNELS.stateChanged, view)
    expect(window2.webContents.send).toHaveBeenCalledWith(UPDATE_CHANNELS.stateChanged, view)
  })

  it('прогресс отправляется не чаще раза в 250 мс, последнее значение не теряется', () => {
    const { fake, window } = setup()
    fake.emit({ status: 'available', version: '2.0.0' })
    fake.emit(downloading(0))
    window.webContents.send.mockClear()

    fake.emit(downloading(10))
    fake.emit(downloading(20))
    expect(window.webContents.send).not.toHaveBeenCalled()

    vi.advanceTimersByTime(250)
    expect(window.webContents.send).toHaveBeenCalledTimes(1)
    expect(window.webContents.send).toHaveBeenLastCalledWith(
      UPDATE_CHANNELS.stateChanged,
      expect.objectContaining({ status: 'downloading', percent: 20 })
    )

    fake.emit(downloading(30))
    vi.advanceTimersByTime(250)
    expect(window.webContents.send).toHaveBeenCalledTimes(2)
  })

  it('смена статуса во время троттлинга прогресса уходит сразу', () => {
    const { fake, window } = setup()
    fake.emit(downloading(0))
    fake.emit(downloading(10))
    window.webContents.send.mockClear()
    fake.emit({ status: 'downloaded', version: '2.0.0', mode: 'foreground', restartAt: 5000 })
    expect(window.webContents.send).toHaveBeenCalledWith(UPDATE_CHANNELS.stateChanged, { status: 'ready', version: '2.0.0', restartAt: 5000 })
    vi.advanceTimersByTime(1000)
    expect(window.webContents.send).toHaveBeenCalledTimes(1)
  })

  it('отписка снимает подписку на контроллер и отложенную отправку', () => {
    const { fake, window, dispose } = setup()
    fake.emit(downloading(0))
    fake.emit(downloading(10))
    window.webContents.send.mockClear()
    dispose()
    expect(fake.listeners.size).toBe(0)
    vi.advanceTimersByTime(1000)
    fake.emit({ status: 'failed', version: '2.0.0' })
    expect(window.webContents.send).not.toHaveBeenCalled()
  })
})
