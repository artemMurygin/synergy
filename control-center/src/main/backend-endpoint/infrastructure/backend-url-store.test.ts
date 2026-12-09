import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { BackendUrlStore } from './backend-url-store'

describe('BackendUrlStore', () => {
  let dir: string
  let file: string

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'backend-url-store-'))
    file = join(dir, 'backend-settings.json')
  })
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('load returns null when the file is missing', async () => {
    expect(await new BackendUrlStore(file).load()).toBeNull()
  })

  it('load returns null for corrupted JSON or wrong shape', async () => {
    await writeFile(file, '{not json')
    expect(await new BackendUrlStore(file).load()).toBeNull()
    await writeFile(file, JSON.stringify({ backendUrl: 42 }))
    expect(await new BackendUrlStore(file).load()).toBeNull()
  })

  it('save persists across store instances, atomically (no tmp left)', async () => {
    await new BackendUrlStore(file).save('https://a.ru')
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ backendUrl: 'https://a.ru' })
    expect(await new BackendUrlStore(file).load()).toBe('https://a.ru')
    expect(await readdir(dir)).toEqual(['backend-settings.json'])
  })

  it('clear removes the saved address and does not fail without a file', async () => {
    const store = new BackendUrlStore(file)
    await store.clear()
    await store.save('https://a.ru')
    await store.clear()
    expect(await store.load()).toBeNull()
  })
})
