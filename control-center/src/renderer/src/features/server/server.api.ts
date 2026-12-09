import { queryOptions } from '@tanstack/react-query'
import type { ChangeServerResult, ServerInfo } from '../../../../preload/server-bridge'

/** Адрес по умолчанию (совпадает с DEFAULT_BACKEND_URL в main/backend-config.ts) — для подсказки в диалоге. */
export const DEFAULT_SERVER_URL = 'https://api-kd-ai-agents.synergy.ru'

export const SERVER_QUERY_KEY = ['server'] as const

export function getServer(): Promise<ServerInfo> {
  return window.api.server.getServer()
}

export function changeServer(url: string): Promise<ChangeServerResult> {
  return window.api.server.changeServer(url)
}

export function resetServer(): Promise<ChangeServerResult> {
  return window.api.server.resetServer()
}

export function serverQueryOptions() {
  return queryOptions({ queryKey: SERVER_QUERY_KEY, queryFn: getServer })
}
