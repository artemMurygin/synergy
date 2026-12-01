# Architecture: site-monitor-portal

## Scope
Только `portal/`: новая фича `features/site-monitor`, страница отчёта, маршруты, защита по праву, пункт навигации и два общих компонента UI Kit. Backend не меняется — используется API `site-monitor-reports`.

---

## Backend — Domain Model

Не меняется. Используются эндпоинты чтения `/site-monitor/*` и выдача снимков `/site-monitor/shots/:token` (спека `site-monitor-reports`).

### Entities
| Name | Status (new/existing) | Aggregate root? | Ключевые поля | Назначение |
|---|---|---|---|---|
| — | — | — | — | backend вне объёма |

### Aggregates
| Aggregate | Root entity | Входит в состав (entities/VO) | Инварианты, которые защищает |
|---|---|---|---|
| — | — | — | — |

### Value Objects
| Name | Поля | Почему VO (immutable/self-validating) |
|---|---|---|
| — | — | — |

### Services
| Service | Слой (application/domain/infrastructure) | Ответственность |
|---|---|---|
| — | — | — |

### Method Signatures (ключевые, по каждому сервису)
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| — | — | — | — |

---

## Frontend — UI Model

Модель данных фронта (Zod-схемы `features/site-monitor/model/site-monitor.schema.ts`, типы через `z.infer`): `RunSummary`, `RunsPage`, `ReportOverview`, `CardListItem`, `CardsPage`, `ChangeCard` (с `pages`, `meta`, `blocks`, `outside`), `ChangeBlock`, `BlockShot` (`{ url, expiresAt } | { unavailable } | null`), `AddedPagesResponse`, `RemovedPagesResponse`, `ReliabilityReport`; фильтры экрана — `ReportParams` (`tab`, `tags`, `substantive`, `section`, `q`, `reason`, `card`).

### Pages
| Page | Route | Структура (ui / +model / +mediator) | Назначение |
|---|---|---|---|
| `SiteMonitorPage` (`pages/SiteMonitorPage.tsx`) | `/site-monitor`, `/site-monitor/:date` (под `RequireAuth` → `RequirePermission site_monitor.read`) | ui: рендерит `SiteMonitorReport` с `date` из пути | Отчёт дня; `/site-monitor` — редирект на последний день |

### Features (переиспользуемые модули с бизнес-логикой)
| Feature | Статус (new/existing) | Публичный API (index.ts) | model/ (хуки, api.ts) | Назначение |
|---|---|---|---|---|
| `site-monitor` | new | `SiteMonitorReport`, `SITE_MONITOR_PERMISSION` | `site-monitor.api.ts`, `site-monitor.schema.ts`, `site-monitor.queries.ts`, `site-monitor.errors.ts`, `site-monitor.labels.ts`, `site-monitor.fixtures.ts`, `use-report-params.ts`, `use-fresh-shot.ts`, `site-tree.ts`, `page-groups.ts` | Отчёты монитора сайта |
| `auth` | existing | + `RequirePermission` | `model/permissions` (existing `usePermissions`) | Защита маршрута по праву |
| `shell` | existing | без изменений API | `model/nav-items.ts`: группа `monitoring`, `visibleGroups(roles, can)` | Пункт «Монитор сайта» по праву |

