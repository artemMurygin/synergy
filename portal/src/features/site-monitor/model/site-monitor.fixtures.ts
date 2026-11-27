import type {
  AddedPagesResponse,
  CardListItem,
  CardsPage,
  ChangeCard,
  ReliabilityReport,
  RemovedPagesResponse,
  ReportOverview,
  RunsPage
} from './site-monitor.schema'

export function runsPageFixture(overrides: Partial<RunsPage> = {}): RunsPage {
  return {
    items: [
      {
        date: '2026-11-26',
        oldDate: '2026-11-24',
        pagesChecked: 13346,
        added: 2,
        removed: 1,
        changed: 4,
        cards: 3,
        reliabilityIssues: 2,
        publishedAt: '2026-11-26T12:00:00.000Z'
      }
    ],
    nextBefore: null,
    ...overrides
  }
}

export function reportOverviewFixture(overrides: Partial<ReportOverview> = {}): ReportOverview {
  return {
    runId: '00000000-0000-4000-8000-000000000001',
    date: '2026-11-26',
    oldDate: '2026-11-24',
    pagesChecked: 13346,
    publishedAt: '2026-11-26T12:00:00.000Z',
    tabs: { changed: { pages: 4, cards: 3 }, added: 2, removed: 1, reliability: 2 },
    tags: [
      { tag: 'новый контент', cards: 1 },
      { tag: 'удалён контент', cards: 0 },
      { tag: 'изменён текст', cards: 1 },
      { tag: 'исправление ссылок', cards: 0 },
      { tag: 'техническое', cards: 1 }
    ],
    sections: [
      { section: '/', changedCards: 1, added: 0, removed: 0 },
      { section: '/about/price', changedCards: 1, added: 0, removed: 0 }
    ],
    descriptions: { model: 1, template: 1, none: 1 },
    ...overrides
  }
}

export function cardListItemFixture(overrides: Partial<CardListItem> = {}): CardListItem {
  return {
    id: 'card-1',
    title: 'Стоимость обучения',
    url: 'https://synergy.ru/about/price/',
    pagesCount: 1,
    section: '/about/price',
    tag: 'изменён текст',
    summary: 'Цена выросла',
    summarySource: 'model',
    changesCount: 1,
    shotsCount: 0,
    ...overrides
  }
}

export function cardsPageFixture(overrides: Partial<CardsPage> = {}): CardsPage {
  return { items: [cardListItemFixture()], total: 1, totalAll: 1, page: 1, pageSize: 50, ...overrides }
}

export function changeCardFixture(overrides: Partial<ChangeCard> = {}): ChangeCard {
  return {
    ...cardListItemFixture(),
    pages: [{ url: 'https://synergy.ru/about/price/', title: 'Стоимость' }],
    meta: [{ field: 'title', old: 'Цены', new: 'Стоимость' }],
    outside: null,
    blocks: [
      {
        key: 'changed:0',
        kind: 'changed',
        title: 'Блок цен',
        heading: 'Цены 2026',
        label: 'Таблица',
        text: { removedLines: ['Было 100 000'], addedLines: ['Стало 120 000'], removedTotal: 1, addedTotal: 1 },
        lines: 2,
        preview: null,
        links: null,
        images: null,
        shots: { old: null, new: { url: '/site-monitor/shots/token-new', expiresAt: '2026-11-26T13:00:00.000Z' } }
      }
    ],
    ...overrides
  }
}

export function addedPagesFixture(overrides: Partial<AddedPagesResponse> = {}): AddedPagesResponse {
  return {
    items: [{ url: 'https://synergy.ru/programs/new', title: 'Новая программа', section: '/programs/new', lastmod: null, preview: null }],
    sections: [{ section: '/programs/new', count: 1 }],
    ...overrides
  }
}

export function removedPagesFixture(overrides: Partial<RemovedPagesResponse> = {}): RemovedPagesResponse {
  return {
    items: [{ url: 'https://synergy.ru/old-page', title: 'Старая', section: '/old-page', reason: 'http_404' }],
    sections: [{ section: '/old-page', count: 1 }],
    reasons: [{ reason: 'http_404', count: 1 }],
    ...overrides
  }
}

export function reliabilityFixture(overrides: Partial<ReliabilityReport> = {}): ReliabilityReport {
  return {
    notDownloaded: [{ url: 'https://synergy.ru/x', title: 'X', result: 'unreachable', httpStatus: null }],
    doubtful: [],
    sharedFiltered: { appeared: 0, disappeared: 0, pagesTotal: 0 },
    ignoredByRules: 0,
    descriptions: { model: 0, template: 0, none: 0 },
    ...overrides
  }
}
