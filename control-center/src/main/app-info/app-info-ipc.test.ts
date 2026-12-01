import { describe, expect, it } from 'vitest'
import { APP_INFO_CHANNELS } from '../../preload/app-info-bridge'
import { registerAppInfoIpc } from './app-info-ipc'

type Handler = (event: unknown, ...args: unknown[]) => unknown

function createFakeIpcMain() {
  const handlers = new Map<string, Handler>()
  return {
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

describe('registerAppInfoIpc', () => {
  it('отдаёт версию приложения по каналу appInfo:getVersion', () => {
    const ipcMain = createFakeIpcMain()

    registerAppInfoIpc({ ipcMain, getVersion: () => '0.2.0' })

    expect(ipcMain.invoke(APP_INFO_CHANNELS.getVersion)).toBe('0.2.0')
  })
})
