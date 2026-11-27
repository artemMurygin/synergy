/** All texts, formats and declensions of the site-monitor screens live here (design D8). */

export const TAG_ORDER = ['новый контент', 'удалён контент', 'изменён текст', 'исправление ссылок', 'техническое'] as const

/** The "substantive" tags: changes that matter for content, as opposed to link fixes and technical noise. */
export const SUBSTANTIVE_TAGS = ['новый контент', 'удалён контент', 'изменён текст'] as const

export function sortTags<T extends string>(tags: readonly T[]): T[] {
  const rank = (tag: string): number => {
    const index = (TAG_ORDER as readonly string[]).indexOf(tag)
    return index === -1 ? TAG_ORDER.length : index
  }
  return [...tags].sort((a, b) => rank(a) - rank(b))
}

const REMOVAL_REASONS: Record<string, string> = {
  removed_from_sitemap: 'убрана из sitemap',
  http_404: 'отвечает 404',
  http_410: 'отвечает 410',
  absent_in_new_snapshot: 'нет в новом снимке'
}

export function removalReasonLabel(reason: string): string {
  return REMOVAL_REASONS[reason] ?? reason
}

const BLOCK_MISMATCH = 'блок на сохранённой странице не совпал с найденным изменением'
const NO_HTML = 'сохранённая страница недоступна'

const SHOT_UNAVAILABLE: Record<string, string> = {
  expired: 'удалён по сроку хранения (90 дней)',
  block_mismatch: BLOCK_MISMATCH,
  block_not_found: BLOCK_MISMATCH,
  no_old_html: NO_HTML,
  no_new_html: NO_HTML,
  render_error: 'не удалось отрисовать блок',
  not_uploaded: 'снимок не загружен'
}

export function shotUnavailableLabel(reason: string): string {
  return SHOT_UNAVAILABLE[reason] ?? 'снимок недоступен'
}

/** The outcome of a page that was not downloaded: the HTTP code, or "сервер недоступен" when no answer came. */
export function notDownloadedResultLabel(httpStatus: number | null): string {
  return httpStatus === null ? 'сервер недоступен' : `код HTTP ${String(httpStatus)}`
}

/** «26 ноября 2026» from a `YYYY-MM-DD` report date, independent of the local time zone. */
export function formatReportDate(date: string): string {
  const [year = 0, month = 1, day = 1] = date.slice(0, 10).split('-').map(Number)
  const text = new Date(Date.UTC(year, month - 1, day)).toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
  })
  return text.replace(/\s*г\.$/, '')
}

export function formatNumber(value: number): string {
  return value.toLocaleString('ru-RU')
}

/** Picks the Russian noun form for a count: [1 изменение, 2 изменения, 5 изменений]. */
export function pluralRu(count: number, forms: readonly [string, string, string]): string {
  const n = Math.abs(count) % 100
  const last = n % 10
  if (n > 10 && n < 20) return forms[2]
  if (last === 1) return forms[0]
  if (last >= 2 && last <= 4) return forms[1]
  return forms[2]
}

function counted(count: number, forms: readonly [string, string, string]): string {
  return `${formatNumber(count)} ${pluralRu(count, forms)}`
}

export const changesLabel = (count: number): string => counted(count, ['изменение', 'изменения', 'изменений'])
export const pagesLabel = (count: number): string => counted(count, ['страница', 'страницы', 'страниц'])
export const cardsLabel = (count: number): string => counted(count, ['карточка', 'карточки', 'карточек'])
