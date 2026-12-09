import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import { ElectronUpdaterAdapter, type AutoUpdaterLike } from './electron-updater-adapter'

function createFakeAutoUpdater() {
  const emitter = new EventEmitter()
  const fake = Object.assign(emitter, {
    autoDownload: true,
    autoInstallOnAppQuit: false,
    checkForUpdates: vi.fn<() => Promise<unknown>>(() => Promise.resolve(undefined)),
    downloadUpdate: vi.fn<() => Promise<unknown>>(() => Promise.resolve([])),
    quitAndInstall: vi.fn()
  })
  return fake satisfies AutoUpdaterLike
}

describe('ElectronUpdaterAdapter', () => {
  it('отключает автозагрузку и включает установку при выходе', () => {
    const updater = createFakeAutoUpdater()
    new ElectronUpdaterAdapter(updater)
    expect(updater.autoDownload).toBe(false)
    expect(updater.autoInstallOnAppQuit).toBe(true)
  })

  it('переводит update-available в onAvailable с версией', () => {
    const updater = createFakeAutoUpdater()
    const adapter = new ElectronUpdaterAdapter(updater)
    const listener = vi.fn()
    adapter.onAvailable(listener)
    updater.emit('update-available', { version: '1.2.3' })
    expect(listener).toHaveBeenCalledWith('1.2.3')
  })

  it('переводит update-not-available в onNotAvailable', () => {
    const updater = createFakeAutoUpdater()
    const adapter = new ElectronUpdaterAdapter(updater)
    const listener = vi.fn()
    adapter.onNotAvailable(listener)
    updater.emit('update-not-available', { version: '1.0.0' })
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('checkForUpdates, вернувший null (updater неактивен), сообщает onNotAvailable', async () => {
    const updater = createFakeAutoUpdater()
    updater.checkForUpdates.mockResolvedValue(null)
    const adapter = new ElectronUpdaterAdapter(updater)
    const listener = vi.fn()
    adapter.onNotAvailable(listener)
    await adapter.checkForUpdates()
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('переводит download-progress в onProgress', () => {
    const updater = createFakeAutoUpdater()
    const adapter = new ElectronUpdaterAdapter(updater)
    const listener = vi.fn()
    adapter.onProgress(listener)
    updater.emit('download-progress', { percent: 34.2, transferred: 29, total: 85, bytesPerSecond: 1 })
    expect(listener).toHaveBeenCalledWith({ percent: 34.2, transferred: 29, total: 85 })
  })

  it('переводит update-downloaded в onDownloaded с версией', () => {
    const updater = createFakeAutoUpdater()
    const adapter = new ElectronUpdaterAdapter(updater)
    const listener = vi.fn()
    adapter.onDownloaded(listener)
    updater.emit('update-downloaded', { version: '1.2.3' })
    expect(listener).toHaveBeenCalledWith('1.2.3')
  })

  it('переводит error в onError', () => {
    const updater = createFakeAutoUpdater()
    const adapter = new ElectronUpdaterAdapter(updater)
    const listener = vi.fn()
    adapter.onError(listener)
    const error = new Error('сеть')
    updater.emit('error', error)
    expect(listener).toHaveBeenCalledWith(error)
  })

  it('отписка снимает слушателя', () => {
    const updater = createFakeAutoUpdater()
    const adapter = new ElectronUpdaterAdapter(updater)
    const listener = vi.fn()
    const unsubscribe = adapter.onAvailable(listener)
    unsubscribe()
    updater.emit('update-available', { version: '1.2.3' })
    expect(listener).not.toHaveBeenCalled()
  })

  it('checkForUpdates проводит ошибку в onError без unhandled rejection', async () => {
    const updater = createFakeAutoUpdater()
    const error = new Error('нет сети')
    updater.checkForUpdates.mockRejectedValue(error)
    const adapter = new ElectronUpdaterAdapter(updater)
    const listener = vi.fn()
    adapter.onError(listener)
    await expect(adapter.checkForUpdates()).resolves.toBeUndefined()
    expect(listener).toHaveBeenCalledWith(error)
  })

  it('downloadUpdate проводит ошибку в onError без unhandled rejection', async () => {
    const updater = createFakeAutoUpdater()
    const error = new Error('обрыв')
    updater.downloadUpdate.mockRejectedValue(error)
    const adapter = new ElectronUpdaterAdapter(updater)
    const listener = vi.fn()
    adapter.onError(listener)
    await expect(adapter.downloadUpdate()).resolves.toBeUndefined()
    expect(listener).toHaveBeenCalledWith(error)
  })

  it('quitAndInstall вызывает autoUpdater.quitAndInstall', () => {
    const updater = createFakeAutoUpdater()
    new ElectronUpdaterAdapter(updater).quitAndInstall()
    expect(updater.quitAndInstall).toHaveBeenCalled()
  })

  it('нестандартная причина ошибки оборачивается в Error', async () => {
    const updater = createFakeAutoUpdater()
    updater.checkForUpdates.mockRejectedValue('строка')
    const adapter = new ElectronUpdaterAdapter(updater)
    const listener = vi.fn()
    adapter.onError(listener)
    await adapter.checkForUpdates()
    expect(listener.mock.calls[0]?.[0]).toBeInstanceOf(Error)
  })
})
