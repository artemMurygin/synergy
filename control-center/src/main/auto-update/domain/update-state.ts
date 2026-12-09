import type { UpdateStateView } from '../../../preload/update-bridge'

export type UpdateMode = 'foreground' | 'background'

export interface DownloadProgress {
  percent: number
  transferred: number
  total: number
}

export type UpdateState =
  | { status: 'idle' }
  | { status: 'checking' }
  | { status: 'available'; version: string }
  | { status: 'downloading'; version: string; mode: UpdateMode; progress: DownloadProgress }
  | { status: 'downloaded'; version: string; mode: UpdateMode; restartAt?: number }
  | { status: 'failed'; version: string }
  | { status: 'installing'; version: string }

export function createDownloadProgress(raw: DownloadProgress): DownloadProgress {
  const percent = Number.isFinite(raw.percent) ? Math.min(100, Math.max(0, Math.round(raw.percent))) : 0
  return { percent, transferred: raw.transferred, total: raw.total }
}

export function toView(state: UpdateState, currentVersion: string): UpdateStateView {
  switch (state.status) {
    case 'available':
      return { status: 'available', version: state.version, currentVersion }
    case 'downloading':
      if (state.mode !== 'foreground') return { status: 'idle' }
      return {
        status: 'downloading',
        version: state.version,
        percent: state.progress.percent,
        transferred: state.progress.transferred,
        total: state.progress.total
      }
    case 'downloaded':
      if (state.mode !== 'foreground' || state.restartAt === undefined) return { status: 'idle' }
      return { status: 'ready', version: state.version, restartAt: state.restartAt }
    case 'failed':
      return { status: 'failed', version: state.version }
    default:
      return { status: 'idle' }
  }
}
