# Tasks: site-monitor-portal

Обозначения: `sm/` = `portal/src/features/site-monitor/`. Тексты интерфейса — на русском; цвета, радиусы и отступы — токенами `portal/src/styles/index.css`. Сверка с макетом (`mcp__pencil__execute`, `Get` фрейма из `frames`) — часть задачи с UI.

## 1. UI Kit: вкладки и поповер-дерево
> track: portal
> depends: —
> specs: site-monitor-portal → «Шапка отчёта»; site-monitor-portal → «Новые страницы»; site-monitor-portal → «Узкий экран»
> arch: UI-компоненты/Tabs; UI-компоненты/TreeSelect
> files: portal/src/components/ui/tabs.tsx; portal/src/components/ui/tabs.test.tsx; portal/src/components/ui/tree-select.tsx; portal/src/components/ui/tree-select.test.tsx
> frames: KoAhc; CxM0D; olcqL

- [ ] 1.1 TDD: `Tabs` — `role="tablist"`/`tab`/`aria-selected`, roving tabindex (стрелки влево/вправо, Home/End), бейдж с числом и тон `warning`, горизонтальная прокрутка полосы на узком экране без прокрутки страницы. Вид — по полосе вкладок фрейма `KoAhc`. Тесты: `components/ui/tabs.test.tsx`. Реализация: `components/ui/tabs.tsx`
- [ ] 1.2 TDD: `TreeSelect` — кнопка-триггер с текущим значением, поповер с полем поиска («Раздел или часть адреса»), пунктом «Все разделы», деревом с числами и действием «Сбросить»; клавиатура: ↑↓ выбор, ←→ свернуть/раскрыть, Enter применить, Esc закрыть без изменений, фокус удерживается и возвращается на триггер; поиск по подстроке пути раскрывает совпавшие ветки. Вид — по мастеру `Site Tree Popover / Master` (`StrlX` во фрейме `olcqL`, состояние `CxM0D`), без переключателя «Вместе с подразделами». Тесты: `components/ui/tree-select.test.tsx`. Реализация: `components/ui/tree-select.tsx`

## 2. Доступ по праву и пункт навигации
> track: portal
> depends: —
> specs: site-monitor-portal → «Доступ к разделу»; featurer-portal-ui → «Видимость разделов по роли»
> arch: UI-компоненты/RequirePermission; Features/shell; Features/auth
> files: portal/src/features/auth/RequirePermission.tsx; portal/src/features/auth/RequirePermission.test.tsx; portal/src/features/auth/index.ts; portal/src/features/shell/model/nav-items.ts; portal/src/features/shell/model/nav-items.test.ts; portal/src/features/shell/ui/nav-icons.tsx; portal/src/features/shell/ui/NavMenu.tsx; portal/src/features/shell/ui/NavMenu.test.tsx
> frames: KoAhc

- [ ] 2.1 TDD: `RequirePermission({ permission, fallback, children? })` — пока сессия не `signedIn` ничего не рендерит; без права рендерит `fallback` и не монтирует `children`/`Outlet` (данные не запрашиваются); с правом — `children ?? <Outlet />`. Право — через `usePermissions().can()`. Экспорт из `features/auth/index.ts`. Тесты: `features/auth/RequirePermission.test.tsx`. Реализация: `features/auth/RequirePermission.tsx`
- [ ] 2.2 TDD: группа навигации `monitoring` — подпись и `ariaLabel` «Сайт», пункт «Монитор сайта» (`/site-monitor`, иконка `scan-search`), место между «Основное» и «Разработка»; `visibleGroups(roles, can)` показывает группу только при `can('site_monitor.read')`, остальные группы — по ролям, как раньше; активность по префиксу `/site-monitor`. Иконка `scan-search` в `nav-icons.tsx`; `NavMenu` передаёт `can` из `usePermissions`. Вид — боковая панель фрейма `KoAhc`. Тесты: `shell/model/nav-items.test.ts` (сотрудник с правом, разработчик без права, админ), `shell/ui/NavMenu.test.tsx`. Реализация: `nav-items.ts`, `nav-icons.tsx`, `NavMenu.tsx`

