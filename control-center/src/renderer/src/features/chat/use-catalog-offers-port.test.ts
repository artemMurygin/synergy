import { CatalogOffersError } from '@synergy/ui-kit'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useCatalogOffersPort } from './use-catalog-offers-port'

const fetchMock = vi.fn()

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.unstubAllGlobals()
})

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

const programBody = {
  sourceId: 'ПРГ-0160',
  kind: 'program',
  title: 'Предпринимательство',
  priceRange: { min: 180000, max: 460000, period: 'first_year' },
  offers: [
    {
      studyFormat: 'ПКО — программа классического обучения',
      admissionBase: '11 кл.',
      tariff: null,
      duration: '4 г',
      hours: null,
      notes: null,
      prices: [
        { kind: 'standard', firstYear: 460000, nextYears: 425000 },
        { kind: 'guarantee', firstYear: 500000, nextYears: null }
      ]
    }
  ],
  documents: [{ kind: 'curriculum', title: 'Учебный план', note: null, url: 'https://example.com/plan.pdf' }]
}

const courseBody = {
  sourceId: 'КРС-0143',
  kind: 'course',
  title: 'Excel',
  priceRange: { min: 1000, max: 2000, period: 'course' },
  offers: [
    {
      studyFormat: null,
      tariff: 'Базовый',
      hours: 72,
      duration: '2 мес',
      notes: null,
      prices: [{ kind: 'full', amount: 2000 }]
    }
  ],
  documents: []
}

function port() {
  return renderHook(() => useCatalogOffersPort()).result.current
}
const signal = () => new AbortController().signal

describe('useCatalogOffersPort', () => {
  it('requests the offers of the record with the encoded id', async () => {
    fetchMock.mockResolvedValue(json(200, programBody))
    const result = await port().load('ПРГ-0160', { signal: signal() })
    const [url] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe(`cc-api://backend/catalog/records/${encodeURIComponent('ПРГ-0160')}/offers`)
    expect(result.kind).toBe('program')
    expect(result.offers).toHaveLength(1)
    expect(result.priceRange).toEqual({ min: 180000, max: 460000, period: 'first_year' })
  })

  it('encodes characters that would change the address', async () => {
    fetchMock.mockResolvedValue(json(200, programBody))
    await port().load('a/b?c', { signal: signal() })
    const [url] = fetchMock.mock.calls[0] as [string]
    expect(url).toBe('cc-api://backend/catalog/records/a%2Fb%3Fc/offers')
  })

  it('passes the abort signal to the request', async () => {
    fetchMock.mockResolvedValue(json(200, courseBody))
    const controller = new AbortController()
    await port().load('КРС-0143', { signal: controller.signal })
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(init.signal).toBe(controller.signal)
  })

  it('parses a course and a record without prices', async () => {
    fetchMock.mockResolvedValueOnce(json(200, courseBody))
    expect((await port().load('КРС-0143', { signal: signal() })).kind).toBe('course')
    fetchMock.mockResolvedValueOnce(json(200, { ...courseBody, priceRange: null, offers: [], documents: [] }))
    const empty = await port().load('КРС-0143', { signal: signal() })
    expect(empty.priceRange).toBeNull()
    expect(empty.offers).toEqual([])
  })

  it.each([
    [400, 'CATALOG_ID_INVALID'],
    [404, 'CATALOG_RECORD_NOT_FOUND']
  ])('maps %s %s to CatalogOffersError with the status and the code', async (status, code) => {
    fetchMock.mockResolvedValue(json(status, { code, message: 'm' }))
    await expect(port().load('ПРГ-0160', { signal: signal() })).rejects.toMatchObject({
      name: 'CatalogOffersError',
      status,
      code
    })
  })

  it('maps an error without a body to CatalogOffersError with the status', async () => {
    fetchMock.mockResolvedValue(new Response('boom', { status: 500 }))
    const error = await port()
      .load('ПРГ-0160', { signal: signal() })
      .catch((e: unknown) => e)
    expect(error).toBeInstanceOf(CatalogOffersError)
    expect(error).toMatchObject({ status: 500 })
  })

  it('rejects a response of a wrong shape', async () => {
    fetchMock.mockResolvedValue(json(200, { ...programBody, offers: 'x' }))
    await expect(port().load('ПРГ-0160', { signal: signal() })).rejects.toBeInstanceOf(CatalogOffersError)
  })

  it('rejects a document with a link that is not http or https', async () => {
    fetchMock.mockResolvedValue(
      json(200, { ...programBody, documents: [{ kind: 'curriculum', title: 'x', note: null, url: 'javascript:alert(1)' }] })
    )
    await expect(port().load('ПРГ-0160', { signal: signal() })).rejects.toBeInstanceOf(CatalogOffersError)
  })

  it('turns a network failure into CatalogOffersError', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
    await expect(port().load('ПРГ-0160', { signal: signal() })).rejects.toBeInstanceOf(CatalogOffersError)
  })

  it('lets a cancelled request end as AbortError', async () => {
    const controller = new AbortController()
    fetchMock.mockImplementation(() => {
      controller.abort()
      return Promise.reject(new DOMException('Aborted', 'AbortError'))
    })
    await expect(port().load('ПРГ-0160', { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('returns a stable port', () => {
    expect(port()).toBe(port())
  })
})

// Contract with the backend: fixtures are written by the controller test (backend, UPDATE_CONTRACT=1)
describe('contract fixtures of GET /catalog/records/:id/offers', () => {
  const dir = resolve(__dirname, '../../../../../../ui-kit/src/chat/spec/offers/contract')
  const fixture = (name: string): unknown => JSON.parse(readFileSync(resolve(dir, name), 'utf8'))

  it.each(['program', 'course', 'empty'])('parses the %s response without losing fields', async (name) => {
    const body = fixture(`catalog-offers-${name}-response.json`)
    fetchMock.mockResolvedValue(json(200, body))
    const result = await port().load('ПРГ-0160', { signal: signal() })
    expect(result).toEqual(body)
  })
})
