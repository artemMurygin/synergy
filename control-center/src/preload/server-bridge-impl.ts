import { SERVER_CHANNELS, type ChangeServerResult, type ServerBridge, type ServerInfo } from './server-bridge'

export interface ServerIpcRendererPort {
  invoke<T>(channel: string, ...args: unknown[]): Promise<T>
}

export function createServerBridge(ipcRenderer: ServerIpcRendererPort): ServerBridge {
  return {
    getServer: () => ipcRenderer.invoke<ServerInfo>(SERVER_CHANNELS.get),
    changeServer: (url) => ipcRenderer.invoke<ChangeServerResult>(SERVER_CHANNELS.change, url),
    resetServer: () => ipcRenderer.invoke<ChangeServerResult>(SERVER_CHANNELS.reset)
  }
}
