import type { ServerHealthPort, ServerHealthResult } from '../application/server-health.port'

type HealthFetch = (url: string, init?: { method?: string; signal?: AbortSignal }) => Promise<Response>

const TIMEOUT_MS = 5000

// GET <url>/health without tokens; 2xx = ok
export class ServerHealthClient implements ServerHealthPort {
  constructor(private readonly fetchFn: HealthFetch) {}

  async check(url: string): Promise<ServerHealthResult> {
    const controller = new AbortController()
    const timer = setTimeout(() => { controller.abort(); }, TIMEOUT_MS)
    try {
      const response = await this.fetchFn(`${url}/health`, { method: 'GET', signal: controller.signal })
      if (response.ok) return { ok: true }
      return { ok: false, code: 'SERVER_ERROR', status: response.status }
    } catch {
      return { ok: false, code: 'UNREACHABLE' }
    } finally {
      clearTimeout(timer)
    }
  }
}
