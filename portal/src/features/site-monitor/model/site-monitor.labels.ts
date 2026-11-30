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
/** «8 стр.» on the phone card */
export const pagesShortLabel = (count: number): string => `${formatNumber(count)} стр.`

export const BACK_LABEL = 'Назад'
/** back bar of the full-screen card: «Изменённые · 1 из 246»; no position when the card is not among the loaded ones */
export const mobileCardBarLabel = (position: number | null, total: number): string =>
  position === null ? 'Изменённые' : `Изменённые · ${formatNumber(position)} из ${formatNumber(total)}`

export const EXPAND_SHORT_LABEL = 'Что изменилось'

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

export const removedImagesLabel = (count: number): string => `убрано ${imagesLabel(count)}`
export const addedImagesLabel = (count: number): string => `добавлено ${imagesLabel(count)}`
/** «Показать остальное: ещё 3 изображения» */
export const showRestImagesLabel = (count: number): string => `Показать остальное: ещё ${imagesLabel(count)}`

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
  images: 'ИЗОБРАЖЕНИЯ',
  shots: 'СНИМКИ БЛОКА'
} as const

export const META_COLUMNS = { field: 'ПОЛЕ', old: 'БЫЛО', new: 'СТАЛО' } as const
export const SHOT_CAPTIONS = { old: 'Было', new: 'Стало' } as const
export const SHOTS_HINT = 'Снимок открывается в полном размере по клику.'
export const LINK_REMOVED_PREFIX = 'Ссылка убрана: '
export const LINK_ADDED_PREFIX = 'Ссылка добавлена: '
export const LINK_NO_ADDRESS_LABEL = 'без адреса'
export const LINK_HOME_LABEL = 'главная страница'
export const quoteLinkText = (text: string): string => `«${text}»`
/** `/`, `https://synergy.ru` and `https://synergy.ru/`, optionally followed by `?…` or `#…`. */
export const isHomeHref = (href: string): boolean => /^(?:\/|https?:\/\/synergy\.ru\/?)(?:[?#].*)?$/.test(href)

export const showMorePagesLabel = (count: number): string => `Показать ещё ${pagesLabel(count)}`
export const hidePagesLabel = 'Свернуть'
export const OPEN_PAGE_LABEL = 'Открыть на synergy.ru'
export const PAGE_SEARCH_PLACEHOLDER = 'Поиск по названию и адресу'
export const REASON_ALL_LABEL = 'все'
export const REASON_FILTER_LABEL = 'Причина'
export const ADDED_EMPTY_TITLE = 'Новых страниц нет'
export const REMOVED_EMPTY_TITLE = 'Удалённых страниц нет'
export const ADDED_CAPTION = 'Адреса, которых не было в предыдущем снимке. Сгруппированы по разделу сайта.'
export const REMOVED_CAPTION =
  'Название — из предыдущего снимка. Страница, которая не скачалась из-за сбоя, сюда не попадает: она в «Надёжности».'

export const filterSectionLabel = (section: string): string => `Раздел: ${section}`
export const filterTagLabel = (tag: string): string => `Метка: ${tag}`
export const FILTER_SUBSTANTIVE_LABEL = 'Только содержательные'
export const filterSearchLabel = (q: string): string => `Поиск: «${q}»`
export const filterReasonLabel = (reason: string): string => `Причина: ${removalReasonLabel(reason)}`

export function formatPercent(value: number): string {
  return `${value.toLocaleString('ru-RU', { maximumFractionDigits: 1 })}%`
}

export const RELIABILITY_CAPTION =
  'Что могло исказить сравнение: страницы, которые не скачались или выглядят неполными, отфильтрованные общие элементы и источник описаний.'
export const NO_PAGES_LABEL = 'Таких страниц нет'
export const NOT_DOWNLOADED_TITLE = 'Страницы, которые не удалось скачать'
export const NOT_DOWNLOADED_HINT = 'Есть в sitemap, но загрузить не получилось. Они не считаются удалёнными, а их изменения не проверялись.'
export const DOUBTFUL_TITLE = 'Страницы под сомнением'
export const DOUBTFUL_HINT =
  'Страница скачалась, но выглядит неполной. Её изменения не показаны в «Изменённых», чтобы не принять сбой загрузки за правку сайта.'
export const SHARED_TITLE = 'Общие элементы страниц'
export const sharedBody = (appeared: number, disappeared: number): string =>
  `Отфильтровано изменений общих элементов (лента новостей, виджеты, счётчики): ${formatNumber(appeared + disappeared)} — появилось ${formatNumber(appeared)}, исчезло ${formatNumber(disappeared)}. Такие элементы сравниваются отдельно и в карточки не попадают.`
export const ignoredHint = (count: number): string =>
  `Ещё ${formatNumber(count)} ${pluralRu(count, ['изменение отброшено', 'изменения отброшено', 'изменений отброшено'])} правилами игнорирования (content_rules.json).`
export const STAT_LABELS = {
  notDownloaded: { label: 'не скачалась', note: 'не считается удалённой, не проверялась' },
  doubtful: { label: 'под сомнением', note: 'изменения скрыты из «Изменённых»' },
  shared: { label: 'изменений общих элементов', note: 'лента новостей, виджеты: отфильтрованы' },
  ignored: { label: 'отброшено правилами', note: 'content_rules.json' },
  model: { label: 'описаний написано моделью' }
} as const
export const descriptionsNote = (model: number, total: number, template: number): string =>
  `${formatNumber(model)} из ${formatNumber(total)}, ${formatNumber(template)} по шаблону`

export const REPORT_NOT_FOUND_NO_DATE_TITLE = 'Отчёт не найден'
export const reportNotReadyTitle = (day: string): string => `Отчёт за ${day} ещё не сформирован`
export const REPORT_NOT_READY_HINT = 'Прогон этого дня ещё идёт или остановился до шага «Отчёт». Сравнение появится, когда шаг выполнится.'
export const REPORT_BAD_DATE_HINT = 'В адресе указана неверная дата. Откройте последний отчёт или выберите день в календаре.'

export const MOBILE_SEARCH_PLACEHOLDER = 'Поиск'
export const MOBILE_FILTERS_TITLE = 'Фильтры'
export const MOBILE_FILTERS_RESET = 'Сбросить'
export const MOBILE_TAGS_HEADING = 'Метки'
export const MOBILE_SECTION_HEADING = 'Раздел сайта'
export const MOBILE_APPLY_LABEL = 'Показать'
export const mobileFiltersButtonLabel = (count: number): string => (count > 0 ? `Фильтры · ${formatNumber(count)}` : 'Фильтры')
export const mobileApplyCardsLabel = (count: number): string => `Показать ${cardsLabel(count)}`
