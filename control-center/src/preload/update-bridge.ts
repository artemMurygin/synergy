export type UpdateStateView =
  | { status: 'idle' }
  | { status: 'available'; version: string; currentVersion: string }
  | { status: 'downloading'; version: string; percent: number; transferred: number; total: number }
  | { status: 'ready'; version: string; restartAt: number }
  | { status: 'failed'; version: string }

export interface UpdateBridge {
  getState(): Promise<UpdateStateView>
  onStateChanged(listener: (state: UpdateStateView) => void): () => void
  accept(): Promise<void>
  postpone(): Promise<void>
  retry(): Promise<void>
  dismissError(): Promise<void>
  restartNow(): Promise<void>
}

export const UPDATE_CHANNELS = {
  getState: 'update:getState',
  accept: 'update:accept',
  postpone: 'update:postpone',
  retry: 'update:retry',
  dismissError: 'update:dismissError',
  restartNow: 'update:restartNow',
  stateChanged: 'update:stateChanged'
} as const
