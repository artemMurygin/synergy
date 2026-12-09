import { resolveBackendUrl, type BackendUrlSource } from '../../backend-config'
import type { ChangeServerResult, ServerInfo } from '../../../preload/server-bridge'
import type { BackendEndpoint } from '../domain/backend-endpoint'
import { BackendUrl } from '../domain/backend-url'
import type { BackendUrlStorePort } from './backend-url-store.port'
import type { ServerHealthPort } from './server-health.port'
import type { SessionTerminatorPort } from './session-terminator.port'

export interface ChangeBackendServerDeps {
  endpoint: BackendEndpoint
  store: BackendUrlStorePort
  health: ServerHealthPort
  session: SessionTerminatorPort
  env: string | undefined
  initialSource: BackendUrlSource
}

export class ChangeBackendServer {
  private source: BackendUrlSource

  constructor(private readonly deps: ChangeBackendServerDeps) {
    this.source = deps.initialSource
  }

  getCurrent(): ServerInfo {
    return { url: this.deps.endpoint.get(), isDefault: this.source !== 'stored' }
  }

  // parse -> same? -> health -> end session -> save -> switch.
  // The old server's token is gone before the new address is persisted, so a crash in between
  // can never send it to the new server on the next start.
  async change(raw: string): Promise<ChangeServerResult> {
    const { endpoint, store, health, session } = this.deps
    const url = BackendUrl.parse(raw)
    if (!url) return { ok: false, code: 'INVALID_URL' }
    if (url.value === endpoint.get()) return { ok: true, url: url.value, changed: false }
    const check = await health.check(url.value)
    if (!check.ok) {
      return check.code === 'SERVER_ERROR'
        ? { ok: false, code: 'SERVER_ERROR', status: check.status }
        : { ok: false, code: 'UNREACHABLE' }
    }
    try {
      await session.endSessionForServerChange()
    } catch (error) {
      logStorageFailure('end the session for', error)
      return { ok: false, code: 'STORAGE_ERROR' }
    }
    try {
      await store.save(url.value)
    } catch (error) {
      logStorageFailure('save', error)
      return { ok: false, code: 'STORAGE_ERROR' }
    }
    endpoint.set(url)
    this.source = 'stored'
    return { ok: true, url: url.value, changed: true }
  }

  // Back to CC_BACKEND_URL / default; no health check. Same order as change(): end session, then persist
  async reset(): Promise<ChangeServerResult> {
    const { endpoint, store, session, env } = this.deps
    const resolved = resolveBackendUrl({ stored: null, env })
    const changed = resolved.url.value !== endpoint.get()
    if (changed) {
      try {
        await session.endSessionForServerChange()
      } catch (error) {
        logStorageFailure('end the session for', error)
        return { ok: false, code: 'STORAGE_ERROR' }
      }
    }
    try {
      await store.clear()
    } catch (error) {
      logStorageFailure('clear', error)
      return { ok: false, code: 'STORAGE_ERROR' }
    }
    this.source = resolved.source
    if (!changed) return { ok: true, url: resolved.url.value, changed: false }
    endpoint.set(resolved.url)
    return { ok: true, url: resolved.url.value, changed: true }
  }
}

// The reason (EACCES, ENOSPC…) stays in the main-process log; the renderer only gets STORAGE_ERROR
function logStorageFailure(action: 'save' | 'clear' | 'end the session for', error: unknown): void {
  const code = error instanceof Error && 'code' in error ? String(error.code) : error instanceof Error ? error.message : String(error)
  console.warn(`[backend-endpoint] failed to ${action} the server address: ${code}`)
}
