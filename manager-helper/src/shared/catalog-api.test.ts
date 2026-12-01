import { CatalogOffersError } from '@synergy/ui-kit'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearAccessToken, setAccessToken } from './auth/access-token-store'
import { resetAuthState } from './auth/auth-state'
import { loadCatalogOffers } from './catalog-api'

vi.mock('./settings', () => ({ getBackendUrl: () => Promise.resolve('http://api.test') }))

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

const programOffers = {
  sourceId: 'ПРГ-0160',
  kind: 'program',
  title: 'Информатика',
  priceRange: { min: 180000, max: 460000, period: 'first_year' },
  offers: [
    {
      studyFormat: 'ПКО — программа классического обучения',
      admissionBase: '11 кл.',
      tariff: null,
      duration: '4 г',
      hours: null,
      notes: null,
      prices: [{ kind: 'standard', firstYear: 460000, nextYears: 425000 }],
    },
  ],
  documents: [
    { kind: 'curriculum', title: 'Учебный план', note: null, url: 'https://x.test/a.pdf' },
  ],
}

const courseOffers = {
  sourceId: 'КРС-0001',
  kind: 'course',
  title: 'Курс',
  priceRange: null,
  offers: [],
  documents: [],
}

beforeEach(() => {
  setAccessToken('tok')
})

afterEach(() => {
  clearAccessToken()
  resetAuthState()
  vi.restoreAllMocks()
})

describe('loadCatalogOffers', () => {
  it('requests the encoded id with the bearer token and returns the parsed offers', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(programOffers))
    const signal = new AbortController().signal

    const result = await loadCatalogOffers('ПРГ-0160', { signal })

    expect(result).toEqual(programOffers)
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `http://api.test/catalog/records/${encodeURIComponent('ПРГ-0160')}/offers`,
    )
    const init = fetchMock.mock.calls[0]?.[1]
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer tok')
    expect(init?.signal).toBe(signal)
  })

  it('accepts a course answer without prices', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(courseOffers))
    const result = await loadCatalogOffers('КРС-0001', { signal: new AbortController().signal })
    expect(result.kind).toBe('course')
  })

  it('maps an error answer to CatalogOffersError with status and backend code', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      json({ code: 'CATALOG_RECORD_NOT_FOUND', message: 'нет записи' }, 404),
    )
    const error = await loadCatalogOffers('ПРГ-9999', {
      signal: new AbortController().signal,
    }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(CatalogOffersError)
    expect(error).toMatchObject({ status: 404, code: 'CATALOG_RECORD_NOT_FOUND' })
  })

  it('rejects an answer of an unexpected shape', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json({ sourceId: 'ПРГ-0160' }))
    await expect(
      loadCatalogOffers('ПРГ-0160', { signal: new AbortController().signal }),
    ).rejects.toBeInstanceOf(CatalogOffersError)
  })

  it('rejects a document link that is not http or https', async () => {
    const bad = {
      ...programOffers,
      documents: [{ kind: 'curriculum', title: 'x', note: null, url: 'javascript:alert(1)' }],
    }
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(bad))
    await expect(
      loadCatalogOffers('ПРГ-0160', { signal: new AbortController().signal }),
    ).rejects.toBeInstanceOf(CatalogOffersError)
  })

  it('reports an unreachable server as CatalogOffersError', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(
      loadCatalogOffers('ПРГ-0160', { signal: new AbortController().signal }),
    ).rejects.toBeInstanceOf(CatalogOffersError)
  })

  it('passes an abort through as is', async () => {
    const abort = new DOMException('Aborted', 'AbortError')
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(abort)
    await expect(
      loadCatalogOffers('ПРГ-0160', { signal: new AbortController().signal }),
    ).rejects.toBe(abort)
  })
})

// Contract with the backend: fixtures are written by the controller test (backend, UPDATE_CONTRACT=1)
describe('contract fixtures of GET /catalog/records/:id/offers', () => {
  const dir = resolve(__dirname, '../../../ui-kit/src/chat/spec/offers/contract')
  const fixture = (name: string): unknown => JSON.parse(readFileSync(resolve(dir, name), 'utf8'))

  it.each(['program', 'course', 'empty'])(
    'parses the %s response without losing fields',
    async (name) => {
      const body = fixture(`catalog-offers-${name}-response.json`)
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(json(body))
      const result = await loadCatalogOffers('ПРГ-0160', { signal: new AbortController().signal })
      expect(result).toEqual(body)
    },
  )
})
