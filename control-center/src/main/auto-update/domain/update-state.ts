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
