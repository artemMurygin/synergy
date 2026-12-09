import { describe, expect, it, vi } from 'vitest'
import type { NotificationConnectionState, NotificationEventView } from '../../preload/notifications-bridge'
import type { NotificationsSocket } from './notifications-socket'
import { createSwitchableNotifications } from './switchable-notifications'

function makeFakeSocket(url: string) {
  const eventListeners = new Set<(event: NotificationEventView) => void>()
  const stateListeners = new Set<(state: NotificationConnectionState) => void>()
  const socket: NotificationsSocket = {
    getConnectionState: vi.fn<NotificationsSocket['getConnectionState']>(() => 'offline'),
    onEvent: (listener) => {
      eventListeners.add(listener)
      return () => eventListeners.delete(listener)
    },
    onConnectionState: (listener) => {
      stateListeners.add(listener)
      return () => stateListeners.delete(listener)
    },
    dispose: vi.fn()
  }
  return {
    url,
    socket,
    emit: (event: NotificationEventView) => { for (const l of [...eventListeners]) l(event) },
    emitState: (state: NotificationConnectionState) => { for (const l of [...stateListeners]) l(state) },
    listenerCount: () => eventListeners.size + stateListeners.size
  }
}

function makeEndpoint(initial: string) {
  let current = initial
  const listeners = new Set<(url: string) => void>()
  return {
    endpoint: {
      get: () => current,
      onChange: (listener: (url: string) => void) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      }
    },
    change: (url: string) => { current = url; for (const l of [...listeners]) l(url) },
    listenerCount: () => listeners.size
  }
}

function setup() {
  const fakes: ReturnType<typeof makeFakeSocket>[] = []
  const create = vi.fn((url: string) => {
    const fake = makeFakeSocket(url)
    fakes.push(fake)
    return fake.socket
  })
  const ep = makeEndpoint('http://first.test')
  const switchable = createSwitchableNotifications({ endpoint: ep.endpoint, create })
  return { fakes, create, ep, switchable }
}

const EVENT = { name: 'x' } as unknown as NotificationEventView

describe('createSwitchableNotifications', () => {
  it('creates the first socket for the current address', () => {
    const { create } = setup()
    expect(create).toHaveBeenCalledTimes(1)
    expect(create).toHaveBeenCalledWith('http://first.test')
  })

  it('on address change disposes the old socket and creates a new one', () => {
    const { fakes, create, ep } = setup()

    ep.change('http://second.test')

    expect(fakes[0].socket.dispose).toHaveBeenCalledTimes(1)
    expect(create).toHaveBeenLastCalledWith('http://second.test')
    expect(fakes).toHaveLength(2)
  })

  it('keeps delivering events and connection states from the new socket to existing listeners', () => {
    const { fakes, ep, switchable } = setup()
    const onEvent = vi.fn()
    const onState = vi.fn()
    switchable.onEvent(onEvent)
    switchable.onConnectionState(onState)

    fakes[0].emit(EVENT)
    ep.change('http://second.test')
    fakes[0].emit(EVENT)
    fakes[1].emit(EVENT)
    fakes[1].emitState('online')

    expect(onEvent).toHaveBeenCalledTimes(2)
    expect(onState).toHaveBeenCalledWith('online')
  })

  it('stops delivering after an individual unsubscribe', () => {
    const { fakes, ep, switchable } = setup()
    const onEvent = vi.fn()
    const off = switchable.onEvent(onEvent)
    ep.change('http://second.test')
    off()

    fakes[1].emit(EVENT)

    expect(onEvent).not.toHaveBeenCalled()
  })

  it('reports the state of the current socket', () => {
    const { fakes, ep, switchable } = setup()
    ep.change('http://second.test')
    vi.mocked(fakes[1].socket.getConnectionState).mockReturnValue('online')

    expect(switchable.getConnectionState()).toBe('online')
  })

  it('dispose disposes the current socket and unsubscribes from the endpoint', () => {
    const { fakes, create, ep, switchable } = setup()

    switchable.dispose()
    ep.change('http://second.test')

    expect(fakes[0].socket.dispose).toHaveBeenCalledTimes(1)
    expect(create).toHaveBeenCalledTimes(1)
    expect(ep.listenerCount()).toBe(0)
  })
})
