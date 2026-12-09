import { app } from 'electron'
import { autoUpdater } from 'electron-updater'
import { join } from 'path'
import type { IpcMainPort, WindowPort } from '../auth/interface/auth-ipc'
import type { ClockPort } from './application/clock.port'
import { UpdateController } from './application/update-controller'
import { createFileLogger } from './auto-update-file-logger'
import { ElectronUpdaterAdapter } from './infrastructure/electron-updater-adapter'
import { registerUpdateIpc } from './interface/update-ipc'

export const systemClock: ClockPort = {
  now: () => Date.now(),
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  setInterval: (callback, ms) => setInterval(callback, ms),
  clear: (handle) => { clearTimeout(handle as NodeJS.Timeout); }
}

interface InstallAutoUpdateDependencies {
  ipcMain: IpcMainPort
  getWindows: () => readonly WindowPort[]
}

/**
 * Собирает явное обновление через electron-updater (манифесты/файлы релиза — GitHub Releases, см. build.publish в package.json).
 * IPC регистрируется всегда; проверка обновлений стартует только в собранном приложении.
 */
export function installAutoUpdateForApp({ ipcMain, getWindows }: InstallAutoUpdateDependencies): void {
  const logger = createFileLogger(join(app.getPath('logs'), 'auto-update.log'))
  const controller = new UpdateController({
    updater: new ElectronUpdaterAdapter(autoUpdater),
    clock: systemClock,
    logger
  })
  const unregisterIpc = registerUpdateIpc({
    ipcMain,
    controller,
    getWindows,
    getVersion: () => app.getVersion(),
    clock: systemClock
  })
  if (app.isPackaged) controller.start()
  app.on('before-quit', () => {
    controller.dispose()
    unregisterIpc()
  })
}
