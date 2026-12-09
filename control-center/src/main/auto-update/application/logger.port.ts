export interface AutoUpdateLoggerPort {
  info: (message: string) => void
  warn: (message: string, error?: unknown) => void
}
