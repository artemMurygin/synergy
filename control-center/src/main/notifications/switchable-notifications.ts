import type { NotificationConnectionState, NotificationEventView } from '../../preload/notifications-bridge'
import type { NotificationsSocket } from './notifications-socket'

export interface SwitchableNotificationsOptions {
  endpoint: { get(): string; onChange(listener: (url: string) => void): () => void }
  create: (url: string) => NotificationsSocket
}

// Notifications socket that is recreated for the new backend address; listeners survive the switch
export function createSwitchableNotifications({ endpoint, create }: SwitchableNotificationsOptions): NotificationsSocket {
  const eventListeners = new Set<(event: NotificationEventView) => void>()
  const stateListeners = new Set<(state: NotificationConnectionState) => void>()
  let current = create(endpoint.get())
  let unsubscribeCurrent = subscribe(current)

  function subscribe(socket: NotificationsSocket): () => void {
    const offEvent = socket.onEvent((event) => {
      for (const listener of [...eventListeners]) listener(event)
    })
    const offState = socket.onConnectionState((state) => {
      for (const listener of [...stateListeners]) listener(state)
    })
    return () => {
      offEvent()
      offState()
    }
  }

  const offEndpoint = endpoint.onChange((url) => {
    unsubscribeCurrent()
    current.dispose()
    current = create(url)
    unsubscribeCurrent = subscribe(current)
    for (const listener of [...stateListeners]) listener(current.getConnectionState())
  })

  return {
    getConnectionState: () => current.getConnectionState(),
    onEvent: (listener) => {
      eventListeners.add(listener)
      return () => eventListeners.delete(listener)
    },
    onConnectionState: (listener) => {
      stateListeners.add(listener)
      return () => stateListeners.delete(listener)
    },
    dispose: () => {
      offEndpoint()
      unsubscribeCurrent()
      current.dispose()
    }
  }
}
