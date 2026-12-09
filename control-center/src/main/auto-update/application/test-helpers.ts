import { vi, type Mock } from 'vitest'
import type { ClockPort } from './clock.port'
import type { AutoUpdateLoggerPort } from './logger.port'
import type { UpdaterPort, UpdaterProgress } from './updater.port'
import { UpdateController } from './update-controller'

export interface FakeUpdater {
  port: UpdaterPort & {
    checkForUpdates: Mock<() => Promise<void>>
    downloadUpdate: Mock<() => Promise<void>>
    quitAndInstall: Mock<() => void>
  }
  available: (v: string) => void
  notAvailable: () => void
  progress: (p: UpdaterProgress) => void
  downloaded: (v: string) => void
  error: (e: Error) => void
}

export interface TestContext {
  updater: FakeUpdater
  fc: ReturnType<typeof createFakeClock>
  logger: ReturnType<typeof createFakeLogger>
  controller: UpdateController
}

export function createFakeUpdater(): FakeUpdater {
  const l = {
    available: [] as Array<(v: string) => void>,
    notAvailable: [] as Array<() => void>,
    progress: [] as Array<(p: UpdaterProgress) => void>,
    downloaded: [] as Array<(v: string) => void>,
    error: [] as Array<(e: Error) => void>
  }
  const sub = <T>(list: T[], fn: T) => { list.push(fn); return () => { list.splice(list.indexOf(fn), 1) } }
  const port = {
    checkForUpdates: vi.fn(() => Promise.resolve()),
    downloadUpdate: vi.fn(() => Promise.resolve()),
    quitAndInstall: vi.fn(),
    onAvailable: (fn: (v: string) => void) => sub(l.available, fn),
    onNotAvailable: (fn: () => void) => sub(l.notAvailable, fn),
    onProgress: (fn: (p: UpdaterProgress) => void) => sub(l.progress, fn),
    onDownloaded: (fn: (v: string) => void) => sub(l.downloaded, fn),
    onError: (fn: (e: Error) => void) => sub(l.error, fn)
  } satisfies UpdaterPort
  return {
    port,
    available: (v: string) => { l.available.slice().forEach((f) => { f(v) }) },
    notAvailable: () => { l.notAvailable.slice().forEach((f) => { f() }) },
    progress: (p: UpdaterProgress) => { l.progress.slice().forEach((f) => { f(p) }) },
    downloaded: (v: string) => { l.downloaded.slice().forEach((f) => { f(v) }) },
    error: (e: Error) => { l.error.slice().forEach((f) => { f(e) }) }
  }
}

export function createFakeClock() {
  let time = 1_000_000
  let seq = 0
  const timers = new Map<number, { cb: () => void; at: number; every?: number }>()
  const clock: ClockPort = {
    now: () => time,
    setTimeout: (cb, ms) => { const id = ++seq; timers.set(id, { cb, at: time + ms }); return id },
    setInterval: (cb, ms) => { const id = ++seq; timers.set(id, { cb, at: time + ms, every: ms }); return id },
    clear: (h) => { timers.delete(h as number) }
  }
  return {
    clock,
    timers,
    advance(ms: number) {
      const target = time + ms
      for (;;) {
        const next = [...timers.entries()].filter(([, t]) => t.at <= target).sort((a, b) => a[1].at - b[1].at)[0]
        if (!next) break
        const [id, t] = next
        time = t.at
        if (t.every) t.at += t.every
        else timers.delete(id)
        t.cb()
      }
      time = target
    }
  }
}

export function createFakeLogger(): { info: Mock<AutoUpdateLoggerPort['info']>; warn: Mock<AutoUpdateLoggerPort['warn']> } {
  return { info: vi.fn(), warn: vi.fn() }
}

export const flush = () => new Promise<void>((r) => { setImmediate(r) })

export function setup(): TestContext {
  const updater = createFakeUpdater()
  const fc = createFakeClock()
  const logger = createFakeLogger()
  const controller = new UpdateController({ updater: updater.port, clock: fc.clock, logger })
  return { updater, fc, logger, controller }
}

/** Доводит контроллер до available(version). */
export async function toAvailable(ctx: TestContext, version = '2.0.0') {
  ctx.controller.start()
  await flush()
  ctx.updater.available(version)
}
