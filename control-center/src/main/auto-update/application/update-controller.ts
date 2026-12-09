import { createDownloadProgress, type UpdateMode, type UpdateState } from '../domain/update-state'
import type { ClockPort, TimerHandle } from './clock.port'
import type { AutoUpdateLoggerPort } from './logger.port'
import type { UpdaterPort } from './updater.port'

export const CHECK_INTERVAL_MS = 4 * 60 * 60 * 1000
export const RESTART_DELAY_MS = 5000

export interface UpdateControllerDeps {
  updater: UpdaterPort
  clock: ClockPort
  logger: AutoUpdateLoggerPort
}

const ZERO_PROGRESS = { percent: 0, transferred: 0, total: 0 }

/** Агрегат обновления приложения: state machine в main-процессе. */
export class UpdateController {
  private state: UpdateState = { status: 'idle' }
  private readonly decided = new Set<string>()
  private readonly listeners = new Set<(state: UpdateState) => void>()
  private unsubscribers: Array<() => void> = []
  private intervalHandle: TimerHandle | undefined
  private restartHandle: TimerHandle | undefined

  constructor(private readonly deps: UpdateControllerDeps) {}

  start(): void {
    const { updater, clock } = this.deps
    this.unsubscribers.push(
      updater.onAvailable((version) => { this.handleAvailable(version) }),
      updater.onNotAvailable(() => { this.handleNotAvailable() }),
      updater.onProgress((progress) => { this.handleProgress(progress) }),
      updater.onDownloaded((version) => { this.handleDownloaded(version) }),
      updater.onError((error) => { this.handleError(error) })
    )
    this.intervalHandle = clock.setInterval(() => { void this.check() }, CHECK_INTERVAL_MS)
    void this.check()
  }

  getState(): UpdateState {
    return this.state
  }

  onChange(listener: (state: UpdateState) => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  async check(): Promise<void> {
    if (this.state.status !== 'idle') {
      this.deps.logger.info(`[auto-update] проверка пропущена: состояние ${this.state.status}`)
      return
    }
    this.setState({ status: 'checking' })
    this.deps.logger.info('[auto-update] запуск проверки обновлений')
    try {
      await this.deps.updater.checkForUpdates()
    } catch (error) {
      this.failCheck('не удалось проверить обновления', error)
    }
  }

  accept(): void {
    if (this.state.status !== 'available') return
    const { version } = this.state
    this.decided.add(version)
    this.deps.logger.info(`[auto-update] решение пользователя: Обновить (${version})`)
    this.startDownload(version, 'foreground')
  }

  postpone(): void {
    if (this.state.status !== 'available') return
    const { version } = this.state
    this.decided.add(version)
    this.deps.logger.info(`[auto-update] решение пользователя: Позже (${version})`)
    this.startDownload(version, 'background')
  }

  retry(): void {
    if (this.state.status !== 'failed') return
    const { version } = this.state
    this.deps.logger.info(`[auto-update] повтор загрузки (${version})`)
    this.startDownload(version, 'foreground')
  }

  dismissError(): void {
    if (this.state.status !== 'failed') return
    this.decided.add(this.state.version)
    this.deps.logger.info(`[auto-update] ошибка закрыта пользователем (${this.state.version})`)
    this.setState({ status: 'idle' })
  }

  restartNow(): void {
    if (this.state.status !== 'downloaded' || this.state.mode !== 'foreground') return
    this.install(this.state.version)
  }

  dispose(): void {
    this.unsubscribers.forEach((off) => { off() })
    this.unsubscribers = []
    if (this.intervalHandle !== undefined) this.deps.clock.clear(this.intervalHandle)
    this.intervalHandle = undefined
    this.clearRestartTimer()
    this.listeners.clear()
  }

  private handleAvailable(version: string): void {
    if (this.state.status !== 'checking') return
    this.deps.logger.info(`[auto-update] найдена версия ${version}`)
    if (this.decided.has(version)) {
      this.startDownload(version, 'background')
      return
    }
    this.setState({ status: 'available', version })
  }

  private handleNotAvailable(): void {
    if (this.state.status !== 'checking') return
    this.deps.logger.info('[auto-update] обновлений нет')
    this.setState({ status: 'idle' })
  }

  private handleProgress(raw: { percent: number; transferred: number; total: number }): void {
    if (this.state.status !== 'downloading') return
    this.setState({ ...this.state, progress: createDownloadProgress(raw) })
  }

  private handleDownloaded(version: string): void {
    if (this.state.status !== 'downloading') return
    const { mode } = this.state
    this.deps.logger.info(`[auto-update] загрузка завершена (${version}, ${mode})`)
    if (mode === 'background') {
      this.setState({ status: 'downloaded', version, mode })
      return
    }
    const restartAt = this.deps.clock.now() + RESTART_DELAY_MS
    this.setState({ status: 'downloaded', version, mode, restartAt })
    this.clearRestartTimer()
    this.restartHandle = this.deps.clock.setTimeout(() => {
      this.restartHandle = undefined
      this.restartNow()
    }, RESTART_DELAY_MS)
  }

  private handleError(error: Error): void {
    switch (this.state.status) {
      case 'checking':
        this.failCheck('ошибка проверки обновлений', error)
        break
      case 'downloading': {
        const { version, mode } = this.state
        this.deps.logger.warn(`[auto-update] ошибка загрузки (${version}, ${mode})`, error)
        this.setState(mode === 'foreground' ? { status: 'failed', version } : { status: 'idle' })
        break
      }
      case 'installing': {
        const { version } = this.state
        this.deps.logger.warn(`[auto-update] ошибка установки (${version})`, error)
        this.setState({ status: 'failed', version })
        break
      }
      default:
        this.deps.logger.warn('[auto-update] ошибка updater вне загрузки', error)
    }
  }

  private failCheck(message: string, error: unknown): void {
    if (this.state.status !== 'checking') return
    this.deps.logger.warn(`[auto-update] ${message}`, error)
    this.setState({ status: 'idle' })
  }

  private startDownload(version: string, mode: UpdateMode): void {
    this.setState({ status: 'downloading', version, mode, progress: ZERO_PROGRESS })
    this.deps.logger.info(`[auto-update] начало загрузки (${version}, ${mode})`)
    this.deps.updater.downloadUpdate().catch((error: unknown) => {
      this.handleError(error instanceof Error ? error : new Error(String(error)))
    })
  }

  private install(version: string): void {
    this.clearRestartTimer()
    this.setState({ status: 'installing', version })
    this.deps.logger.info(`[auto-update] установка (${version})`)
    try {
      this.deps.updater.quitAndInstall()
    } catch (error) {
      this.handleError(error instanceof Error ? error : new Error(String(error)))
    }
  }

  private clearRestartTimer(): void {
    if (this.restartHandle === undefined) return
    this.deps.clock.clear(this.restartHandle)
    this.restartHandle = undefined
  }

  private setState(next: UpdateState): void {
    this.state = next
    this.listeners.forEach((listener) => { listener(next) })
  }
}
