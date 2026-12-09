import { join } from 'node:path'
import { resolveBackendUrl } from '../backend-config'
import type { SessionTerminatorPort } from './application/session-terminator.port'
import { ChangeBackendServer } from './application/change-backend-server'
import { BackendEndpoint } from './domain/backend-endpoint'
import { BackendUrlStore } from './infrastructure/backend-url-store'
import { ServerHealthClient } from './infrastructure/server-health-client'

interface BackendEndpointModuleOptions {
  userDataPath: string
  env: string | undefined
  fetchFn: (url: string, init?: { method?: string; signal?: AbortSignal }) => Promise<Response>
}

export interface BackendEndpointModule {
  endpoint: BackendEndpoint
  // the session terminator is bound after AuthService exists (auth needs the endpoint getter first)
  createServer: (session: SessionTerminatorPort) => ChangeBackendServer
}

export async function createBackendEndpointModule({ userDataPath, env, fetchFn }: BackendEndpointModuleOptions): Promise<BackendEndpointModule> {
  const store = new BackendUrlStore(join(userDataPath, 'backend-settings.json'))
  const resolved = resolveBackendUrl({ stored: await store.load(), env })
  const endpoint = new BackendEndpoint(resolved.url)
  const health = new ServerHealthClient(fetchFn)
  return {
    endpoint,
    createServer: (session) => new ChangeBackendServer({ endpoint, store, health, session, env, initialSource: resolved.source })
  }
}
