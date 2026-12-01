export interface AutoUpdaterPort {
  autoDownload: boolean
  on(event: 'error', listener: (error: Error) => void): unknown
  on(event: 'update-available', listener: () => void): unknown
  on(event: 'update-downloaded', listener: () => void): unknown
  checkForUpdatesAndNotify(): Promise<unknown>
}

export interface AutoUpdateLoggerPort {
  info: (message: string) => void
  warn: (message: string, error?: unknown) => void
}

const consoleLogger: AutoUpdateLoggerPort = {
  info: (message) => { console.log(message); },
  warn: (message, error) => { console.warn(message, error); }
}

interface InstallAutoUpdateDependencies {
  updater: AutoUpdaterPort
  logger?: AutoUpdateLoggerPort
}

/**
 * Проверяет обновления через electron-updater при старте приложения.
 * Файл обновления скачивается в фоне автоматически; после полной
 * закачки electron-updater сам показывает системное уведомление
 * (checkForUpdatesAndNotify) и ставит обновление на установку при
 * следующем перезапуске/закрытии приложения.
 */
export function installAutoUpdate({ updater, logger = consoleLogger }: InstallAutoUpdateDependencies): void {
  updater.autoDownload = true

  updater.on('error', (error) => { logger.warn('[auto-update] ошибка проверки обновлений', error); })
  updater.on('update-available', () => { logger.info('[auto-update] найдено обновление, скачиваю'); })
  updater.on('update-downloaded', () => { logger.info('[auto-update] обновление скачано, установится при перезапуске'); })

  logger.info('[auto-update] запуск проверки обновлений')
  updater.checkForUpdatesAndNotify().catch((error: unknown) => {
    logger.warn('[auto-update] не удалось проверить обновления', error)
  })
}