### UI-компоненты (page-local и shared)
| Component | Расположение (features/<f>/ui · components/ui · pages) | Props (основные) | Назначение |
|---|---|---|---|
| `SiteMonitorReport` | `features/site-monitor/ui/SiteMonitorReport.tsx` | `date: string \| null` | Медиатор: `latest`-редирект, шапка, вкладки, состояния, 403 → `NoAccess` |
| `ReportHeader` | `features/site-monitor/ui/ReportHeader.tsx` | `overview`, `slots: { dayPicker }` | Дата, проверено страниц, дата сравнения |
| `DayPicker` | `features/site-monitor/ui/DayPicker.tsx` | `date`, `onSelect(date)` | Выбор дня из `runs`, предыдущий / следующий |
| `ReportTabs` | `features/site-monitor/ui/ReportTabs.tsx` | `overview`, `tab`, `onTab` | Полоса вкладок с числами, предупреждение «Надёжность» |
| `ChangedTab` | `features/site-monitor/ui/ChangedTab.tsx` | `date`, `overview`, `params`, `onParams` | Фильтры + список карточек + «Показать ещё» |
| `ChangeFilters` | `features/site-monitor/ui/ChangeFilters.tsx` | `tags`, `params`, `sections`, `onChange`, `onReset` | Метки, «все / только содержательные», раздел, поиск |
| `ChangeCardItem` | `features/site-monitor/ui/ChangeCardItem.tsx` | `item`, `expanded`, `onToggle`, `slots: { details }` | Карточка в списке |
| `ChangeCardDetails` | `features/site-monitor/ui/ChangeCardDetails.tsx` | `date`, `cardId` | Раскрытая часть: страницы, мета, блоки, вне блоков; 404 |
| `MetaTable` | `features/site-monitor/ui/MetaTable.tsx` | `meta` | «Поле — было — стало», на узком экране — пары |
| `BlockDiff` | `features/site-monitor/ui/BlockDiff.tsx` | `block`, `date`, `cardId` | Заголовок блока, строки, ссылки, изображения, снимки |
| `DiffLines` | `features/site-monitor/ui/DiffLines.tsx` | `text`, `limit` | Строки «было / стало», «Показать остальное: ещё N строк» |
| `LinkChanges` | `features/site-monitor/ui/LinkChanges.tsx` | `links` | Пары «текст: старый → новый», удалённые и добавленные |
| `BlockShots` | `features/site-monitor/ui/BlockShots.tsx` | `shots`, `date`, `cardId` | «Было» и «стало» рядом / друг под другом, причины недоступности |
| `ShotImage` | `features/site-monitor/ui/ShotImage.tsx` | `shot`, `alt`, `onExpired` | `<img>` по подписанной ссылке, полный размер в `Dialog` |
| `AddedTab` | `features/site-monitor/ui/AddedTab.tsx` | `date`, `params`, `onParams` | Новые страницы по разделам |
| `RemovedTab` | `features/site-monitor/ui/RemovedTab.tsx` | `date`, `params`, `onParams` | Удалённые страницы, фильтр причины |
| `PageGroupList` | `features/site-monitor/ui/PageGroupList.tsx` | `groups`, `renderMeta?` | Группы по разделу с «Показать ещё N страниц» |
| `SectionFilter` | `features/site-monitor/ui/SectionFilter.tsx` | `sections`, `value`, `onChange` | Обёртка над `TreeSelect` с деревом разделов |
| `ReliabilityTab` | `features/site-monitor/ui/ReliabilityTab.tsx` | `date` | Сводка, не скачанные, под сомнением, описания |
| `ReportState` | `features/site-monitor/ui/ReportState.tsx` | `kind: 'loading' \| 'not-found' \| 'no-runs' \| 'error' \| 'empty' \| 'filtered'`, `date?`, `action?` | Пустые и ошибочные состояния |
| `ConnectionBanner` | `features/site-monitor/ui/ConnectionBanner.tsx` | `loadedAt`, `onRetry` | Потеря связи поверх показанных данных |
| `NoAccess` | `features/site-monitor/ui/NoAccess.tsx` | — | «Нет доступа к отчётам монитора сайта» |
| `RequirePermission` | `features/auth/RequirePermission.tsx` | `permission`, `fallback`, `children?` | Не монтирует раздел без права |
| `Tabs` | `components/ui/tabs.tsx` | `items: { value, label, badge?, tone? }[]`, `value`, `onChange`, `ariaLabel` | Вкладки: `tablist`, roving tabindex, прокрутка на узком экране |
| `TreeSelect` | `components/ui/tree-select.tsx` | `nodes`, `value`, `onChange`, `searchPlaceholder`, `allLabel` | Поповер-дерево с поиском и клавиатурой |

### Hooks (model)
| Hook | Расположение | Тип (state-хук / query options factory) | Возвращает |
|---|---|---|---|
| `runsInfiniteQuery()` | `site-monitor.queries.ts` | query options (infinite, `before`) | страницы `RunsPage` |
| `reportQuery(date \| 'latest')` | `site-monitor.queries.ts` | query options | `ReportOverview` |
| `cardsInfiniteQuery(date, filters)` | `site-monitor.queries.ts` | query options (infinite, `page`, `pageSize=50`) | страницы `CardsPage` |
| `cardQuery(date, cardId)` | `site-monitor.queries.ts` | query options (`staleTime` 50 мин) | `ChangeCard` |
| `pagesAddedQuery(date, filters)` | `site-monitor.queries.ts` | query options | `AddedPagesResponse` |
| `pagesRemovedQuery(date, filters)` | `site-monitor.queries.ts` | query options | `RemovedPagesResponse` |
| `reliabilityQuery(date)` | `site-monitor.queries.ts` | query options | `ReliabilityReport` |
| `useReportParams()` | `model/use-report-params.ts` | state-хук над `useSearchParams` + Zod | `{ params, setParams, resetFilters, setTab }` |
| `useFreshShot(date, cardId)` | `model/use-fresh-shot.ts` | state-хук | `{ ensureFresh(shot): Promise<shot>, refresh() }` — инвалидация `cardQuery` при истечении |
| `buildSiteTree(sections)` | `model/site-tree.ts` | чистая функция | дерево `TreeNode[]` с суммами |
| `groupPagesBySection(items)` | `model/page-groups.ts` | чистая функция | `PageGroup[]` |

