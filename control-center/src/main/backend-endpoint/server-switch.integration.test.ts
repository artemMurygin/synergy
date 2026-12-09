/* eslint-disable @typescript-eslint/no-misused-promises, @typescript-eslint/require-await, @typescript-eslint/no-unused-expressions -- test doubles: fake servers of the test environment are typed loosely on purpose */
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  net: { fetch: (url: string, init: RequestInit) => fetch(url, init) },
  protocol: { registerSchemesAsPrivileged: vi.fn(), handle: vi.fn() }
}))

import { forward } from '../cc-api-protocol'
import { createAuthService } from '../auth/auth-composition'
import type { AuthService } from '../auth/application/auth-service'
import type { TokenVaultPort } from '../auth/application/token-vault.port'
import type { RefreshToken } from '../auth/domain/refresh-token'
import { createBackendEndpointModule } from './backend-endpoint-composition'

const FAR_FUTURE_EXP_SEC = 4_102_444_800

function createJwt(subject: string): string {
  const encode = (value: object): string => Buffer.from(JSON.stringify(value)).toString('base64url')
  return `${encode({ alg: 'none' })}.${encode({ sub: subject, exp: FAR_FUTURE_EXP_SEC })}.signature`
}

function createMemoryVault(): TokenVaultPort {
  let stored: RefreshToken | null = null
  return {
    save: async (token) => {
      stored = token
      return { persisted: true }
    },
    load: async () => stored,
    clear: async () => {
      stored = null
    }
  }
}

interface FakeServer {
  baseUrl: string
  requests: { method: string; path: string }[]
  close(): Promise<void>
}

async function startServer(name: string): Promise<FakeServer> {
  const requests: { method: string; path: string }[] = []
  const server: Server = createServer(async (request: IncomingMessage, response: ServerResponse) => {
    for await (const chunk of request) chunk
    const path = request.url ?? ''
    requests.push({ method: request.method ?? '', path })
    response.writeHead(200, { 'content-type': 'application/json' })
    if (path === '/auth/login') {
      response.end(JSON.stringify({ accessToken: createJwt(`access-${name}`), refreshToken: `refresh-${name}`, mustChangePassword: false }))
      return
    }
    if (path === '/auth/me') { response.end(JSON.stringify({ id: 'user-1', login: 'admin' })); return }
    if (path === '/threads') { response.end(JSON.stringify([{ id: `thread-${name}` }])); return }
    response.end('{}')
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('Server has no TCP address')
  return {
    baseUrl: `http://127.0.0.1:${String(address.port)}`,
    requests,
    close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => { resolve() }) })
  }
}

describe('server change with real auth stack', () => {
  let serverA: FakeServer
  let serverB: FakeServer
  let userData: string
  let auth: AuthService

  beforeEach(async () => {
    serverA = await startServer('a')
    serverB = await startServer('b')
    userData = await mkdtemp(join(tmpdir(), 'cc-server-switch-'))
  })

  afterEach(async () => {
    await serverA.close()
    await serverB.close()
    await rm(userData, { recursive: true, force: true })
  })

  it('logs out on A, ends the session and routes login, cc-api and settings file to B', async () => {
    const { endpoint, createServer: createChangeServer } = await createBackendEndpointModule({
      userDataPath: userData,
      env: serverA.baseUrl,
      fetchFn: (url, init) => fetch(url, init)
    })
    auth = createAuthService({
      getBaseUrl: () => endpoint.get(),
      fetchFn: (url, init) => fetch(url, init),
      vault: createMemoryVault()
    })
    await auth.login('admin', 'secret')
    expect(auth.getSnapshot().state).toBe('authenticated')

    const result = await createChangeServer(auth).change(serverB.baseUrl)

    expect(result).toEqual({ ok: true, url: serverB.baseUrl, changed: true })
    expect(serverA.requests.filter((entry) => entry.path === '/auth/logout' && entry.method === 'POST')).toHaveLength(1)
    expect(serverB.requests.map((entry) => entry.path)).toEqual(['/health'])
    expect(auth.getSnapshot().state).toBe('unauthenticated')

    await auth.login('admin', 'secret')
    const response = await forward(new Request('cc-api://backend/threads'), () => endpoint.get(), auth)

    expect(await response.json()).toEqual([{ id: 'thread-b' }])
    expect(serverB.requests.map((entry) => entry.path)).toEqual(['/health', '/auth/login', '/auth/me', '/threads'])
    expect(serverA.requests.filter((entry) => entry.path === '/auth/login')).toHaveLength(1)
    expect(serverA.requests.filter((entry) => entry.path === '/threads')).toHaveLength(0)
    expect(JSON.parse(await readFile(join(userData, 'backend-settings.json'), 'utf8'))).toEqual({ backendUrl: serverB.baseUrl })
  })
})
