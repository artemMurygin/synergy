import { describe, expect, it } from 'vitest'
import { flush, setup, toAvailable } from './test-helpers'

const FOUR_HOURS = 4 * 60 * 60 * 1000

describe('UpdateController: проверка', () => {
  it('start() сразу запускает проверку и ставит интервал 4 ч', async () => {
    const { controller, updater, fc } = setup()
    controller.start()
    await flush()
    expect(updater.port.checkForUpdates).toHaveBeenCalledTimes(1)
    expect(controller.getState().status).toBe('checking')
    updater.notAvailable()
    fc.advance(FOUR_HOURS)
    await flush()
    expect(updater.port.checkForUpdates).toHaveBeenCalledTimes(2)
  })

  it('найдена версия -> available', async () => {
    const ctx = setup()
    await toAvailable(ctx)
    expect(ctx.controller.getState()).toEqual({ status: 'available', version: '2.0.0' })
  })

  it('check() не из idle — no-op', async () => {
    const ctx = setup()
    await toAvailable(ctx)
    await ctx.controller.check()
    expect(ctx.updater.port.checkForUpdates).toHaveBeenCalledTimes(1)
    ctx.controller.accept()
    await ctx.controller.check()
    expect(ctx.updater.port.checkForUpdates).toHaveBeenCalledTimes(1)
    ctx.updater.downloaded('2.0.0')
    await ctx.controller.check()
    expect(ctx.updater.port.checkForUpdates).toHaveBeenCalledTimes(1)
  })

  it('версия из decided -> сразу downloading(background) без окна', async () => {
    const ctx = setup()
    await toAvailable(ctx)
    ctx.controller.postpone()
    ctx.updater.error(new Error('x')) // background -> idle
    expect(ctx.controller.getState().status).toBe('idle')
    ctx.updater.port.downloadUpdate.mockClear()
    await ctx.controller.check()
    ctx.updater.available('2.0.0')
    expect(ctx.controller.getState()).toMatchObject({ status: 'downloading', mode: 'background' })
    expect(ctx.updater.port.downloadUpdate).toHaveBeenCalledTimes(1)
  })

  it('новая версия после «Позже» -> снова available', async () => {
    const ctx = setup()
    await toAvailable(ctx)
    ctx.controller.postpone()
    ctx.updater.error(new Error('x'))
    await ctx.controller.check()
    ctx.updater.available('3.0.0')
    expect(ctx.controller.getState()).toEqual({ status: 'available', version: '3.0.0' })
  })

  it('notAvailable -> idle с записью в лог', async () => {
    const ctx = setup()
    ctx.controller.start()
    await flush()
    ctx.updater.notAvailable()
    expect(ctx.controller.getState().status).toBe('idle')
    expect(ctx.logger.info).toHaveBeenCalled()
  })

  it('ошибка проверки -> idle с записью в лог', async () => {
    const ctx = setup()
    ctx.controller.start()
    await flush()
    ctx.updater.error(new Error('net'))
    expect(ctx.controller.getState().status).toBe('idle')
    expect(ctx.logger.warn).toHaveBeenCalled()
  })

  it('отказ checkForUpdates -> idle с записью в лог', async () => {
    const ctx = setup()
    ctx.updater.port.checkForUpdates.mockRejectedValueOnce(new Error('boom'))
    ctx.controller.start()
    await flush()
    expect(ctx.controller.getState().status).toBe('idle')
    expect(ctx.logger.warn).toHaveBeenCalled()
  })
})
