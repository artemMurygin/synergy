import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSessionStore } from '@/features/auth'
import { ApiError } from '@/lib/errors'
import { json, stubFetch } from '@/test/helpers'
import cardJson from '@/test/contract/site-monitor-card-responses.json'
import cardsJson from '@/test/contract/site-monitor-cards-response.json'
import overviewJson from '@/test/contract/site-monitor-overview-response.json'
import runsJson from '@/test/contract/site-monitor-runs-response.json'
import addedJson from '@/test/contract/site-monitor-pages-added-response.json'
import removedJson from '@/test/contract/site-monitor-pages-removed-response.json'
import reliabilityJson from '@/test/contract/site-monitor-reliability-response.json'
import {
  getCard,
  getCards,
  getPagesAdded,
  getPagesRemoved,
  getReliability,
  getReport,
  getRuns
} from './site-monitor.api'
import { SITE_MONITOR_CARD_NOT_FOUND, SITE_MONITOR_FORBIDDEN, SITE_MONITOR_RUN_NOT_FOUND } from './site-monitor.errors'

beforeEach(() => {
  useSessionStore.setState(useSessionStore.getInitialState())
  useSessionStore.getState().signIn('tok', { id: 'u1', login: 'ivan', mustChangePassword: false, roles: [], fullName: 'ivan', lastName: null, firstName: null, middleName: null, position: null, department: null })
})
afterEach(() => vi.unstubAllGlobals())

const query = (search: string | undefined) => new URLSearchParams(search)

describe('site-monitor.api requests', () => {
  it('getRuns sends limit and before, omits empty ones', async () => {
    const { calls } = stubFetch(() => json(runsJson))
    const page = await getRuns({ limit: 30, before: '2026-11-20' })
    expect(calls[0]).toMatchObject({ method: 'GET', path: '/site-monitor/runs' })
    expect(query(calls[0]?.search).get('limit')).toBe('30')
    expect(query(calls[0]?.search).get('before')).toBe('2026-11-20')
    expect(page.items[0]?.date).toBe('2026-11-26')
    await getRuns({})
    expect(calls[1]?.search).toBe('')
  })

  it('getReport asks /runs/:date, including latest', async () => {
    const { calls } = stubFetch(() => json(overviewJson))
    await getReport('latest')
    await getReport('2026-11-26')
    expect(calls.map((c) => c.path)).toEqual(['/site-monitor/runs/latest', '/site-monitor/runs/2026-11-26'])
  })

  it('getCards repeats tags and drops empty filters', async () => {
    const { calls } = stubFetch(() => json(cardsJson))
    await getCards('2026-11-26', { tags: ['новый контент', 'изменён текст'], substantive: true, section: '/about', q: 'цена', page: 2, pageSize: 50 })
    const q = query(calls[0]?.search)
    expect(calls[0]?.path).toBe('/site-monitor/runs/2026-11-26/cards')
    expect(q.getAll('tags')).toEqual(['новый контент', 'изменён текст'])
    expect(q.get('substantive')).toBe('true')
    expect(q.get('section')).toBe('/about')
    expect(q.get('q')).toBe('цена')
    expect(q.get('page')).toBe('2')
    expect(q.get('pageSize')).toBe('50')
    await getCards('2026-11-26', { tags: [], substantive: false, section: null, q: '', page: 1 })
    const empty = query(calls[1]?.search)
    expect([...empty.keys()].sort()).toEqual(['page'])
  })

  it('getCard asks /cards/:cardId and parses the card', async () => {
    const { calls } = stubFetch(() => json((cardJson as unknown[])[0]))
    const card = await getCard('2026-11-26', 'abc')
    expect(calls[0]?.path).toBe('/site-monitor/runs/2026-11-26/cards/abc')
    expect(card.blocks[0]?.kind).toBe('changed')
  })

  it('getPagesAdded / getPagesRemoved / getReliability use their paths and filters', async () => {
    const { calls } = stubFetch((call) =>
      json(call.path.endsWith('pages-added') ? addedJson : call.path.endsWith('pages-removed') ? removedJson : reliabilityJson)
    )
    await getPagesAdded('2026-11-26', { section: '/news', q: '' })
    await getPagesRemoved('2026-11-26', { section: null, q: 'ab', reason: 'http_404' })
    await getReliability('2026-11-26')
    expect(calls[0]?.path).toBe('/site-monitor/runs/2026-11-26/pages-added')
    expect([...query(calls[0]?.search).keys()]).toEqual(['section'])
    expect(calls[1]?.path).toBe('/site-monitor/runs/2026-11-26/pages-removed')
    expect(query(calls[1]?.search).get('reason')).toBe('http_404')
    expect(query(calls[1]?.search).get('q')).toBe('ab')
    expect(query(calls[1]?.search).has('section')).toBe(false)
    expect(calls[2]?.path).toBe('/site-monitor/runs/2026-11-26/reliability')
  })

  it('rejects an answer that does not match the schema', async () => {
    stubFetch(() => json({ items: 'nope' }))
    await expect(getRuns({})).rejects.toBeInstanceOf(ApiError)
  })
})

describe('site-monitor.api errors', () => {
  it('maps 404 on a run to SITE_MONITOR_RUN_NOT_FOUND', async () => {
    stubFetch(() => json({ message: 'нет' }, 404))
    await expect(getReport('2026-01-01')).rejects.toMatchObject({ kind: 'not_found', status: 404, code: SITE_MONITOR_RUN_NOT_FOUND })
  })

  it('maps 404 on a card to SITE_MONITOR_CARD_NOT_FOUND', async () => {
    stubFetch(() => json({ message: 'нет' }, 404))
    await expect(getCard('2026-11-26', 'zz')).rejects.toMatchObject({ code: SITE_MONITOR_CARD_NOT_FOUND })
  })

  it('keeps the backend code when it is present', async () => {
    stubFetch(() => json({ message: 'нет', code: SITE_MONITOR_RUN_NOT_FOUND }, 404))
    await expect(getCard('2026-11-26', 'zz')).rejects.toMatchObject({ code: SITE_MONITOR_RUN_NOT_FOUND })
  })

  it('maps 403 to SITE_MONITOR_FORBIDDEN on every call', async () => {
    stubFetch(() => json({ message: 'нет прав' }, 403))
    await expect(getRuns({})).rejects.toMatchObject({ kind: 'forbidden', code: SITE_MONITOR_FORBIDDEN })
    await expect(getReliability('2026-11-26')).rejects.toMatchObject({ code: SITE_MONITOR_FORBIDDEN })
  })

  it('leaves other errors untouched', async () => {
    stubFetch(() => json({ message: 'boom' }, 500))
    await expect(getRuns({})).rejects.toMatchObject({ kind: 'unexpected', status: 500, code: null })
  })
})
