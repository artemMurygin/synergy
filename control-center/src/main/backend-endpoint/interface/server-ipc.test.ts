/* eslint-disable @typescript-eslint/no-non-null-assertion, @typescript-eslint/consistent-type-assertions, @typescript-eslint/no-unnecessary-type-assertion, @typescript-eslint/require-await -- test doubles: mocks and fake transports are typed loosely on purpose */
import { describe, expect, it, vi } from 'vitest'
import { SERVER_CHANNELS } from '../../../preload/server-bridge'
import { registerServerIpc } from './server-ipc'

type Handler = (event: unknown, ...args: unknown[]) => unknown

function setup() {
  const handlers = new Map<string, Handler>()
  const server = {
    getCurrent: vi.fn(() => ({ url: 'https://a.example', isDefault: true })),
    change: vi.fn(async (url: string) => ({ ok: true as const, url, changed: true })),
    reset: vi.fn(async () => ({ ok: true as const, url: 'https://d.example', changed: false }))
  }
  registerServerIpc({ ipcMain: { handle: (c, h) => void handlers.set(c, h) }, server })
  const call = (channel: string, ...args: unknown[]) => handlers.get(channel)!({}, ...args)
  return { server, call, handlers }
}

describe('registerServerIpc', () => {
  it('registers the three channels', () => {
    const { handlers } = setup()
    expect([...handlers.keys()].sort()).toEqual([SERVER_CHANNELS.change, SERVER_CHANNELS.get, SERVER_CHANNELS.reset].sort())
  })

  it('server:get returns the current server', async () => {
    const { call } = setup()
    expect(await call(SERVER_CHANNELS.get)).toEqual({ url: 'https://a.example', isDefault: true })
  })

  it('server:change delegates a valid string', async () => {
    const { call, server } = setup()
    expect(await call(SERVER_CHANNELS.change, 'https://b.example')).toEqual({ ok: true, url: 'https://b.example', changed: true })
    expect(server.change).toHaveBeenCalledWith('https://b.example')
  })

  it('server:change rejects non-strings and too long strings as INVALID_URL', async () => {
    const { call, server } = setup()
    for (const bad of [42, null, undefined, {}, 'https://' + 'a'.repeat(2048)]) {
      expect(await call(SERVER_CHANNELS.change, bad)).toEqual({ ok: false, code: 'INVALID_URL' })
    }
    expect(server.change).not.toHaveBeenCalled()
  })

  it('accepts a string of exactly 2048 characters', async () => {
    const { call, server } = setup()
    await call(SERVER_CHANNELS.change, 'a'.repeat(2048))
    expect(server.change).toHaveBeenCalledTimes(1)
  })

  it('server:reset delegates', async () => {
    const { call, server } = setup()
    expect(await call(SERVER_CHANNELS.reset)).toEqual({ ok: true, url: 'https://d.example', changed: false })
    expect(server.reset).toHaveBeenCalled()
  })
})
