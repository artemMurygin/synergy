import type { SessionState } from './session-state'

export interface SessionUser {
  id: string
  login: string
  fullName?: string
}

export interface SessionSnapshot {
  state: SessionState
  user: SessionUser | null
  warning?: string
  retryAfterSec?: number
}
