import { describe, expect, it } from 'vitest'
import addedJson from '@/test/contract/site-monitor-pages-added-response.json'
import cardJson from '@/test/contract/site-monitor-card-responses.json'
import cardsJson from '@/test/contract/site-monitor-cards-response.json'
import overviewJson from '@/test/contract/site-monitor-overview-response.json'
import reliabilityJson from '@/test/contract/site-monitor-reliability-response.json'
import removedJson from '@/test/contract/site-monitor-pages-removed-response.json'
import runsJson from '@/test/contract/site-monitor-runs-response.json'
import {
  addedPagesResponseSchema,
  blockShotSchema,
  cardsPageSchema,
  changeCardSchema,
  reliabilityReportSchema,
  removedPagesResponseSchema,
  reportOverviewSchema,
  runsPageSchema
} from './site-monitor.schema'
import { changeCardFixture, runsPageFixture } from './site-monitor.fixtures'

describe('site-monitor.schema contract fixtures', () => {
  it('parses every contract fixture', () => {
    expect(runsPageSchema.parse(runsJson).items).toHaveLength(1)
    expect(reportOverviewSchema.parse(overviewJson).tabs.added).toBe(2)
    expect(cardsPageSchema.parse(cardsJson).items).toHaveLength(3)
    expect(addedPagesResponseSchema.parse(addedJson).items).toHaveLength(2)
    expect(removedPagesResponseSchema.parse(removedJson).reasons[0]?.reason).toBe('http_404')
    expect(reliabilityReportSchema.parse(reliabilityJson).sharedFiltered.pagesTotal).toBe(40)
  })

  it('parses every card of the card fixture', () => {
    const cards = (cardJson as unknown[]).map((c) => changeCardSchema.parse(c))
    expect(cards).toHaveLength(3)
    expect(cards[0]?.blocks[0]?.shots.new).toEqual({ url: '/site-monitor/shots/token-changed-0-new', expiresAt: '2026-11-26T13:00:00.000Z' })
  })

  it('accepts all three shot forms', () => {
    expect(blockShotSchema.parse({ url: '/x', expiresAt: '2026-11-26T13:00:00.000Z' })).toHaveProperty('url')
    expect(blockShotSchema.parse({ unavailable: 'expired' })).toEqual({ unavailable: 'expired' })
    expect(blockShotSchema.parse(null)).toBeNull()
    expect(blockShotSchema.safeParse({ foo: 1 }).success).toBe(false)
  })

  it('rejects a response with a missing field', () => {
    expect(runsPageSchema.safeParse({ items: [{ date: '2026-11-26' }], nextBefore: null }).success).toBe(false)
    expect(cardsPageSchema.safeParse({ items: [] }).success).toBe(false)
  })

  it('fixture factories produce schema-valid data with overrides', () => {
    expect(runsPageSchema.safeParse(runsPageFixture()).success).toBe(true)
    const card = changeCardFixture({ title: 'Другая' })
    expect(card.title).toBe('Другая')
    expect(changeCardSchema.safeParse(card).success).toBe(true)
  })
})

describe('backend nullable fields and link objects', () => {
  it('accepts null heading/label/lines and {text, href} removed/added links', () => {
    const card = changeCardFixture()
    const block = { ...card.blocks[0]!, heading: null, label: null, lines: null, links: { pairs: [], removed: [{ text: 'Заявка', href: '/old' }], added: [] } }
    expect(changeCardSchema.safeParse({ ...card, blocks: [block] }).success).toBe(true)
  })

  it('accepts null titles and result for pages', () => {
    expect(
      reliabilityReportSchema.safeParse({
        notDownloaded: [{ url: 'https://a', title: null, result: null, httpStatus: 500 }],
        doubtful: [{ url: 'https://b', title: null, reasons: [] }],
        sharedFiltered: { appeared: 0, disappeared: 0, pagesTotal: 0 },
        ignoredByRules: 0,
        descriptions: { model: 0, template: 0, none: 0 }
      }).success
    ).toBe(true)
    expect(addedPagesResponseSchema.safeParse({ items: [{ url: 'u', title: null, section: '/', lastmod: null, preview: null }], sections: [] }).success).toBe(true)
    expect(removedPagesResponseSchema.safeParse({ items: [{ url: 'u', title: null, section: '/', reason: 'r' }], sections: [], reasons: [] }).success).toBe(true)
  })
})
