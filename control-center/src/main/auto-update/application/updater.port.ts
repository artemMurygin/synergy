export interface UpdaterProgress {
  percent: number
  transferred: number
  total: number
}

export interface UpdaterPort {
  checkForUpdates(): Promise<void>
  downloadUpdate(): Promise<void>
  quitAndInstall(): void
  onAvailable(listener: (version: string) => void): () => void
  onNotAvailable(listener: () => void): () => void
  onProgress(listener: (progress: UpdaterProgress) => void): () => void
  onDownloaded(listener: (version: string) => void): () => void
  onError(listener: (error: Error) => void): () => void
}
