# site-monitor-reports Specification

## Purpose

Хранение опубликованных отчётов монитора synergy.ru по дням и API чтения для портала: прогоны, шапка дня, изменённые страницы карточками «было / стало», новые и удалённые страницы, надёжность проверки, снимки блоков.

## Requirements

### Requirement: Доступ к отчётам
Все эндпоинты чтения (префикс `/site-monitor`, кроме `/site-monitor/ingest/*` и выдачи снимка по подписанной ссылке) SHALL требовать вход сотрудника и право `site_monitor.read`. Без входа ответ MUST быть 401, без права — 403. Право проверяется на каждый запрос: снятие роли действует сразу.

#### Scenario: Нет права
- **WHEN** сотрудник без `site_monitor.read` запрашивает `GET /site-monitor/runs`
- **THEN** ответ 403

#### Scenario: Право выдано ролью
- **WHEN** сотруднику назначили роль с `site_monitor.read`
- **THEN** следующий `GET /site-monitor/runs` отвечает 200 без нового входа

### Requirement: Список прогонов
`GET /site-monitor/runs?limit&before` SHALL возвращать опубликованные отчёты по убыванию даты: `{ items: [{ date, oldDate, pagesChecked, added, removed, changed, cards, reliabilityIssues, publishedAt }], nextBefore }`. `limit` — от 1 до 100, по умолчанию 30; `before` — дата `YYYY-MM-DD`, вернуть дни строго раньше неё. `reliabilityIssues` — сумма не скачанных и «под сомнением». Черновики и заменённые прогоны MUST NOT попадать в список. `nextBefore` равен дате последнего элемента, если есть более ранние дни, иначе `null`.

#### Scenario: Последние дни
- **WHEN** опубликованы отчёты за 20, 21, 24 и 26 ноября и запрос без параметров
- **THEN** `items` в порядке 26, 24, 21, 20, `nextBefore` = `null`

#### Scenario: Постранично
- **WHEN** запрос `limit=2`
- **THEN** `items` — 26 и 24, `nextBefore` = `2026-11-24`

### Requirement: Отчёт за день
`GET /site-monitor/runs/:date` SHALL возвращать шапку опубликованного отчёта: `date`, `oldDate`, `pagesChecked`, `publishedAt`; счётчики вкладок `tabs: { changed: { pages, cards }, added, removed, reliability }`; число карточек по меткам `tags: [{ tag, cards }]` (все пять меток, включая нулевые); разделы сайта с изменениями `sections: [{ section, changedCards, added, removed }]`; долю описаний `descriptions: { model, template, none }`. `:date` MAY быть `latest` — последний опубликованный день. Нет опубликованного отчёта за дату (или ни одного для `latest`) — ответ 404 `SITE_MONITOR_RUN_NOT_FOUND`. Неверный формат даты — 400.

`tabs.reliability` — число не скачанных плюс «под сомнением».

#### Scenario: Отчёт за 26 ноября
- **WHEN** запрошен `2026-11-26`
- **THEN** ответ содержит `pagesChecked` 13346, `oldDate` `2026-11-24`, `tabs.changed` = `{ pages: 446, cards: 309 }`, `tabs.added` 26, `tabs.removed` 0, `tabs.reliability` 7

#### Scenario: Последний день
- **WHEN** запрошен `latest`
- **THEN** ответ — отчёт за самую позднюю опубликованную дату

#### Scenario: Дня нет
- **WHEN** запрошен `2026-11-27`, отчёт за который не опубликован
- **THEN** ответ 404 `SITE_MONITOR_RUN_NOT_FOUND`

### Requirement: Список карточек изменённых страниц
`GET /site-monitor/runs/:date/cards` SHALL возвращать карточки отчёта с фильтрами и пагинацией: `{ items, total, page, pageSize, totalAll }`, где `totalAll` — карточек в отчёте без фильтров. Элемент: `id` (идентификатор карточки монитора), `title`, `url` первой страницы, `pagesCount`, `section`, `tag`, `summary`, `summarySource` (`model` | `template` | `none`), `changesCount`, `shotsCount`.

Фильтры (объединяются по И):
- `tags` — одна или несколько меток (повтор параметра); карточка проходит, если её метка входит в набор;
- `substantive=true` — только метки `новый контент`, `удалён контент`, `изменён текст`;
- `section` — путь раздела; проходит карточка, хотя бы одна страница которой лежит в этом разделе или глубже (по сегментам пути, `/about` не совпадает с `/about-us`);
- `q` — строка 2–200 символов; поиск без учёта регистра по названиям и адресам страниц карточки, описанию, заголовкам блоков и строкам «было / стало».

Порядок: сначала метки `новый контент`, `удалён контент`, `изменён текст`, затем `исправление ссылок`, затем `техническое`; внутри группы — порядок монитора (больше страниц, больше объём). `page` с 1, `pageSize` 1–100, по умолчанию 20. Неизвестная метка или неверный параметр — 400.

#### Scenario: Только содержательные
- **WHEN** запрос `substantive=true`
- **THEN** в ответе нет карточек с метками `исправление ссылок` и `техническое`

#### Scenario: Поиск по тексту блока
- **WHEN** запрос `q=дизайнер`
- **THEN** в ответе есть карточка, где «дизайнером» встречается только в строке «стало» блока

#### Scenario: Фильтр по разделу
- **WHEN** запрос `section=/about/education_articles`
- **THEN** все карточки ответа содержат хотя бы одну страницу внутри `/about/education_articles`