## 3. site-monitor, model: схемы, запросы, ошибки, тексты
> track: portal
> depends: —
> specs: site-monitor-portal → «Карточка «было / стало»»; site-monitor-portal → «Удалённые страницы»; site-monitor-portal → «Состояния загрузки, пустоты и ошибок»
> arch: Features/site-monitor
> files: portal/src/features/site-monitor/model/site-monitor.schema.ts; portal/src/features/site-monitor/model/site-monitor.schema.test.ts; portal/src/features/site-monitor/model/site-monitor.api.ts; portal/src/features/site-monitor/model/site-monitor.api.test.ts; portal/src/features/site-monitor/model/site-monitor.errors.ts; portal/src/features/site-monitor/model/site-monitor.labels.ts; portal/src/features/site-monitor/model/site-monitor.labels.test.ts; portal/src/features/site-monitor/model/site-monitor.fixtures.ts
> frames: —

- [ ] 3.1 TDD: Zod-схемы ответов (`RunsPage`, `ReportOverview`, `CardsPage`, `ChangeCard` с `blocks[].shots` = `{url,expiresAt} | {unavailable} | null`, `AddedPagesResponse`, `RemovedPagesResponse`, `ReliabilityReport`) и типы через `z.infer`; каждая фикстура `portal/src/test/contract/site-monitor-*.json` проходит свою схему. Тесты: `sm/model/site-monitor.schema.test.ts`. Реализация: `sm/model/site-monitor.schema.ts`, фабрики тестовых данных — `sm/model/site-monitor.fixtures.ts`
- [ ] 3.2 TDD: функции запросов через `authorizedRequest` (`/site-monitor/runs?limit&before`, `/runs/:date` с `latest`, `/cards` с `tags` повтором, `substantive`, `section`, `q`, `page`, `pageSize`, `/cards/:cardId`, `/pages-added?section&q`, `/pages-removed?section&q&reason`, `/reliability`); пустые фильтры не попадают в запрос; ответ разбирается схемой. Ошибки: 404 `SITE_MONITOR_RUN_NOT_FOUND` / `SITE_MONITOR_CARD_NOT_FOUND`, 403 → `SITE_MONITOR_FORBIDDEN`, нормализация через `ApiError`. Тесты: `sm/model/site-monitor.api.test.ts`. Реализация: `site-monitor.api.ts`, `site-monitor.errors.ts`
- [ ] 3.3 TDD: тексты и форматы — метки и их порядок, «содержательные» метки, причины удаления (`removed_from_sitemap` «убрана из sitemap», `http_404` «отвечает 404», `http_410` «отвечает 410», `absent_in_new_snapshot` «нет в новом снимке»), причины недоступного снимка (`expired` «удалён по сроку хранения (90 дней)», `block_mismatch`/`block_not_found` «блок на сохранённой странице не совпал с найденным изменением», `no_old_html`/`no_new_html` «сохранённая страница недоступна», `render_error` «не удалось отрисовать блок», `not_uploaded` «снимок не загружен»), результат не скачанной страницы (код HTTP / «сервер недоступен»), дата «26 ноября 2026», числа `ru-RU`, склонения («1 изменение / 2 изменения / 31 изменение»). Тесты: `sm/model/site-monitor.labels.test.ts`. Реализация: `sm/model/site-monitor.labels.ts`

## 4. site-monitor, model: query options, параметры адреса, снимки, группировки
> track: portal
> depends: 3
> specs: site-monitor-portal → «Адрес отчёта и выбор дня»; site-monitor-portal → «Изменённые страницы»; site-monitor-portal → «Карточка «было / стало»»; site-monitor-portal → «Новые страницы»
> arch: Hooks/runsInfiniteQuery; Hooks/reportQuery; Hooks/cardsInfiniteQuery; Hooks/cardQuery; Hooks/useReportParams; Hooks/useFreshShot; Hooks/buildSiteTree; Hooks/groupPagesBySection
> files: portal/src/features/site-monitor/model/site-monitor.queries.ts; portal/src/features/site-monitor/model/site-monitor.queries.test.ts; portal/src/features/site-monitor/model/use-report-params.ts; portal/src/features/site-monitor/model/use-report-params.test.tsx; portal/src/features/site-monitor/model/use-fresh-shot.ts; portal/src/features/site-monitor/model/use-fresh-shot.test.tsx; portal/src/features/site-monitor/model/site-tree.ts; portal/src/features/site-monitor/model/page-groups.ts; portal/src/features/site-monitor/model/site-tree.test.ts
> frames: —

