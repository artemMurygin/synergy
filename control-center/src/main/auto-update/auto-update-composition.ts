import { app } from 'electron'
import { autoUpdater } from 'electron-updater'
import { join } from 'path'
import { installAutoUpdate } from './auto-update'
import { createFileLogger } from './auto-update-file-logger'

/** Включает автообновление через electron-updater (манифесты/файлы релиза — GitHub Releases, см. build.publish в package.json). */
export function installAutoUpdateForApp(): void {
  const logger = createFileLogger(join(app.getPath('logs'), 'auto-update.log'))
  installAutoUpdate({ updater: autoUpdater, logger })
}