### Паттерны, которые нужно учесть при проектировании
- [x] Публичный API фичи только через `index.ts` (реэкспорт `SiteMonitorReport`)
- [x] Запросы к backend — через query options factory (`queryOptions` / `infiniteQueryOptions`) в `site-monitor.queries.ts`, функции запросов — в `site-monitor.api.ts`
- [x] Ошибки API нормализуются через `ApiError` (`src/lib/errors.ts`), коды фичи — в `site-monitor.errors.ts` (`SITE_MONITOR_RUN_NOT_FOUND`, `SITE_MONITOR_CARD_NOT_FOUND`, 403)
- [x] Медиатор `SiteMonitorReport` без условного рендера stateful-виджетов: вкладки монтируются по `tab`, состояния — через `ReportState`
- [x] Контейнеры принимают именованные слоты (`ReportHeader.slots.dayPicker`, `ChangeCardItem.slots.details`)
- [x] `isInitialLoad` / `isRefreshing`: смена фильтра не схлопывает показанный список (`placeholderData: keepPreviousData`), повторная ошибка — `ConnectionBanner`
- [x] Новые общие компоненты — `components/ui/tabs.tsx`, `components/ui/tree-select.tsx`, цвета и радиусы — токенами `src/styles/index.css`

---

## Diagrams

Диаграммы — ASCII, как в `site-monitor-reports` (решение пользователя для серии change монитора).

### 1. Domain Entity Interaction
```
ReportOverview (runs/:date) ── date, oldDate, pagesChecked, tabs{changed,added,removed,reliability}, tags[], sections[]
   ├── CardsPage (cards?filters&page) ── CardListItem[] ──(cardId)──▶ ChangeCard (cards/:cardId)
   │                                                                   ├── pages[] {url,title}
   │                                                                   ├── meta[] {field,old,new}
   │                                                                   ├── blocks[] ChangeBlock {key,kind,text,links,images}
   │                                                                   │      └── shots {old,new}: {url,expiresAt} | {unavailable} | null
   │                                                                   └── outside
   ├── AddedPagesResponse  ── items[] {url,title,section} + sections[] ──▶ PageGroup[] / TreeNode[] (на клиенте)
   ├── RemovedPagesResponse ── items[] {…,reason} + sections[] + reasons[]
   └── ReliabilityReport ── notDownloaded[], doubtful[], sharedFiltered, ignoredByRules, descriptions
RunsPage (runs?before) ── RunSummary[] ──▶ DayPicker
ReportParams (адрес) ── tab, tags[], substantive, section, q, reason, card
```

### 2. External Modules Interaction
```
Telegram-сводка ──ссылка /site-monitor/<дата>──▶ portal
portal: RequireAuth (нет сессии → /login, from={path,search}) ──▶ RequirePermission(site_monitor.read) ── usePermissions (GET /auth/me)
portal: features/site-monitor ── authorizedRequest (JWT) ──▶ backend GET /site-monitor/runs, /runs/:date, /cards, /cards/:id, /pages-added, /pages-removed, /reliability
portal: <img src=VITE_API_URL + shot.url> ──без авторизации──▶ backend GET /site-monitor/shots/:token ──▶ S3 (через backend)
portal: features/shell (nav-items) ── can('site_monitor.read') ──▶ группа «Сайт» → «Монитор сайта»
```

### 3. Layer Interaction — от Controller до Response
```
URL /site-monitor/2026-11-26?tab=changed&tags=изменён+текст&q=дизайнер
  router → RequireAuth → RequirePermission (нет права → NoAccess, без запросов)
  → SiteMonitorPage → SiteMonitorReport (медиатор)
       useReportParams (useSearchParams → Zod ReportParams; неверное значение отбрасывается)
       useQuery(reportQuery(date)) ── 404 → ReportState not-found + ссылка на latest;  сеть → ReportState error «Повторить»
       → ReportHeader + DayPicker(useInfiniteQuery runsInfiniteQuery) + ReportTabs
       → ChangedTab: useInfiniteQuery(cardsInfiniteQuery(date, filters), keepPreviousData)
             site-monitor.api → authorizedRequest → backend → Zod parse → CardsPage
             пусто без фильтров → ReportState empty;  пусто с фильтрами → ReportState filtered
          → ChangeCardItem (раскрыт card=…) → ChangeCardDetails: useQuery(cardQuery) ── 404 → «Карточка не найдена»
               → BlockShots → ShotImage: ошибка <img> или expiresAt < now+60s → useFreshShot → invalidate cardQuery → новая ссылка
  любой запрос → 403 → NoAccess;  повторная ошибка при показанных данных → ConnectionBanner (loadedAt, «Повторить»)
```

---

## Confirmation Checklist
- [x] Названия entity/aggregate/VO согласованы — backend не меняется
- [x] Названия и сигнатуры ключевых методов сервисов согласованы — сервисов backend нет
- [x] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы — по portal/CLAUDE.md, решения D1–D8 design.md
- [x] Диаграммы взаимодействия отражают ожидаемую реализацию (ASCII)
- [x] Пользователь подтвердил переход к tasks.md («Формируй оставшиеся артефакты и запускай реализацию»)
