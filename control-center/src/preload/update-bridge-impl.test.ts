import { describe, expect, it, vi } from 'vitest'
import { UPDATE_CHANNELS, type UpdateStateView } from './update-bridge'
import { createUpdateBridge } from './update-bridge-impl'

function makeIpc() {
  const listeners = new Map<string, (event: unknown, ...args: unknown[]) => void>()
  return {
    listeners,
    ipc: {
      invoke: vi.fn().mockResolvedValue(undefined),
      on: vi.fn((channel: string, listener: (event: unknown, ...args: unknown[]) => void) => {
        listeners.set(channel, listener)
      }),
      removeListener: vi.fn((channel: string, listener: (event: unknown, ...args: unknown[]) => void) => {
        if (listeners.get(channel) === listener) listeners.delete(channel)
      })
    }
  }
}

describe('createUpdateBridge', () => {
  it('getState invokes update:getState and returns the state', async () => {
    const { ipc } = makeIpc()
    const state: UpdateStateView = { status: 'available', version: '0.1.7', currentVersion: '0.1.6' }
    ipc.invoke.mockResolvedValueOnce(state)
    await expect(createUpdateBridge(ipc).getState()).resolves.toEqual(state)
    expect(ipc.invoke).toHaveBeenCalledWith('update:getState')
  })

  it.each([
    ['accept', 'update:accept'],
    ['postpone', 'update:postpone'],
    ['retry', 'update:retry'],
    ['dismissError', 'update:dismissError'],
    ['restartNow', 'update:restartNow']
  ] as const)('%s invokes %s', async (method, channel) => {
    const { ipc } = makeIpc()
    await createUpdateBridge(ipc)[method]()
    expect(ipc.invoke).toHaveBeenCalledWith(channel)
  })

  it('onStateChanged subscribes to update:stateChanged and passes the state without the event', () => {
    const { ipc, listeners } = makeIpc()
    const listener = vi.fn()
    createUpdateBridge(ipc).onStateChanged(listener)
    const state: UpdateStateView = { status: 'failed', version: '0.1.7' }
    listeners.get(UPDATE_CHANNELS.stateChanged)?.({}, state)
    expect(listener).toHaveBeenCalledWith(state)
  })

  it('onStateChanged returns an unsubscribe function', () => {
    const { ipc, listeners } = makeIpc()
    const off = createUpdateBridge(ipc).onStateChanged(vi.fn())
    expect(listeners.has('update:stateChanged')).toBe(true)
    off()
    expect(listeners.has('update:stateChanged')).toBe(false)
  })
})
