import { mkdtempSync, readFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import { createFileLogger } from './auto-update-file-logger'

let tempDir: string

afterEach(() => {
  if (tempDir) rmSync(tempDir, { recursive: true, force: true })
})

describe('createFileLogger', () => {
  it('создаёт файл и пишет info-сообщение с таймстампом', () => {
    tempDir = mkdtempSync(join(tmpdir(), 'auto-update-log-'))
    const logFilePath = join(tempDir, 'nested', 'auto-update.log')
    const logger = createFileLogger(logFilePath)

    logger.info('[auto-update] запуск проверки обновлений')

    const content = readFileSync(logFilePath, 'utf-8')
    expect(content).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z \[INFO] \[auto-update] запуск проверки обновлений\n$/)
  })

  it('дописывает несколько сообщений подряд, не перезатирая файл', () => {
    tempDir = mkdtempSync(join(tmpdir(), 'auto-update-log-'))
    const logFilePath = join(tempDir, 'auto-update.log')
    const logger = createFileLogger(logFilePath)

    logger.info('первое')
    logger.warn('второе', new Error('boom'))

    const content = readFileSync(logFilePath, 'utf-8')
    const infoIndex = content.indexOf('[INFO] первое')
    const warnIndex = content.indexOf('[WARN] второе')
    expect(infoIndex).toBeGreaterThanOrEqual(0)
    expect(warnIndex).toBeGreaterThan(infoIndex)
    expect(content).toContain('boom')
  })
})
