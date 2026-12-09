import { vi } from 'vitest'
import type { UpdateBridge, UpdateStateView } from '../../../../preload/update-bridge'

export function installUpdateBridgeMock(initial: UpdateStateView = { status: 'idle' }) {
  const listeners = new Set<(state: UpdateStateView) => void>()
  const bridge = {
    getState: vi.fn<UpdateBridge['getState']>().mockResolvedValue(initial),
    onStateChanged: vi.fn<UpdateBridge['onStateChanged']>((listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    }),
    accept: vi.fn<UpdateBridge['accept']>().mockResolvedValue(undefined),
    postpone: vi.fn<UpdateBridge['postpone']>().mockResolvedValue(undefined),
    retry: vi.fn<UpdateBridge['retry']>().mockResolvedValue(undefined),
    dismissError: vi.fn<UpdateBridge['dismissError']>().mockResolvedValue(undefined),
    restartNow: vi.fn<UpdateBridge['restartNow']>().mockResolvedValue(undefined)
  }
  const current: unknown = Reflect.get(window, 'api')
  const base = typeof current === 'object' && current !== null ? current : {}
  Object.defineProperty(window, 'api', { value: { ...base, update: bridge }, configurable: true, writable: true })
  return {
    bridge,
    emit: (state: UpdateStateView) => {
      listeners.forEach((listener) => { listener(state) })
    },
    listenerCount: () => listeners.size
  }
}