- [ ] 4.1 TDD: query options — `runsInfiniteQuery()` (`before`/`nextBefore`), `reportQuery(date | 'latest')`, `cardsInfiniteQuery(date, filters)` (`page`, `pageSize=50`, следующая страница пока `page*pageSize < total`), `cardQuery(date, cardId)` (`staleTime` 50 мин), `pagesAddedQuery`, `pagesRemovedQuery`, `reliabilityQuery`; ключи включают дату и фильтры; `staleTime` 5 мин для отчёта и списков; 404/403 не повторяются. Тесты: `sm/model/site-monitor.queries.test.ts`. Реализация: `site-monitor.queries.ts`
- [ ] 4.2 TDD: `useReportParams()` — читает `tab`, `tags` (повтор), `substantive=1`, `section`, `q`, `reason`, `card` из `useSearchParams` через Zod (неизвестное значение отбрасывается); `setParams` для фильтров делает `replace` и сбрасывает `card`, `setTab` — `push` и сбрасывает фильтры другой вкладки, `resetFilters`; пустые значения не пишутся; `q` короче 2 символов не пишется. Тесты: `sm/model/use-report-params.test.tsx`. Реализация: `use-report-params.ts`
- [ ] 4.3 TDD: `useFreshShot(date, cardId)` — `ensureFresh(shot)`: если до `expiresAt` меньше 60 с — инвалидирует `cardQuery` и возвращает снимок из свежей карточки; `refresh()` после ошибки загрузки `<img>` — не больше одного повтора подряд. Тесты: `sm/model/use-fresh-shot.test.tsx` (фейковое время). Реализация: `use-fresh-shot.ts`
- [ ] 4.4 TDD: `buildSiteTree(sections)` — дерево по сегментам пути, число у узла = сумма поддерева, сортировка по пути; поиск по подстроке оставляет совпавшие узлы и их предков. `groupPagesBySection(items, limit)` — группы в порядке ответа, `hiddenCount` для «Показать ещё N страниц». Тесты: `sm/model/site-tree.test.ts`. Реализация: `site-tree.ts`, `page-groups.ts`

## 5. site-monitor, UI: шапка, выбор дня, вкладки, состояния
> track: portal
> depends: 1, 4
> specs: site-monitor-portal → «Шапка отчёта»; site-monitor-portal → «Адрес отчёта и выбор дня»; site-monitor-portal → «Состояния загрузки, пустоты и ошибок»; site-monitor-portal → «Доступ к разделу»
> arch: UI-компоненты/ReportHeader; UI-компоненты/DayPicker; UI-компоненты/ReportTabs; UI-компоненты/ReportState; UI-компоненты/ConnectionBanner; UI-компоненты/NoAccess
> files: portal/src/features/site-monitor/ui/ReportHeader.tsx; portal/src/features/site-monitor/ui/DayPicker.tsx; portal/src/features/site-monitor/ui/DayPicker.test.tsx; portal/src/features/site-monitor/ui/ReportTabs.tsx; portal/src/features/site-monitor/ui/ReportTabs.test.tsx; portal/src/features/site-monitor/ui/ReportState.tsx; portal/src/features/site-monitor/ui/ReportState.test.tsx; portal/src/features/site-monitor/ui/ConnectionBanner.tsx; portal/src/features/site-monitor/ui/NoAccess.tsx
> frames: KoAhc; U3NoiW

