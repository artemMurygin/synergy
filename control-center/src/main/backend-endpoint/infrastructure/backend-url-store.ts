import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import type { BackendUrlStorePort } from '../application/backend-url-store.port'

// JSON file { "backendUrl": "<url>" }; written via tmp + rename
export class BackendUrlStore implements BackendUrlStorePort {
  constructor(private readonly filePath: string) {}

  async load(): Promise<string | null> {
    try {
      const data: unknown = JSON.parse(await readFile(this.filePath, 'utf8'))
      if (typeof data === 'object' && data !== null && 'backendUrl' in data) {
        const value = (data as { backendUrl: unknown }).backendUrl
        if (typeof value === 'string' && value) return value
      }
      return null
    } catch {
      return null
    }
  }

  async save(url: string): Promise<void> {
    const tmp = `${this.filePath}.tmp`
    await writeFile(tmp, JSON.stringify({ backendUrl: url }), 'utf8')
    await rename(tmp, this.filePath)
  }

  async clear(): Promise<void> {
    await rm(this.filePath, { force: true })
  }
}
