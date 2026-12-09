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

  // parse -> same? -> health -> end session -> save -> switch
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
    // persist first: a failed save must not cost the user the current session
    try {
      await store.save(url.value)
    } catch {
      return { ok: false, code: 'STORAGE_ERROR' }
    }
    await session.endSessionForServerChange()
    endpoint.set(url)
    this.source = 'stored'
    return { ok: true, url: url.value, changed: true }
  }

  // Back to CC_BACKEND_URL / default; no health check
  async reset(): Promise<ChangeServerResult> {
    const { endpoint, store, session, env } = this.deps
    try {
      await store.clear()
    } catch {
      return { ok: false, code: 'STORAGE_ERROR' }
    }
    const resolved = resolveBackendUrl({ stored: null, env })
    this.source = resolved.source
    if (resolved.url.value === endpoint.get()) return { ok: true, url: resolved.url.value, changed: false }
    await session.endSessionForServerChange()
    endpoint.set(resolved.url)
    return { ok: true, url: resolved.url.value, changed: true }
  }
}
