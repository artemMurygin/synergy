import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { DEFAULT_PROMPTER_CONFIG } from '../../shared/contracts'
import { ConfigStore } from './config-store'

describe('ConfigStore', () => {
  let tempDir: string

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'sales-prompter-config-'))
  })

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true })
  })

  it('returns default config when file does not exist yet', () => {
    const store = new ConfigStore(tempDir)
    const loaded = store.load()

    expect(loaded).toEqual(DEFAULT_PROMPTER_CONFIG)
  })

  it('persists valid PrompterConfig to JSON in userData and reads it back', () => {
    const store = new ConfigStore(tempDir)
    const updated = {
      ...DEFAULT_PROMPTER_CONFIG,
      systemPrompt: 'Новый системный промпт',
      openRouterModel: 'openai/gpt-4o-mini',
      swapChannels: true,
      objections: [{ id: 'obj-1', trigger: 'Дорого', response: 'Рассрочка 0%' }]
    }

    const saved = store.save(updated)
    expect(saved.systemPrompt).toBe('Новый системный промпт')

    const raw = JSON.parse(readFileSync(store.getFilePath(), 'utf-8'))
    expect(raw.swapChannels).toBe(true)

    const reloaded = store.load()
    expect(reloaded).toEqual(saved)
  })

  it('migrates partial legacy config by filling missing defaults', () => {
    const store = new ConfigStore(tempDir)
    writeFileSync(
      store.getFilePath(),
      JSON.stringify({
        systemPrompt: 'Legacy prompt',
        yandexFolderId: 'b1g12345'
      }),
      'utf-8'
    )

    const migrated = store.load()
    expect(migrated.systemPrompt).toBe('Legacy prompt')
    expect(migrated.yandexFolderId).toBe('b1g12345')
    expect(migrated.vadConfig).toEqual(DEFAULT_PROMPTER_CONFIG.vadConfig)
    expect(migrated.funnelStages).toEqual(DEFAULT_PROMPTER_CONFIG.funnelStages)
    expect(migrated.swapChannels).toBe(false)
  })

  it('falls back to defaults if stored JSON is corrupted', () => {
    const store = new ConfigStore(tempDir)
    writeFileSync(store.getFilePath(), '{not valid json', 'utf-8')

    const loaded = store.load()
    expect(loaded).toEqual(DEFAULT_PROMPTER_CONFIG)
  })
})
