import type { UpdaterPort, UpdaterProgress } from '../application/updater.port'

/** Минимальное подмножество `autoUpdater` из electron-updater, которое использует адаптер. */
export interface AutoUpdaterLike {
  autoDownload: boolean
  autoInstallOnAppQuit: boolean
  on(event: string, listener: (...args: any[]) => void): unknown
  removeListener(event: string, listener: (...args: any[]) => void): unknown
  checkForUpdates(): Promise<unknown>
  downloadUpdate(): Promise<unknown>
  quitAndInstall(): void
}

function toError(reason: unknown): Error {
  return reason instanceof Error ? reason : new Error(String(reason))
}

/** Адаптер electron-updater к UpdaterPort: события autoUpdater -> on*, ошибки вызовов -> onError. */
export class ElectronUpdaterAdapter implements UpdaterPort {
  private readonly errorListeners = new Set<(error: Error) => void>()
  private readonly notAvailableListeners = new Set<() => void>()
  /** electron-updater эмитит 'error' и одновременно отклоняет промис — не сообщаем одну ошибку дважды. */
  private readonly reported = new WeakSet<Error>()

  constructor(private readonly updater: AutoUpdaterLike) {
    updater.autoDownload = false
    updater.autoInstallOnAppQuit = true
    updater.on('error', (error: unknown) => { this.reportError(error) })
  }

  async checkForUpdates(): Promise<void> {
    try {
      const result = await this.updater.checkForUpdates()
      // null: updater inactive, no update-available/not-available event follows — report "no update"
      // so the controller does not stay in `checking` and periodic checks keep running
      if (result === null) for (const listener of this.notAvailableListeners) listener()
    } catch (error) {
      this.reportError(error)
    }
  }

  async downloadUpdate(): Promise<void> {
    try {
      await this.updater.downloadUpdate()
    } catch (error) {
      this.reportError(error)
    }
  }

  quitAndInstall(): void {
    this.updater.quitAndInstall()
  }

  onAvailable(listener: (version: string) => void): () => void {
    return this.subscribe('update-available', (info: { version: string }) => { listener(info.version); })
  }

  onNotAvailable(listener: () => void): () => void {
    this.notAvailableListeners.add(listener)
    const off = this.subscribe('update-not-available', () => { listener(); })
    return () => {
      this.notAvailableListeners.delete(listener)
      off()
    }
  }

  onProgress(listener: (progress: UpdaterProgress) => void): () => void {
    return this.subscribe('download-progress', (info: UpdaterProgress) => {
      listener({ percent: info.percent, transferred: info.transferred, total: info.total })
    })
  }

  onDownloaded(listener: (version: string) => void): () => void {
    return this.subscribe('update-downloaded', (info: { version: string }) => { listener(info.version); })
  }

  onError(listener: (error: Error) => void): () => void {
    this.errorListeners.add(listener)
    return () => { this.errorListeners.delete(listener) }
  }

  private reportError(reason: unknown): void {
    const error = toError(reason)
    if (this.reported.has(error)) return
    this.reported.add(error)
    for (const listener of this.errorListeners) listener(error)
  }

  private subscribe(event: string, handler: (...args: any[]) => void): () => void {
    this.updater.on(event, handler)
    return () => { this.updater.removeListener(event, handler) }
  }
}
