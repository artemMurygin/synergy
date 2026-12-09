import { describe, expect, it } from 'vitest'
import { flush, setup, toAvailable } from './test-helpers'

describe('UpdateController: ошибки загрузки', () => {
  it('foreground -> failed; retry() -> снова downloading(foreground)', async () => {
    const ctx = setup()
    await toAvailable(ctx)
    ctx.controller.accept()
    ctx.updater.error(new Error('net'))
    expect(ctx.controller.getState()).toEqual({ status: 'failed', version: '2.0.0' })
    expect(ctx.logger.warn).toHaveBeenCalled()
    ctx.controller.retry()
    expect(ctx.controller.getState()).toMatchObject({ status: 'downloading', mode: 'foreground' })
    expect(ctx.updater.port.downloadUpdate).toHaveBeenCalledTimes(2)
  })

  it('отказ downloadUpdate в foreground -> failed', async () => {
    const ctx = setup()
    await toAvailable(ctx)
    ctx.updater.port.downloadUpdate.mockRejectedValueOnce(new Error('boom'))
    ctx.controller.accept()
    await flush()
    expect(ctx.controller.getState().status).toBe('failed')
  })

  it('dismissError() -> idle, следующая проверка качает в фоне без окна', async () => {
    const ctx = setup()
    await toAvailable(ctx)
    ctx.controller.accept()
    ctx.updater.error(new Error('net'))
    ctx.controller.dismissError()
    expect(ctx.controller.getState().status).toBe('idle')
    await ctx.controller.check()
    ctx.updater.available('2.0.0')
    expect(ctx.controller.getState()).toMatchObject({ status: 'downloading', mode: 'background' })
  })

  it('background-ошибка -> idle и лог, без failed', async () => {
    const ctx = setup()
    await toAvailable(ctx)
    ctx.controller.postpone()
    ctx.updater.error(new Error('net'))
    expect(ctx.controller.getState().status).toBe('idle')
    expect(ctx.logger.warn).toHaveBeenCalled()
  })

  it('ошибка updater в installing -> failed (тост ошибки), проверки не блокируются навсегда', async () => {
    const ctx = setup()
    await toAvailable(ctx)
    ctx.controller.accept()
    ctx.updater.downloaded('2.0.0')
    ctx.fc.advance(5000)
    expect(ctx.controller.getState().status).toBe('installing')
    ctx.updater.error(new Error('signature'))
    expect(ctx.controller.getState()).toEqual({ status: 'failed', version: '2.0.0' })
    ctx.controller.dismissError()
    expect(ctx.controller.getState().status).toBe('idle')
  })

  it('quitAndInstall бросает синхронно -> failed без uncaught', async () => {
    const ctx = setup()
    await toAvailable(ctx)
    ctx.controller.accept()
    ctx.updater.downloaded('2.0.0')
    ctx.updater.port.quitAndInstall.mockImplementationOnce(() => { throw new Error('boom') })
    expect(() => { ctx.fc.advance(5000) }).not.toThrow()
    expect(ctx.controller.getState()).toEqual({ status: 'failed', version: '2.0.0' })
  })

  it('dispose() снимает интервал и таймер', async () => {
    const ctx = setup()
    await toAvailable(ctx)
    ctx.controller.accept()
    ctx.updater.downloaded('2.0.0')
    expect(ctx.fc.timers.size).toBe(2)
    ctx.controller.dispose()
    expect(ctx.fc.timers.size).toBe(0)
    ctx.fc.advance(10000)
    expect(ctx.updater.port.quitAndInstall).not.toHaveBeenCalled()
  })
})
