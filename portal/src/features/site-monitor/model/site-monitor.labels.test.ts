import { describe, expect, it } from 'vitest'
import {
  SUBSTANTIVE_TAGS,
  TAG_ORDER,
  changesLabel,
  formatNumber,
  formatReportDate,
  notDownloadedResultLabel,
  pagesLabel,
  pluralRu,
  removalReasonLabel,
  shotUnavailableLabel,
  sortTags
} from './site-monitor.labels'

describe('site-monitor.labels tags', () => {
  it('has five tags in a fixed order', () => {
    expect(TAG_ORDER).toEqual(['новый контент', 'удалён контент', 'изменён текст', 'исправление ссылок', 'техническое'])
  })

  it('substantive tags are the first three', () => {
    expect(SUBSTANTIVE_TAGS).toEqual(['новый контент', 'удалён контент', 'изменён текст'])
  })

  it('sortTags orders by the fixed order and puts unknown tags last', () => {
    expect(sortTags(['техническое', 'x', 'новый контент'])).toEqual(['новый контент', 'техническое', 'x'])
  })
})

describe('site-monitor.labels reasons', () => {
  it('names removal reasons', () => {
    expect(removalReasonLabel('removed_from_sitemap')).toBe('убрана из sitemap')
    expect(removalReasonLabel('http_404')).toBe('отвечает 404')
    expect(removalReasonLabel('http_410')).toBe('отвечает 410')
    expect(removalReasonLabel('absent_in_new_snapshot')).toBe('нет в новом снимке')
  })

  it('falls back to the raw code for an unknown removal reason', () => {
    expect(removalReasonLabel('weird')).toBe('weird')
  })

  it('names shot unavailability reasons', () => {
    expect(shotUnavailableLabel('expired')).toBe('удалён по сроку хранения (90 дней)')
    expect(shotUnavailableLabel('block_mismatch')).toBe('блок на сохранённой странице не совпал с найденным изменением')
    expect(shotUnavailableLabel('block_not_found')).toBe('блок на сохранённой странице не совпал с найденным изменением')
    expect(shotUnavailableLabel('no_old_html')).toBe('сохранённая страница недоступна')
    expect(shotUnavailableLabel('no_new_html')).toBe('сохранённая страница недоступна')
    expect(shotUnavailableLabel('render_error')).toBe('не удалось отрисовать блок')
    expect(shotUnavailableLabel('not_uploaded')).toBe('снимок не загружен')
  })

  it('falls back to a generic text for an unknown shot reason', () => {
    expect(shotUnavailableLabel('???')).toBe('снимок недоступен')
  })

  it('shows an HTTP code or "сервер недоступен" for a page that was not downloaded', () => {
    expect(notDownloadedResultLabel(503)).toBe('код HTTP 503')
    expect(notDownloadedResultLabel(null)).toBe('сервер недоступен')
  })
})

describe('site-monitor.labels formats', () => {
  it('formats the report date in Russian', () => {
    expect(formatReportDate('2026-11-26')).toBe('26 ноября 2026')
    expect(formatReportDate('2026-03-01')).toBe('1 марта 2026')
  })

  it('formats numbers with ru-RU grouping', () => {
    expect(formatNumber(13346).replace(/\s/g, ' ')).toBe('13 346')
    expect(formatNumber(5)).toBe('5')
  })

  it('declines nouns', () => {
    const forms = ['изменение', 'изменения', 'изменений'] as const
    expect(pluralRu(1, forms)).toBe('изменение')
    expect(pluralRu(2, forms)).toBe('изменения')
    expect(pluralRu(5, forms)).toBe('изменений')
    expect(pluralRu(11, forms)).toBe('изменений')
    expect(pluralRu(21, forms)).toBe('изменение')
    expect(pluralRu(0, forms)).toBe('изменений')
  })

  it('builds counted labels', () => {
    expect(changesLabel(1)).toBe('1 изменение')
    expect(changesLabel(2)).toBe('2 изменения')
    expect(changesLabel(31)).toBe('31 изменение')
    expect(changesLabel(12)).toBe('12 изменений')
    expect(pagesLabel(1)).toBe('1 страница')
    expect(pagesLabel(3)).toBe('3 страницы')
    expect(pagesLabel(1000).replace(/\s/g, ' ')).toBe('1 000 страниц')
  })
})

describe('card labels', () => {
  it('builds card texts', async () => {
    const l = await import('./site-monitor.labels')
    expect(l.expandLabel(2)).toBe('Что изменилось · 2 изменения')
    expect(l.summarySourceLabel('template')).toBe('описание: шаблон')
    expect(l.summarySourceLabel('none')).toBe('описание: нет')
    expect(l.shotsCountLabel(0)).toBe('снимков нет')
    expect(l.shotsCountLabel(1)).toBe('снимок: 1 блок')
    expect(l.shotsCountLabel(3)).toBe('снимок: 3 блока')
    expect(l.shownCardsLabel(5, 12)).toBe('Показано 5 из 12 карточек')
    expect(l.showMoreCardsLabel(50)).toBe('Показать ещё 50 карточек')
  })
})
