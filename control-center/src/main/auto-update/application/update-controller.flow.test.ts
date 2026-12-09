import { describe, expect, it } from 'vitest'
import { setup, toAvailable } from './test-helpers'

describe('UpdateController: решения пользователя', () => {
  it('accept() -> downloading(foreground), один downloadUpdate, повтор — no-op', async () => {
    const ctx = setup()
    await toAvailable(ctx)
    ctx.controller.accept()
    ctx.controller.accept()
    expect(ctx.controller.getState()).toMatchObject({ status: 'downloading', mode: 'foreground', version: '2.0.0' })
    expect(ctx.updater.port.downloadUpdate).toHaveBeenCalledTimes(1)
    expect(ctx.logger.info).toHaveBeenCalledWith(expect.stringContaining('Обновить'))
  })

  it('прогресс обновляет состояние', async () => {
    const ctx = setup()
    await toAvailable(ctx)
    ctx.controller.accept()
    ctx.updater.progress({ percent: 33.6, transferred: 29, total: 85 })
    expect(ctx.controller.getState()).toMatchObject({
      status: 'downloading', progress: { percent: 34, transferred: 29, total: 85 }
    })
  })

  it('downloaded foreground: restartAt = now + 5 с, quitAndInstall ровно один раз по таймеру', async () => {
    const ctx = setup()
    await toAvailable(ctx)
    ctx.controller.accept()
    const now = ctx.fc.clock.now()
    ctx.updater.downloaded('2.0.0')
    expect(ctx.controller.getState()).toMatchObject({ status: 'downloaded', mode: 'foreground', restartAt: now + 5000 })
    ctx.fc.advance(4999)
    expect(ctx.updater.port.quitAndInstall).not.toHaveBeenCalled()
    ctx.fc.advance(1)
    expect(ctx.updater.port.quitAndInstall).toHaveBeenCalledTimes(1)
    ctx.controller.restartNow()
    ctx.fc.advance(10000)
    expect(ctx.updater.port.quitAndInstall).toHaveBeenCalledTimes(1)
  })

  it('restartNow() вызывает установку сразу и снимает таймер', async () => {
    const ctx = setup()
    await toAvailable(ctx)
    ctx.controller.accept()
    ctx.updater.downloaded('2.0.0')
    ctx.controller.restartNow()
    expect(ctx.updater.port.quitAndInstall).toHaveBeenCalledTimes(1)
    expect(ctx.controller.getState().status).toBe('installing')
    ctx.fc.advance(10000)
    expect(ctx.updater.port.quitAndInstall).toHaveBeenCalledTimes(1)
  })

  it('postpone() -> downloading(background), после downloaded установки нет', async () => {
    const ctx = setup()
    await toAvailable(ctx)
    ctx.controller.postpone()
    expect(ctx.controller.getState()).toMatchObject({ status: 'downloading', mode: 'background' })
    expect(ctx.updater.port.downloadUpdate).toHaveBeenCalledTimes(1)
    expect(ctx.logger.info).toHaveBeenCalledWith(expect.stringContaining('Позже'))
    ctx.updater.downloaded('2.0.0')
    expect(ctx.controller.getState()).toMatchObject({ status: 'downloaded', mode: 'background' })
    ctx.fc.advance(60000)
    expect(ctx.updater.port.quitAndInstall).not.toHaveBeenCalled()
    ctx.controller.restartNow()
    expect(ctx.updater.port.quitAndInstall).not.toHaveBeenCalled()
  })
})
