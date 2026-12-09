import { UPDATE_CHANNELS, type UpdateBridge, type UpdateStateView } from './update-bridge'

type StateListener = (event: unknown, state: UpdateStateView) => void

export interface UpdateIpcRendererPort {
  invoke<T>(channel: string): Promise<T>
  on(channel: string, listener: StateListener): unknown
  removeListener(channel: string, listener: StateListener): unknown
}

export function createUpdateBridge(ipcRenderer: UpdateIpcRendererPort): UpdateBridge {
  const command = (channel: string) => (): Promise<void> => ipcRenderer.invoke<void>(channel)
  return {
    getState: () => ipcRenderer.invoke<UpdateStateView>(UPDATE_CHANNELS.getState),
    onStateChanged: (listener) => {
      const wrapped: StateListener = (_event, state) => { listener(state) }
      ipcRenderer.on(UPDATE_CHANNELS.stateChanged, wrapped)
      return () => {
        ipcRenderer.removeListener(UPDATE_CHANNELS.stateChanged, wrapped)
      }
    },
    accept: command(UPDATE_CHANNELS.accept),
    postpone: command(UPDATE_CHANNELS.postpone),
    retry: command(UPDATE_CHANNELS.retry),
    dismissError: command(UPDATE_CHANNELS.dismissError),
    restartNow: command(UPDATE_CHANNELS.restartNow)
  }
}
