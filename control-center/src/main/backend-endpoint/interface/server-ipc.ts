import { SERVER_CHANNELS, type ChangeServerResult, type ServerInfo } from '../../../preload/server-bridge'
import type { IpcMainPort } from '../../auth/interface/auth-ipc'

const MAX_URL_LENGTH = 2048

interface ServerIpcDependencies {
  ipcMain: IpcMainPort
  server: {
    getCurrent(): ServerInfo
    change(raw: string): Promise<ChangeServerResult>
    reset(): Promise<ChangeServerResult>
  }
}

export function registerServerIpc({ ipcMain, server }: ServerIpcDependencies): void {
  ipcMain.handle(SERVER_CHANNELS.get, (): ServerInfo => server.getCurrent())
  ipcMain.handle(SERVER_CHANNELS.change, (_event, url: unknown): Promise<ChangeServerResult> | ChangeServerResult => {
    if (typeof url !== 'string' || url.length > MAX_URL_LENGTH) return { ok: false, code: 'INVALID_URL' }
    return server.change(url)
  })
  ipcMain.handle(SERVER_CHANNELS.reset, (): Promise<ChangeServerResult> => server.reset())
}