- [ ] 5.1 TDD: `ReportHeader` (слот `dayPicker`) — «26 ноября 2026», «13 346 страниц проверено», «сравнение со снимком 24 ноября»; `DayPicker` — выбор дня из `runsInfiniteQuery` с подгрузкой ранних, переходы «предыдущий / следующий опубликованный день» (кнопки неактивны на краях), выбор вызывает `onSelect(date)`. Вид — шапка фрейма `KoAhc` (Report Bar, Date Switcher). Тесты: `sm/ui/DayPicker.test.tsx`. Реализация: `ReportHeader.tsx`, `DayPicker.tsx`
- [ ] 5.2 TDD: `ReportTabs` на `Tabs` — «Изменённые», «Новые», «Удалённые», «Надёжность» с числами `tabs.changed.pages`, `added`, `removed`, `reliability`; «Надёжность» с тоном `warning` при числе > 0; вкладки «Данные страницы» нет. Вид — полоса вкладок `KoAhc`. Тесты: `sm/ui/ReportTabs.test.tsx`. Реализация: `ReportTabs.tsx`
- [ ] 5.3 TDD: `ReportState` — `loading`, `not-found` («Отчёт за <дата> ещё не сформирован» + ссылка на последний отчёт), `no-runs` («Отчётов пока нет»), `error` («Не удалось загрузить отчёт» + «Повторить»), `empty` (пустая вкладка с датой), `filtered» («Под выбранные фильтры ничего не попало», перечень фильтров, «Сбросить фильтры»); `ConnectionBanner` (время загрузки, «Повторить»); `NoAccess` («Нет доступа к отчётам монитора сайта», доступ выдаёт администратор). Тексты про `127.0.0.1`, `report.html` и команды запуска не используются. Вид — фрейм `U3NoiW`. Тесты: `sm/ui/ReportState.test.tsx`. Реализация: `ReportState.tsx`, `ConnectionBanner.tsx`, `NoAccess.tsx`

## 6. site-monitor, UI: вкладка «Изменённые»
> track: portal
> depends: 1, 4
> specs: site-monitor-portal → «Изменённые страницы»
> arch: UI-компоненты/ChangedTab; UI-компоненты/ChangeFilters; UI-компоненты/ChangeCardItem; UI-компоненты/SectionFilter
> files: portal/src/features/site-monitor/ui/ChangedTab.tsx; portal/src/features/site-monitor/ui/ChangedTab.test.tsx; portal/src/features/site-monitor/ui/ChangeFilters.tsx; portal/src/features/site-monitor/ui/ChangeFilters.test.tsx; portal/src/features/site-monitor/ui/ChangeCardItem.tsx; portal/src/features/site-monitor/ui/SectionFilter.tsx
> frames: FtlMu; CxM0D

- [ ] 6.1 TDD: `ChangeFilters` — чипы пяти меток с числами (мультивыбор), «все / только содержательные», `SectionFilter` (`TreeSelect` по `buildSiteTree(overview.sections)`), поиск с паузой 300 мс и минимумом 2 символа, строка «Показано X из Y карточек», «Сбросить фильтры» только при заданном фильтре. Вид — Filter Bar фрейма `FtlMu`, поповер `CxM0D`. Тесты: `sm/ui/ChangeFilters.test.tsx`. Реализация: `ChangeFilters.tsx`, `SectionFilter.tsx`
- [ ] 6.2 TDD: `ChangeCardItem` (слот `details`) — название, метка, «N страниц», адрес первой страницы, раздел, описание («Описание не сформировано» при `summarySource=none`), «Что изменилось · N изменений» / «Свернуть», признаки «описание: модель / шаблон / нет» и «снимок: N блоков / снимков нет». Вид — `Change Card / Master` во фрейме `FtlMu`. Тесты: в `ChangedTab.test.tsx`. Реализация: `ChangeCardItem.tsx`
- [ ] 6.3 TDD: `ChangedTab` — `useInfiniteQuery(cardsInfiniteQuery)` c `keepPreviousData`, порции по 50 и «Показать ещё N карточек», смена фильтра грузит с первой порции, раскрытие карточки пишет `card` в адрес; пусто без фильтров → `ReportState empty`, с фильтрами → `filtered`. Тесты: `sm/ui/ChangedTab.test.tsx`. Реализация: `ChangedTab.tsx`

## 7. site-monitor, UI: карточка «было / стало» и снимки
> track: portal
> depends: 4
> specs: site-monitor-portal → «Карточка «было / стало»»; site-monitor-portal → «Узкий экран»
> arch: UI-компоненты/ChangeCardDetails; UI-компоненты/MetaTable; UI-компоненты/BlockDiff; UI-компоненты/DiffLines; UI-компоненты/LinkChanges; UI-компоненты/BlockShots; UI-компоненты/ShotImage
> files: portal/src/features/site-monitor/ui/ChangeCardDetails.tsx; portal/src/features/site-monitor/ui/ChangeCardDetails.test.tsx; portal/src/features/site-monitor/ui/MetaTable.tsx; portal/src/features/site-monitor/ui/BlockDiff.tsx; portal/src/features/site-monitor/ui/DiffLines.tsx; portal/src/features/site-monitor/ui/DiffLines.test.tsx; portal/src/features/site-monitor/ui/LinkChanges.tsx; portal/src/features/site-monitor/ui/BlockShots.tsx; portal/src/features/site-monitor/ui/ShotImage.tsx; portal/src/features/site-monitor/ui/BlockShots.test.tsx
> frames: F14GV; U3NoiW; WPaIO

- [ ] 7.1 TDD: `DiffLines` — строки «было» и «стало» с отметкой удалённых и добавленных (по мастеру `Diff Line / Master`), первые 12 строк и «Показать остальное: ещё N строк»; `LinkChanges` — пары «текст: старый адрес → новый адрес», удалённые и добавленные ссылки. Вид — блоки фрейма `F14GV`. Тесты: `sm/ui/DiffLines.test.tsx`. Реализация: `DiffLines.tsx`, `LinkChanges.tsx`
- [ ] 7.2 TDD: `BlockShots` + `ShotImage` — «было» и «стало» рядом (на узком экране друг под другом), сторона `null` не показывается, `{unavailable}` — текст причины из `site-monitor.labels`; `<img>` по `VITE_API_URL + shot.url` без авторизации, нажатие открывает полный размер в `Dialog`; перед открытием и при ошибке загрузки — `useFreshShot`. Вид — `Shot / Master`, состояния причин `U3NoiW`. Тесты: `sm/ui/BlockShots.test.tsx`. Реализация: `BlockShots.tsx`, `ShotImage.tsx`
- [ ] 7.3 TDD: `ChangeCardDetails` — `useQuery(cardQuery)` при раскрытии; страницы карточки (ссылки на synergy.ru в новой вкладке), `MetaTable` «поле — было — стало» (на узком экране — пары по полю), `BlockDiff` (заголовок, тип блока, `DiffLines`, `LinkChanges`, число изображений, `BlockShots`), изменения вне блоков; 404 → «Карточка не найдена» на месте раскрытой части. Вид — фрейм `F14GV`, узкий экран `WPaIO`. Тесты: `sm/ui/ChangeCardDetails.test.tsx`. Реализация: `ChangeCardDetails.tsx`, `MetaTable.tsx`, `BlockDiff.tsx`

## 8. site-monitor, UI: вкладки «Новые», «Удалённые», «Надёжность»
> track: portal
> depends: 4, 6
> specs: site-monitor-portal → «Новые страницы»; site-monitor-portal → «Удалённые страницы»; site-monitor-portal → «Надёжность проверки»
> arch: UI-компоненты/AddedTab; UI-компоненты/RemovedTab; UI-компоненты/PageGroupList; UI-компоненты/ReliabilityTab
> files: portal/src/features/site-monitor/ui/PageGroupList.tsx; portal/src/features/site-monitor/ui/AddedTab.tsx; portal/src/features/site-monitor/ui/AddedTab.test.tsx; portal/src/features/site-monitor/ui/RemovedTab.tsx; portal/src/features/site-monitor/ui/RemovedTab.test.tsx; portal/src/features/site-monitor/ui/ReliabilityTab.tsx; portal/src/features/site-monitor/ui/ReliabilityTab.test.tsx
> frames: Jtmo0; CxM0D; slwQt; aK5ho

- [ ] 8.1 TDD: `PageGroupList` + `AddedTab` — группы по разделу (путь, число), название и адрес страницы (ссылка на synergy.ru в новой вкладке), «Показать ещё N страниц» в группе; `SectionFilter` и поиск; пусто → `ReportState empty`/`filtered`. Вид — фреймы `Jtmo0`, `CxM0D`. Тесты: `sm/ui/AddedTab.test.tsx`. Реализация: `PageGroupList.tsx`, `AddedTab.tsx`
- [ ] 8.2 TDD: `RemovedTab` — группы как у новых, причина у страницы текстом, фильтр причины с числами («все» и причины дня, через `chip-radio-group`), раздел и поиск. Вид — фрейм `slwQt`. Тесты: `sm/ui/RemovedTab.test.tsx`. Реализация: `RemovedTab.tsx`
- [ ] 8.3 TDD: `ReliabilityTab` — сводка (не скачалось, под сомнением, общие элементы, отброшено правилами, доля описаний моделью), список не скачанных (название, адрес, код HTTP / «сервер недоступен»), список «под сомнением» с причинами, блок «Откуда взяты описания»; пустой список — «Таких страниц нет». Вид — фрейм `aK5ho`. Тесты: `sm/ui/ReliabilityTab.test.tsx`. Реализация: `ReliabilityTab.tsx`

## 9. site-monitor: медиатор, страница и маршруты
> track: portal
> depends: 2, 5, 6, 7, 8
> specs: site-monitor-portal → «Адрес отчёта и выбор дня»; site-monitor-portal → «Доступ к разделу»; site-monitor-portal → «Состояния загрузки, пустоты и ошибок»; site-monitor-portal → «Узкий экран»
> arch: Pages/SiteMonitorPage; UI-компоненты/SiteMonitorReport; Features/site-monitor
> files: portal/src/features/site-monitor/ui/SiteMonitorReport.tsx; portal/src/features/site-monitor/ui/SiteMonitorReport.test.tsx; portal/src/features/site-monitor/index.ts; portal/src/pages/SiteMonitorPage.tsx; portal/src/pages/SiteMonitorPage.test.tsx; portal/src/router.tsx
> frames: KoAhc; WPaIO

- [ ] 9.1 TDD: `SiteMonitorReport` (медиатор) — `date=null` → `reportQuery('latest')` и `replace` на `/site-monitor/<date>`; неверный формат даты → `not-found` без запроса; 404 → `not-found` со ссылкой на последний отчёт, нет отчётов → `no-runs`; 403 на любом запросе → `NoAccess`; повторная ошибка при показанных данных → `ConnectionBanner`; вкладки монтируются по `tab`; выбор дня — `push` на адрес даты без фильтров. Экспорт `SiteMonitorReport`, `SITE_MONITOR_PERMISSION` из `sm/index.ts`. Тесты: `sm/ui/SiteMonitorReport.test.tsx`. Реализация: `SiteMonitorReport.tsx`, `index.ts`
- [ ] 9.2 TDD: `SiteMonitorPage` и маршруты `/site-monitor`, `/site-monitor/:date` в `router.tsx` под `RequireAuth` → `RequirePermission site_monitor.read` (fallback `NoAccess`); переход до входа возвращает на адрес с `search` после входа. Проверка в браузере (`npm run dev`, Playwright MCP): 1440 и 390, один скриншот, сверка с `KoAhc` и `WPaIO`. Тесты: `pages/SiteMonitorPage.test.tsx`. Реализация: `SiteMonitorPage.tsx`, `router.tsx`

## 10. Интеграционная проверка и документация
> track: integration
> depends: 9
> specs: site-monitor-portal → «Изменённые страницы»; site-monitor-portal → «Карточка «было / стало»»; site-monitor-portal → «Доступ к разделу»
> arch: Pages/SiteMonitorPage; Features/site-monitor
> files: portal/src/features/site-monitor/site-monitor.flow.test.tsx; portal/CLAUDE.md
> frames: —

- [ ] 10.1 TDD: сквозной сценарий на моках API по контрактным фикстурам: сотрудник с правом открывает `/site-monitor` → редирект на дату → фильтр «только содержательные» и поиск → раскрытие карточки со снимками → вкладка «Удалённые» с причиной → ссылка с фильтрами восстанавливает экран; без права — `NoAccess` и ни одного запроса `/site-monitor/*`. Тесты: `sm/site-monitor.flow.test.tsx`
- [ ] 10.2 Документация, без тестов: раздел фичи `site-monitor` в `portal/CLAUDE.md` (маршруты, право `site_monitor.read`, параметры адреса, контрактные фикстуры `site-monitor-*.json`, общие `tabs` и `tree-select`); полный `npm test` и `npm run typecheck` портала зелёные

## 11. Code review
> track: review
> depends: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10

- [ ] 11.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`)
- [ ] 11.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная
