import { autoUpdater } from 'electron-updater'
import { installAutoUpdate } from './auto-update'

/** Включает автообновление через electron-updater (манифесты/файлы релиза — GitHub Releases, см. build.publish в package.json). */
export function installAutoUpdateForApp(): void {
  installAutoUpdate({ updater: autoUpdater })
}
