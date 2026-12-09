export interface ServerInfo {
  url: string
  isDefault: boolean
}

export type ChangeServerResult =
  | { ok: true; url: string; changed: boolean }
  | { ok: false; code: 'INVALID_URL' | 'UNREACHABLE' | 'SERVER_ERROR' | 'STORAGE_ERROR'; status?: number }

export interface ServerBridge {
  getServer(): Promise<ServerInfo>
  changeServer(url: string): Promise<ChangeServerResult>
  resetServer(): Promise<ChangeServerResult>
}

export const SERVER_CHANNELS = {
  get: 'server:get',
  change: 'server:change',
  reset: 'server:reset'
} as const
