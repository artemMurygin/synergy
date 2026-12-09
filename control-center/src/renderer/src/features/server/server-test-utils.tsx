import { vi } from 'vitest'
import type { ServerBridge } from '../../../../preload/server-bridge'

export interface ServerBridgeMock {
  getServer: ReturnType<typeof vi.fn<ServerBridge['getServer']>>
  changeServer: ReturnType<typeof vi.fn<ServerBridge['changeServer']>>
  resetServer: ReturnType<typeof vi.fn<ServerBridge['resetServer']>>
}

/** Подмешивает `window.api.server`, не трогая остальные мосты. */
export function installServerBridgeMock(url = 'https://api-kd-ai-agents.synergy.ru', isDefault = true): ServerBridgeMock {
  const mock: ServerBridgeMock = {
    getServer: vi.fn<ServerBridge['getServer']>().mockResolvedValue({ url, isDefault }),
    changeServer: vi.fn<ServerBridge['changeServer']>(),
    resetServer: vi.fn<ServerBridge['resetServer']>()
  }
  const current = (window as unknown as { api?: object }).api ?? {}
  Object.defineProperty(window, 'api', { value: { ...current, server: mock }, configurable: true, writable: true })
  return mock
}
