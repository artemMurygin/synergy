import { appendFileSync, mkdirSync } from 'fs'
import { dirname } from 'path'
import type { AutoUpdateLoggerPort } from './application/logger.port'

export function formatLogLine(level: 'INFO' | 'WARN', message: string, error?: unknown): string {
  const timestamp = new Date().toISOString()
  const errorSuffix = error === undefined ? '' : ` ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`
  return `${timestamp} [${level}] ${message}${errorSuffix}\n`
}

/** Логгер auto-update в файл — у упакованного приложения нет консоли, без файла проверить срабатывание обновления нечем. */
export function createFileLogger(logFilePath: string): AutoUpdateLoggerPort {
  mkdirSync(dirname(logFilePath), { recursive: true })
  return {
    info: (message) => { appendFileSync(logFilePath, formatLogLine('INFO', message)); },
    warn: (message, error) => { appendFileSync(logFilePath, formatLogLine('WARN', message, error)); }
  }
}
