import { APP_INFO_CHANNELS, type AppInfoBridge } from './app-info-bridge'

export interface AppInfoIpcRendererPort {
  invoke<T>(channel: string, ...args: unknown[]): Promise<T>
}

export function createAppInfoBridge(ipcRenderer: AppInfoIpcRendererPort): AppInfoBridge {
  return {
    getVersion: () => ipcRenderer.invoke<string>(APP_INFO_CHANNELS.getVersion)
  }
}
