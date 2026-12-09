/* eslint-disable @typescript-eslint/no-non-null-assertion, @typescript-eslint/require-await -- test doubles: mocks and fake transports are typed loosely on purpose */
import { describe, expect, it, vi } from 'vitest'
import { BackendEndpoint } from '../domain/backend-endpoint'
import { BackendUrl } from '../domain/backend-url'
import { ChangeBackendServer } from './change-backend-server'
import type { ServerHealthResult } from './server-health.port'

const DEFAULT = 'https://api-kd-ai-agents.synergy.ru'

function setup(opts: { initial?: string; source?: 'stored' | 'env' | 'default'; health?: ServerHealthResult; env?: string } = {}) {
  const calls: string[] = []
  const endpoint = new BackendEndpoint(BackendUrl.parse(opts.initial ?? DEFAULT)!)
  const origSet = endpoint.set.bind(endpoint)
  endpoint.set = (url) => { calls.push('set'); return origSet(url) }
  const store = {
    load: vi.fn(),
    save: vi.fn(async () => { calls.push('save') }),
    clear: vi.fn(async () => { calls.push('clear') })
  }
  const health = { check: vi.fn(async (): Promise<ServerHealthResult> => { calls.push('health'); return opts.health ?? { ok: true } }) }
  const session = { endSessionForServerChange: vi.fn(async () => { calls.push('endSession') }) }
  const useCase = new ChangeBackendServer({
    endpoint,
    store,
    health,
    session,
    env: opts.env,
    initialSource: opts.source ?? 'default'
  })
  return { useCase, endpoint, store, health, session, calls }
}

describe('ChangeBackendServer.change', () => {
  it('rejects an invalid address without contacting the server', async () => {
    const { useCase, health, store, session } = setup()
    await expect(useCase.change('ftp://x')).resolves.toEqual({ ok: false, code: 'INVALID_URL' })
    await expect(useCase.change('   ')).resolves.toEqual({ ok: false, code: 'INVALID_URL' })
    expect(health.check).not.toHaveBeenCalled()
    expect(store.save).not.toHaveBeenCalled()
    expect(session.endSessionForServerChange).not.toHaveBeenCalled()
  })

  it('does nothing for the same address after normalization', async () => {
    const { useCase, calls } = setup({ initial: 'https://a.example' })
    await expect(useCase.change(' https://a.example/ ')).resolves.toEqual({ ok: true, url: 'https://a.example', changed: false })
    expect(calls).toEqual([])
  })

  it('leaves everything untouched when the health check fails', async () => {
    const { useCase, endpoint, calls } = setup({ initial: 'https://a.example', health: { ok: false, code: 'SERVER_ERROR', status: 503 } })
    await expect(useCase.change('https://b.example')).resolves.toEqual({ ok: false, code: 'SERVER_ERROR', status: 503 })
    expect(calls).toEqual(['health'])
    expect(endpoint.get()).toBe('https://a.example')
  })

  it('keeps the old address when saving fails after the session has ended', async () => {
    const { useCase, endpoint, store, calls } = setup({ initial: 'https://a.example' })
    store.save.mockRejectedValue(new Error('EACCES'))
    await expect(useCase.change('https://b.example')).resolves.toEqual({ ok: false, code: 'STORAGE_ERROR' })
    expect(calls).toEqual(['health', 'endSession'])
    expect(endpoint.get()).toBe('https://a.example')
    expect(useCase.getCurrent().isDefault).toBe(true)
  })

  it('does not persist the new address when ending the session fails', async () => {
    const { useCase, endpoint, store, session } = setup({ initial: 'https://a.example' })
    session.endSessionForServerChange.mockRejectedValue(new Error('vault EBUSY'))
    await expect(useCase.change('https://b.example')).resolves.toEqual({ ok: false, code: 'STORAGE_ERROR' })
    expect(store.save).not.toHaveBeenCalled()
    expect(endpoint.get()).toBe('https://a.example')
  })

  it('returns UNREACHABLE from the health check', async () => {
    const { useCase } = setup({ health: { ok: false, code: 'UNREACHABLE' } })
    await expect(useCase.change('https://b.example')).resolves.toEqual({ ok: false, code: 'UNREACHABLE' })
  })

  it('on success checks, ends the session, then saves and switches', async () => {
    const { useCase, endpoint, health, store, calls } = setup({ initial: 'https://a.example' })
    await expect(useCase.change('https://b.example/')).resolves.toEqual({ ok: true, url: 'https://b.example', changed: true })
    expect(calls).toEqual(['health', 'endSession', 'save', 'set'])
    expect(health.check).toHaveBeenCalledWith('https://b.example')
    expect(store.save).toHaveBeenCalledWith('https://b.example')
    expect(endpoint.get()).toBe('https://b.example')
    expect(useCase.getCurrent()).toEqual({ url: 'https://b.example', isDefault: false })
  })
})

describe('ChangeBackendServer.reset', () => {
  it('clears the store, applies the default without health and ends the session', async () => {
    const { useCase, endpoint, health, calls } = setup({ initial: 'https://b.example', source: 'stored' })
    await expect(useCase.reset()).resolves.toEqual({ ok: true, url: DEFAULT, changed: true })
    expect(health.check).not.toHaveBeenCalled()
    expect(calls).toEqual(['endSession', 'clear', 'set'])
    expect(endpoint.get()).toBe(DEFAULT)
    expect(useCase.getCurrent()).toEqual({ url: DEFAULT, isDefault: true })
  })

  it('uses CC_BACKEND_URL as the fallback address', async () => {
    const { useCase, endpoint } = setup({ initial: 'https://b.example', source: 'stored', env: 'https://env.example' })
    await expect(useCase.reset()).resolves.toEqual({ ok: true, url: 'https://env.example', changed: true })
    expect(endpoint.get()).toBe('https://env.example')
    expect(useCase.getCurrent().isDefault).toBe(true)
  })

  it('keeps the current address when clearing fails after the session has ended', async () => {
    const { useCase, endpoint, store, calls } = setup({ initial: 'https://b.example', source: 'stored' })
    store.clear.mockRejectedValue(new Error('EACCES'))
    await expect(useCase.reset()).resolves.toEqual({ ok: false, code: 'STORAGE_ERROR' })
    expect(calls).toEqual(['endSession'])
    expect(endpoint.get()).toBe('https://b.example')
    expect(useCase.getCurrent().isDefault).toBe(false)
  })

  it('does not clear the stored address when ending the session fails', async () => {
    const { useCase, endpoint, store, session } = setup({ initial: 'https://b.example', source: 'stored' })
    session.endSessionForServerChange.mockRejectedValue(new Error('vault EBUSY'))
    await expect(useCase.reset()).resolves.toEqual({ ok: false, code: 'STORAGE_ERROR' })
    expect(store.clear).not.toHaveBeenCalled()
    expect(endpoint.get()).toBe('https://b.example')
  })

  it('keeps the session when the address does not change', async () => {
    const { useCase, session, store } = setup({ initial: DEFAULT, source: 'stored' })
    await expect(useCase.reset()).resolves.toEqual({ ok: true, url: DEFAULT, changed: false })
    expect(store.clear).toHaveBeenCalled()
    expect(session.endSessionForServerChange).not.toHaveBeenCalled()
    expect(useCase.getCurrent().isDefault).toBe(true)
  })
})

describe('ChangeBackendServer.getCurrent', () => {
  it('reports isDefault by the source of the initial address', () => {
    expect(setup({ source: 'stored' }).useCase.getCurrent().isDefault).toBe(false)
    expect(setup({ source: 'env' }).useCase.getCurrent().isDefault).toBe(true)
  })
})
