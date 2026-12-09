import { describe, expect, it, vi } from 'vitest'
import { SERVER_CHANNELS } from './server-bridge'
import { createServerBridge } from './server-bridge-impl'

describe('createServerBridge', () => {
  it('getServer invokes the get channel', async () => {
    const info = { url: 'https://api.example.ru', isDefault: true }
    const invoke = vi.fn().mockResolvedValue(info)
    await expect(createServerBridge({ invoke }).getServer()).resolves.toEqual(info)
    expect(invoke).toHaveBeenCalledWith(SERVER_CHANNELS.get)
  })

  it('changeServer invokes the change channel with the url', async () => {
    const result = { ok: true, url: 'http://localhost:3000', changed: true }
    const invoke = vi.fn().mockResolvedValue(result)
    await expect(createServerBridge({ invoke }).changeServer('http://localhost:3000')).resolves.toEqual(result)
    expect(invoke).toHaveBeenCalledWith(SERVER_CHANNELS.change, 'http://localhost:3000')
  })

  it('resetServer invokes the reset channel without arguments', async () => {
    const invoke = vi.fn().mockResolvedValue({ ok: true, url: 'https://x', changed: false })
    await createServerBridge({ invoke }).resetServer()
    expect(invoke).toHaveBeenCalledWith(SERVER_CHANNELS.reset)
  })

  it('uses the server:* channel names', () => {
    expect(SERVER_CHANNELS).toEqual({ get: 'server:get', change: 'server:change', reset: 'server:reset' })
  })
})
