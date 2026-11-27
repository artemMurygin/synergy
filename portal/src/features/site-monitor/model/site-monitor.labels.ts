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

export const blocksLabel = (count: number): string => counted(count, ['блок', 'блока', 'блоков'])

export const NO_SUMMARY_LABEL = 'Описание не сформировано'
export const COLLAPSE_LABEL = 'Свернуть'

export const expandLabel = (changes: number): string => `Что изменилось · ${changesLabel(changes)}`

const SUMMARY_SOURCES: Record<string, string> = { model: 'модель', template: 'шаблон', none: 'нет' }
export const summarySourceLabel = (source: string): string => `описание: ${SUMMARY_SOURCES[source] ?? source}`

export const shotsCountLabel = (count: number): string => (count > 0 ? `снимок: ${blocksLabel(count)}` : 'снимков нет')

/** «Показано 246 из 309 карточек» */
export const shownCardsLabel = (shown: number, all: number): string =>
  `Показано ${formatNumber(shown)} из ${cardsLabel(all)}`

export const showMoreCardsLabel = (count: number): string => `Показать ещё ${cardsLabel(count)}`

/** «24 ноября» from a `YYYY-MM-DD` date, without the year. */
export function formatReportDayMonth(date: string): string {
  return formatReportDate(date).replace(/\s+\d{4}$/, '')
}

export const pagesCheckedLabel = (count: number): string =>
  `${formatNumber(count)} ${pluralRu(count, ['страница проверена', 'страницы проверено', 'страниц проверено'])}`

export const linesLabel = (count: number): string => counted(count, ['строка', 'строки', 'строк'])
export const linksLabel = (count: number): string => counted(count, ['ссылка', 'ссылки', 'ссылок'])
export const imagesLabel = (count: number): string => counted(count, ['изображение', 'изображения', 'изображений'])

export const BLOCK_KIND_LABELS = { changed: 'изменён', added: 'добавлен', removed: 'удалён' } as const

/** «Показать остальное: ещё 18 строк» */
export const showRestLabel = (count: number): string => `Показать остальное: ещё ${linesLabel(count)}`
export const hideRestLabel = 'Свернуть'

export const CARD_NOT_FOUND_LABEL = 'Карточка не найдена'
export const CARD_ERROR_LABEL = 'Не удалось загрузить карточку'
export const CARD_LOADING_LABEL = 'Загрузка карточки…'

export const SECTION_TITLES = {
  pages: 'СТРАНИЦЫ КАРТОЧКИ',
  meta: 'МЕТА-ТЕГИ СТРАНИЦЫ',
  blocks: 'ИЗМЕНЁННЫЕ БЛОКИ',
  outside: 'ИЗМЕНЕНИЯ ВНЕ БЛОКОВ',
  links: 'ССЫЛКИ',
  shots: 'СНИМКИ БЛОКА'
} as const

export const META_COLUMNS = { field: 'ПОЛЕ', old: 'БЫЛО', new: 'СТАЛО' } as const
export const SHOT_CAPTIONS = { old: 'Было', new: 'Стало' } as const
export const SHOTS_HINT = 'Снимок открывается в полном размере по клику.'
export const LINK_REMOVED_PREFIX = 'Ссылка убрана: '
export const LINK_ADDED_PREFIX = 'Ссылка добавлена: '
