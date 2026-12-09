import { afterEach, describe, expect, it, vi } from 'vitest'
import { getPortalUrl, resolveBackendUrl } from './backend-config'

const DEFAULT = 'https://api-kd-ai-agents.synergy.ru'

describe('resolveBackendUrl', () => {
  afterEach(() => vi.restoreAllMocks())

  it('uses stored first', () => {
    const r = resolveBackendUrl({ stored: 'https://s.ru/', env: 'https://e.ru' })
    expect(r.url.value).toBe('https://s.ru')
    expect(r.source).toBe('stored')
  })

  it('falls back to env when nothing is stored', () => {
    const r = resolveBackendUrl({ stored: null, env: 'http://localhost:4000//' })
    expect(r.url.value).toBe('http://localhost:4000')
    expect(r.source).toBe('env')
  })

  it('falls back to default when neither is set', () => {
    for (const env of [undefined, '', '   ']) {
      const r = resolveBackendUrl({ stored: null, env })
      expect(r.url.value).toBe(DEFAULT)
      expect(r.source).toBe('default')
    }
  })

  it('skips an invalid stored value and uses env', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const r = resolveBackendUrl({ stored: 'garbage', env: 'https://e.ru' })
    expect(r.url.value).toBe('https://e.ru')
    expect(r.source).toBe('env')
  })

  it('skips an invalid env without throwing and without logging its value', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const r = resolveBackendUrl({ stored: null, env: 'ftp://secret-host' })
    expect(r.url.value).toBe(DEFAULT)
    expect(r.source).toBe('default')
    expect(JSON.stringify(warn.mock.calls)).not.toContain('secret-host')
  })

  it('falls back to default when both are invalid', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const r = resolveBackendUrl({ stored: 'x', env: 'y' })
    expect(r.source).toBe('default')
  })
})

describe('getPortalUrl', () => {
  const original = process.env['CC_PORTAL_URL']

  afterEach(() => {
    if (original === undefined) delete process.env['CC_PORTAL_URL']
    else process.env['CC_PORTAL_URL'] = original
  })

  it('is null when CC_PORTAL_URL is not set or blank', () => {
    delete process.env['CC_PORTAL_URL']
    expect(getPortalUrl()).toBeNull()
    process.env['CC_PORTAL_URL'] = '   '
    expect(getPortalUrl()).toBeNull()
  })

  it('reads CC_PORTAL_URL without trailing slashes', () => {
    process.env['CC_PORTAL_URL'] = 'https://portal.example.com//'
    expect(getPortalUrl()).toBe('https://portal.example.com')
  })

  it('is null for an invalid or non-http(s) address', () => {
    process.env['CC_PORTAL_URL'] = 'not a url'
    expect(getPortalUrl()).toBeNull()
    process.env['CC_PORTAL_URL'] = 'javascript:alert(1)'
    expect(getPortalUrl()).toBeNull()
    process.env['CC_PORTAL_URL'] = 'file:///etc/passwd'
    expect(getPortalUrl()).toBeNull()
  })
})
