import { APP_INFO_CHANNELS } from '../../preload/app-info-bridge'
import type { IpcMainPort } from '../auth/interface/auth-ipc'

interface AppInfoIpcDependencies {
  ipcMain: IpcMainPort
  getVersion: () => string
}

export function registerAppInfoIpc({ ipcMain, getVersion }: AppInfoIpcDependencies): void {
  ipcMain.handle(APP_INFO_CHANNELS.getVersion, () => getVersion())
}