#### Scenario: Порядок
- **WHEN** запрос без фильтров
- **THEN** карточки с меткой `техническое` идут после всех остальных

### Requirement: Полная карточка «было / стало»
`GET /site-monitor/runs/:date/cards/:cardId` SHALL возвращать карточку целиком: поля элемента списка; `pages: [{ url, title }]` в порядке монитора; `meta: [{ field, old, new }]`; `blocks: [{ key, kind (changed | added | removed), title, heading, label, text: { removedLines, addedLines, removedTotal, addedTotal } | null, lines, preview, links: { removed, added, pairs } | null, images: { removed, added } | null | число, shots: { old, new } }]`; `outside` — изменения текста вне блоков или `null`. `links.pairs` — пары «текст: старый адрес → новый адрес» для ссылок с одинаковым текстом и разными адресами, остальные остаются в `removed` и `added`. Снимок стороны — `{ url, expiresAt }` с подписанной ссылкой, либо `{ unavailable }` с причиной (`no_old_html`, `no_new_html`, `block_mismatch`, `block_not_found`, `render_error`, `not_uploaded`, `expired`), либо `null`, если сторона не снимается (у добавленного блока нет «было», у удалённого — «стало»). Карточки нет в отчёте дня — 404 `SITE_MONITOR_CARD_NOT_FOUND`.

#### Scenario: Карточка с мета-тегами и блоком
- **WHEN** запрошена карточка страницы «Как стать дизайнером одежды…»
- **THEN** ответ содержит 5 изменений мета-полей и блок со строками «было / стало» целиком, без обрезки

#### Scenario: Пары ссылок
- **WHEN** у блока удалена ссылка «Подробнее» на `/a` и добавлена «Подробнее» на `/b`
- **THEN** `links.pairs` содержит `{ text: "Подробнее", old: "/a", new: "/b" }`, а в `removed` и `added` её нет

#### Scenario: Снимок «было» недоступен
- **WHEN** при прогоне не было HTML предыдущего дня
- **THEN** `shots.old` = `{ unavailable: "no_old_html" }`, `shots.new` содержит ссылку

### Requirement: Новые и удалённые страницы
`GET /site-monitor/runs/:date/pages-added?section&q` SHALL возвращать `{ items: [{ url, title, section, lastmod, preview }], sections: [{ section, count }] }`. `GET /site-monitor/runs/:date/pages-removed?section&q&reason` SHALL возвращать `{ items: [{ url, title, section, reason }], sections: [{ section, count }], reasons: [{ reason, count }] }`. Списки отсортированы по разделу, затем по адресу. `sections` и `reasons` считаются по всем страницам дня без учёта фильтров. Фильтры `section` и `q` работают как у карточек (`q` — по названию и адресу), `reason` — точное совпадение (`removed_from_sitemap`, `http_404`, `http_410`, `absent_in_new_snapshot`).

#### Scenario: Новые страницы по разделам
- **WHEN** запрошены новые страницы за `2026-11-26`
- **THEN** `items` содержит 26 страниц, `sections` — разделы с числом страниц

#### Scenario: Фильтр по причине
- **WHEN** запрошены удалённые страницы за `2026-11-24` с `reason=http_404`
- **THEN** в `items` только страницы с причиной `http_404`, `reasons` содержит все причины дня

### Requirement: Надёжность проверки
`GET /site-monitor/runs/:date/reliability` SHALL возвращать `{ notDownloaded: [{ url, title, result, httpStatus }], doubtful: [{ url, title, reasons: [{ code, text }] }], sharedFiltered: { appeared, disappeared, pagesTotal }, ignoredByRules, descriptions: { model, template, none } }` в том виде, как их передал монитор.

#### Scenario: Страница не скачалась
- **WHEN** запрошена надёжность за `2026-11-26`
- **THEN** `notDownloaded` содержит `/express_professions` с `result` `unreachable` и `httpStatus` 500, `doubtful` — 6 страниц с причинами по-русски

### Requirement: Выдача снимка блока
Подписанная ссылка на снимок SHALL действовать 1 час и вести на `GET /site-monitor/shots/:token`. Эндпоинт не требует входа: доступ даёт только действующая подпись. Ответ — PNG с `Cache-Control: private, max-age=3600`. Истёкшая или поддельная подпись — 404. Снимок заменённого или удалённого прогона и снимок, удалённый по сроку хранения, — 404.

#### Scenario: Действующая ссылка
- **WHEN** портал открывает ссылку из карточки в течение часа
- **THEN** ответ 200 `image/png`

#### Scenario: Истёкшая ссылка
- **WHEN** ссылку открывают через 2 часа
- **THEN** ответ 404

### Requirement: Срок хранения
Опубликованные отчёты (все данные, кроме снимков) SHALL храниться без срока. Снимки блоков SHALL храниться 90 дней от даты отчёта: ежедневная очистка удаляет их из хранилища, и после этого API отдаёт для них `{ unavailable: "expired" }`. Данные и снимки заменённого прогона MUST удаляться при публикации заменившего его прогона или ближайшей очисткой.

#### Scenario: Старый снимок
- **WHEN** запрошена карточка отчёта, которому больше 90 дней
- **THEN** строки «было / стало» на месте, у снимков `unavailable: "expired"`

#### Scenario: Заменённый прогон
- **WHEN** день опубликован повторно
- **THEN** снимки прежнего прогона этого дня удалены из хранилища не позже ближайшей очистки
