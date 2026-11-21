# Architecture: portal-agent-views-skill-panel

## Scope

Бэкенд-модуль `backend/src/modules/portal`: два новых GET-эндпоинта в `SkillsController` (`GET /portal/skills/:id` — карточка навыка с ролевым составом, `GET /portal/skills/by-agent` — навыки по агентам), два use case'а только для чтения и новые методы read-моделей `SkillQuery` / `RequestQuery`. Доменная модель, миграции и существующие контракты не меняются. Портал `portal/src`: страницы `RoadmapPage`, `SkillsPage`, `AgentPage`; фичи `catalog` (группировка по агентам, дорожки) и `skills` (панель навыка, вид по агентам, адаптивная таблица); новые компоненты UI Kit `Sheet`, `SegmentedControl`, `ActionMenu`. Общий хук `useModalBehavior` берётся из change `portal-sidebar-navigation`, который внедряется первым.

---

## Backend — Domain Model

### Entities
| Name | Status (new/existing) | Aggregate root? | Ключевые поля | Назначение |
|---|---|---|---|---|
| `Skill` (`domain/skill.ts`) | existing, без изменений | да | `agentId`, `name`, `description`, `status`, `statusChangedAt`, `launchedAt`, `archivedAt` | Навык. Здесь только читается, через read-модель `SkillView` |
| `Agent` (`domain/agent.ts`) | existing, без изменений | да | `productIds`, `name`, `archivedAt` | Агент. От его `archivedAt` зависит, виден ли навык (условие `VISIBLE`) |
| `IdeaRequest` (`domain/idea-request.ts`) | existing, без изменений | да | `decision`, `skillId`, `authorId`, `title` | Заявка. Привязанные к навыку: `skill_id = :id AND decision = 'accepted'` |

Новых сущностей и агрегатов нет: оба эндпоинта только читают данные (CQRS, сторона query) и не трогают инварианты агрегатов.

### Aggregates
| Aggregate | Root entity | Входит в состав (entities/VO) | Инварианты, которые защищает |
|---|---|---|---|
| Skill (existing) | `Skill` | `SkillName`, `SkillStatus` | Не меняются. Смена статуса и архивация из панели идут через существующие `ChangeSkillStatusUseCase` / `ArchiveSkillUseCase` |
| Agent (existing) | `Agent` | — | Не меняются |

### Value Objects
| Name | Поля | Почему VO (immutable/self-validating) |
|---|---|---|
| `SkillStatus` (`domain/skill-status.ts`, existing) | `'planned' \| 'in_dev' \| 'testing' \| 'launched' \| 'rework'`, `allowedNext` | Не меняется. Из него `toSkillView` получает `nextStatuses` для карточки и для групп |

Read-модели (не VO и не сущности, это проекции для чтения):

| Name | Расположение | Status | Поля |
|---|---|---|---|
| `SkillView` (row) | `domain/ports/skill-query.port.ts` | existing | без изменений (`linkedRequestCount`, `createdAt` в нём уже есть) |
| `LinkedRequestView` | `domain/ports/request-query.port.ts` | new | `id`, `title`, `author: { id, login, fullName }`, `createdAt` |
| `SkillDetailView` | `application/skill-view.ts` | new | `SkillView & { nextStatuses; requests: LinkedRequestView[] \| null }` |
| `SkillAgentGroupView` | `application/list-skills-by-agent.use-case.ts` | new | `agent: { id, name }`, `products: ProductRef[]`, `skills: SkillView[]` |

### Services
| Service | Слой (application/domain/infrastructure) | Ответственность |
|---|---|---|
| `GetSkillUseCase` (new, `application/get-skill.use-case.ts`) | application | Видимый навык по id. По ролям `AuthenticatedUser` решает, отдавать ли `requests`: разработчику список, остальным `null`. Если навыка нет, он в архиве или в архиве его агент, бросает `SkillNotFoundError` |
| `ListSkillsByAgentUseCase` (new, `application/list-skills-by-agent.use-case.ts`) | application | Все видимые навыки одним запросом. Группирует строки по `agent.id` и сохраняет серверный порядок |
| `SkillQuery` (existing port, `domain/ports/skill-query.port.ts`) | domain port | + `findVisibleView(id)`, + `listAll()`. `findView` не меняется: archive/restore по-прежнему видят архивные навыки |
| `SlonikSkillQuery` (existing, `infrastructure/slonik-skill.query.ts`) | infrastructure | Реализует новые методы: тот же `SELECT_VIEW` + `VISIBLE`. В `listAll` добавляется `ORDER BY a.name, array_position(ARRAY['planned','in_dev','testing','rework','launched'], s.status), s.status_changed_at DESC, s.id DESC`, `LIMIT` нет |
| `RequestQuery` (existing port, `domain/ports/request-query.port.ts`) | domain port | + `listLinkedToSkill(skillId)` |
| `SlonikRequestQuery` (existing, `infrastructure/slonik-request.query.ts`) | infrastructure | `listLinkedToSkill`: `decision = 'accepted'`, новые первыми. ФИО автора собирается по тем же правилам `employee-directory`, что и в `findView` заявки (`auth_users` + `auth_user_profiles`) |
| `SkillsController` (existing, `interface/http/skills.controller.ts`) | interface | + `GET skills/by-agent` (`@Roles('developer')`), объявляется **до** `skills/:id`; + `GET skills/:id` (`ParseUUIDPipe`, без `@Roles`) |
| `SkillDetailResponse`, `LinkedRequestResponse`, `SkillsByAgentResponse`, `SkillAgentGroupResponse` (new, `interface/http/skills.responses.ts`) | interface | DTO ответов. `SkillDetailResponse extends SkillResponse`, существующие поля переиспользуются |
| `portal-error-status.ts` (existing) | interface | Без изменений: `SkillNotFoundError` уже отображается в 404 `PORTAL_SKILL_NOT_FOUND` |
| `skills-contract.spec.ts` (new, `interface/http/skills-contract.spec.ts`) | interface (тест) | Генерирует фикстуры `portal/src/test/contract/skill-detail-{developer,employee}-response.json` и `skills-by-agent-response.json` (`UPDATE_CONTRACT=1`), по образцу `guides-contract.spec.ts` |

Регистрация: `GetSkillUseCase` и `ListSkillsByAgentUseCase` добавляются в `providers` в `portal.module.ts`.

### Method Signatures (ключевые, по каждому сервису)
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| `GetSkillUseCase.execute` | `{ skillId: string; roles: readonly string[] }` | `SkillDetailView` | `findVisibleView`, при `null` бросает `SkillNotFoundError`. Если в ролях есть `developer`, ещё вызывает `listLinkedToSkill`, иначе `requests: null` |
| `ListSkillsByAgentUseCase.execute` | — | `{ groups: SkillAgentGroupView[]; total: number }` | `listAll`, затем группировка по `agent.id`, `products` берутся из первой строки группы, к каждой строке применяется `toSkillView` |
| `SkillQuery.findVisibleView` | `id: string` | `Promise<SkillView \| null>` | Как `findView`, но с условием `VISIBLE` |
| `SkillQuery.listAll` | — | `Promise<SkillView[]>` | Все видимые навыки в порядке «агент → статус → смена статуса», без пагинации |
| `RequestQuery.listLinkedToSkill` | `skillId: string` | `Promise<LinkedRequestView[]>` | Принятые заявки навыка, новые первыми |
| `SkillsController.findOne` | `@CurrentUser() user`, `@Param('id', ParseUUIDPipe) id` | `SkillDetailResponse` | 200 / 400 (не UUID) / 401 / 404 |
| `SkillsController.byAgent` | — | `SkillsByAgentResponse` (`groups[]`, `total`) | 200 / 401 / 403 |
| `toSkillDetailView` (new, `application/skill-view.ts`) | `row: SkillView, requests: LinkedRequestView[] \| null` | `SkillDetailView` | `toSkillView(row)` + `requests` |

---

## Frontend — UI Model

### Pages
| Page | Route | Структура (ui / +model / +mediator) | Назначение |
|---|---|---|---|
| `RoadmapPage` (existing, `pages/RoadmapPage.tsx`) | `/roadmap?view=agents&skill=<id>` | ui + `use-catalog.ts` + `use-view-param.ts`, фильтр по продукту остаётся в `useState` | `SegmentedControl` видов. «По навыкам» — `RoadmapBoard`, «По агентам» — `AgentLanesBoard`. Обоим передаётся `skillHref`, внизу `SkillPanel` |
| `SkillsPage` (existing, `pages/SkillsPage.tsx`) | `/skills?view=agents&skill=<id>` (developer) | ui + `use-skills.ts` (+ `useSkillsByAgent`) + `use-view-param.ts` | «По навыкам» — как сейчас (пагинация, `useSkillCounts`), «По агентам» — `SkillsByAgentTable` без пагинации, счётчики чипов из тех же данных. При смене вида `pageNo` сбрасывается в 0. Внизу `SkillPanel` |
| `AgentPage` (existing, `pages/AgentPage.tsx`) | `/catalog/agents/:id?skill=<id>` | ui + `use-catalog.ts` | `AgentCard` получает `skillHref`, внизу `SkillPanel` |

`mediator/` не нужен. Панель и список связаны только через адрес (`?skill`): панель сама читает параметр и сама загружает данные, списки ничего о ней не знают, и условного рендера между виджетами нет.

### Features (переиспользуемые модули с бизнес-логикой)
| Feature | Статус (new/existing) | Публичный API (index.ts) | model/ (хуки, api.ts) | Назначение |
|---|---|---|---|---|
| `catalog` | existing | + `groupByAgent`, тип `AgentRoadmapGroup`, `AgentLanesBoard`. У `RoadmapBoard` и `AgentCard` появляется проп `skillHref` | `roadmap.ts` (+ `groupByAgent`) | Вид роадмапа по агентам и ссылки на панель. Про схему адреса фича не знает, получает `skillHref: (id) => To` |
| `skills` | existing | + `skillDetailQuery`, `skillsByAgentQuery`, `useSkillPanelParam`, `SkillPanel`, `SkillsByAgentTable`, `filterSkillGroups`, `countSkillStatuses` | `skills.api.ts` (+ `getSkill`, `listSkillsByAgent`), `skills.queries.ts` (+ 2 factory), `use-skill-panel-param.ts` (new), `skill-groups.ts` (new: клиентские фильтр, поиск, счётчики), `use-change-skill-status.ts` / `use-archive-skill.ts` (инвалидация детали) | Панель навыка, вид по агентам, адаптивная таблица |
| `auth` | existing | без изменений (`authorizedRequest`, `useSession`) | — | — |

Фичи друг друга не импортируют: `catalog` получает `skillHref` от страницы, а панель (`skills`) подключает сама страница.

### UI-компоненты (page-local и shared)
| Component | Расположение (features/<f>/ui · components/ui · pages) | Props (основные) | Назначение |
|---|---|---|---|
| `Sheet` (new) | `components/ui/sheet.tsx` | `open`, `onClose`, `title`, `header?`, `body`, `footer?` (слоты), `returnFocusTo?` | Правая выезжающая панель: ~480 px, на < 640 px во всю ширину. `role="dialog"`, `aria-modal`, `aria-labelledby`. Фокус-ловушку, Esc, подложку, блокировку прокрутки и возврат фокуса даёт `useModalBehavior`. Анимация выключается при `prefers-reduced-motion` |
| `useModalBehavior` (**зависимость**, не новый) | `components/ui/use-modal-behavior.ts` | — | Создаётся в `portal-sidebar-navigation` (вынос из `dialog.tsx`). Здесь им пользуется `Sheet`. Нужен стек слоёв: Esc закрывает только верхний слой (`ConfirmDialog` поверх `Sheet`), фокус возвращается в нижний. Если в хуке этого нет, стек добавляет этот change, а `dialog.test.tsx` и `confirm-dialog.test.tsx` должны остаться зелёными |
| `SegmentedControl` (new) | `components/ui/segmented-control.tsx` | `options: { value; label }[]`, `value`, `onChange`, `aria-label` | Переключатель «По навыкам / По агентам»: группа `button` с `aria-pressed` |
| `ActionMenu` (new) | `components/ui/action-menu.tsx` | `label` (доступное имя кнопки «ещё»), `items: { label; onSelect; disabled? }[]` | Компактное меню действий строки (`aria-haspopup`, `role="menu"`, стрелки, Esc). Нужно для D6: второй статус из `testing` и «Архивировать». Готового компонента меню в UI Kit нет |
| `Dialog`, `ConfirmDialog`, `Badge`, `Button`, `Table`, `Alert`, `Pagination` (existing) | `components/ui` | — | Переиспользуются. `ConfirmDialog` архивации открывается поверх `Sheet` |
| `RoadmapBoard` (existing) | `features/catalog/ui/RoadmapBoard.tsx` | `groups`, **`skillHref`** | `RoadmapCard` теперь `Link` на `skillHref(id)`, а не на агента |
| `AgentLanesBoard` (new) | `features/catalog/ui/AgentLanesBoard.tsx` | `groups: AgentRoadmapGroup[]`, `skillHref` | `@container`. При ширине ≥ 880 px — дорожки (grid `[agent 220px] repeat(5, minmax(0,1fr))`, липкий ряд заголовков статусов), ниже — список `AgentRoadmapCard` |
| `AgentLaneHeader` (new) | `features/catalog/ui/AgentLanesBoard.tsx` (локальный) | `group` | Имя агента (ссылка на `/catalog/agents/:id`), продукты, `AgentStatusBadge`, «запущено X из Y» |
| `AgentRoadmapCard` (new) | `features/catalog/ui/AgentRoadmapCard.tsx` | `group`, `skillHref` | Карточка агента на узкой области: прогресс, чипы по статусам, раскрываемый (`aria-expanded`) список навыков |
| `AgentCard` (existing) | `features/catalog/ui/AgentCard.tsx` | `agent`, `actions?`, `guide?`, **`skillHref?`** | Навыки становятся ссылками на панель |
| `SkillPanel` (new) | `features/skills/ui/SkillPanel.tsx` | — (сам читает `useSkillPanelParam` и `skillDetailQuery`) | Содержимое `Sheet`: название, описание, статус, агент (ссылка), продукты, даты, число заявок. Если `requests !== null`: список заявок (ссылки на `/requests/:id`), `SkillStatusAction`, `ArchiveSkillAction`. При 404 и 400 — «Навык не найден», при прочих ошибках — состояние ошибки с «Повторить». После архивации панель закрывается |
| `SkillsTable` (existing) | `features/skills/ui/SkillsTable.tsx` | прежние + `skillHref`, `hideAgentColumn?` | `@container`, без `min-w-[1234px]`. Доли колонок, `truncate` + `title`, «Изменён» только при ширине ≥ 960 px, действия через `SkillRowActions`. При ширине < 720 px — список `SkillCard` |
| `SkillsByAgentTable` (new) | `features/skills/ui/SkillsByAgentTable.tsx` | `groups` (уже отфильтрованные), `skillHref`, фильтры (как у `SkillsTable`) | Группы со сворачиваемым заголовком (`aria-expanded`): агент, продукты, счётчики по всем статусам. Строки — `SkillsTable`-строки без колонки агента |
| `SkillCard` (new) | `features/skills/ui/SkillCard.tsx` | `skill`, `skillHref` | Строка таблицы в виде карточки на узкой области |
| `SkillRowActions` (new) | `features/skills/ui/SkillRowActions.tsx` | `skill` | Основная кнопка следующего статуса и `ActionMenu` (второй статус, «Архивировать»). Внутри `useSkillStatus` / `useArchiveSkill` |
| `SkillStatusAction`, `SkillStatusBadge`, `ArchiveSkillAction` (existing) | `features/skills/ui` | `skill` | Переиспользуются в панели без адаптеров: `SkillDetail` расширяет `Skill` |

Общие модули в `lib/`: `schemas/index.ts` (+ `linkedRequestSchema`, `skillDetailSchema = skillSchema.extend({ requests: z.array(linkedRequestSchema).nullable() })`, `skillsByAgentSchema`), `query-keys.ts` без изменений: ключи новых запросов вложены в `SKILLS_KEY`.

### Hooks (model)
| Hook | Расположение | Тип (state-хук / query options factory) | Возвращает |
|---|---|---|---|
| `skillDetailQuery(id)` | `features/skills/model/skills.queries.ts` | query options factory, ключ `[...SKILLS_KEY, 'detail', id]`, `retry` выключен для 404 | `SkillDetail` |
| `skillsByAgentQuery()` | `features/skills/model/skills.queries.ts` | query options factory, ключ `[...SKILLS_KEY, 'by-agent']` | `SkillsByAgent` (`groups`, `total`) |
| `useSkillPanelParam()` | `features/skills/model/use-skill-panel-param.ts` | state-хук над `useSearchParams` / `useNavigate` / `useLocation` | `{ skillId: string \| null; hrefFor(id): To; linkState; close(): void }`. `close` делает `navigate(-1)`, если в `location.state` есть метка `skillPanel`, иначе убирает параметр с `replace` |
| `useViewParam()` | `pages/use-view-param.ts` | state-хук над `useSearchParams` | `{ view: 'skills' \| 'agents'; setView(v) }`. `skill` и прочие параметры сохраняются, `replace: false` |
| `useSkillsByAgent(enabled)` | `pages/use-skills.ts` | обёртка `useQuery(skillsByAgentQuery())` | `isInitialLoad` / `isRefreshing`, данные, ошибка. Запрос идёт только при `view=agents` |
| `useCatalog()` (existing) | `pages/use-catalog.ts` | обёртка `useQuery(catalogQuery())` | без изменений |
| `useChangeSkillStatus()` / `useArchiveSkill()` (existing) | `features/skills/model` | мутации | `reloadSkillViews` уже инвалидирует `SKILLS_KEY` (с ним деталь и `by-agent`) и `CATALOG_KEY`. В `useArchiveSkill` перед инвалидацией удаляется кэш детали (`removeQueries`) и закрывается панель, чтобы не было лишнего запроса с ответом 404 |
| `groupByAgent(catalog, productId?)` | `features/catalog/model/roadmap.ts` | чистая функция | `AgentRoadmapGroup[]`: `agent`, `products`, `status`, `skillsByStatus: Record<SkillStatus, RoadmapSkill[]>`, `launched`, `total`. Агенты дедуплицируются по `id` и сортируются `localeCompare('ru')` |
| `filterSkillGroups` / `countSkillStatuses` | `features/skills/model/skill-groups.ts` | чистые функции | Фильтр по статусу, продукту и поиску по всему набору групп; счётчики для чипов и заголовков групп |

### Паттерны, которые нужно учесть при проектировании
- [x] Публичный API фичи только через `index.ts` (реэкспорт корневого UI-компонента)
- [x] Запросы к backend — через query options factory в `model/skills.queries.ts` (`queryOptions({...})`), не голыми async-функциями
- [x] Ошибки API нормализуются через `ApiError` (`src/lib/errors.ts`). Панель различает `not_found` / 400 («Навык не найден») и остальные ошибки, конфликт статуса — существующий `skillErrorMessage`
- [x] Для страницы с несколькими stateful-виджетами — `mediator/`-компонент без условного рендера (не нужен: панель и список связаны только адресом)
- [x] Layout/контейнерные компоненты принимают именованные слоты: `Sheet` — `header` / `body` / `footer`
- [x] Разделение `isInitialLoad` / `isRefreshing`: при переключении фильтров вида «По агентам» и после мутаций из панели уже отрисованные группы и дорожки не схлопываются
- [x] Новые общие компоненты — в UI Kit приложения (`Sheet`, `SegmentedControl`, `ActionMenu` в `src/components/ui/`), цвета, радиусы и тени — токенами. `useModalBehavior` переиспользуется из `portal-sidebar-navigation`

---

## Diagrams

Miro-диаграммы не созданы: Miro MCP в этой сессии требует авторизации. Ниже текстовое описание связей. Ссылки на Miro можно добавить после авторизации, либо пользователь подтверждает текстовый вариант (как в `add-featurer-catalog-roadmap`).

### 1. Domain Entity Interaction
Miro link: `не создана (Miro MCP не авторизован)`

`Product *—* Agent` (`portal_agent_products`), `Agent 1—* Skill 1—* IdeaRequest` (N:1 по `skillId`, привязана при `decision = 'accepted'`). Read-модели: `SkillView` = `Skill` + `Agent(id, name)` + `ProductRef[]` + `linkedRequestCount`. `SkillDetailView` = `SkillView` + `nextStatuses` (из `SkillStatus.allowedNext`) + `LinkedRequestView[] | null`, где `LinkedRequestView` = `IdeaRequest(id, title, createdAt)` + автор из `auth_users`/`auth_user_profiles`. `SkillAgentGroupView` = `Agent(id, name)` + `ProductRef[]` + `SkillView[]`. Видимость: `skill.archivedAt IS NULL AND agent.archivedAt IS NULL`.

### 2. External Modules Interaction
Miro link: `не создана (Miro MCP не авторизован)`

Портал (SPA) → `GET /portal/skills/:id` (любой вошедший), `GET /portal/skills/by-agent` (developer), а также существующие `GET /portal/catalog`, `POST /portal/skills/:id/status|archive`. `portal` → `auth` (глобальный `JwtAuthGuard`, `RolesGuard` / `@Roles`, роли из `AuthenticatedUser` для ролевого состава ответа). `portal` → PostgreSQL (Slonik, только чтение: `portal_skills`, `portal_agents`, `portal_agent_products`, `portal_products`, `portal_requests`, `auth_users`, `auth_user_profiles`). Новые эндпоинты событий не публикуют, outbox и `notifications` не задействованы. Смена статуса из панели идёт через существующий путь (`SkillStatusChangedEvent` → outbox → `notifications`). На фронте `portal-sidebar-navigation` → `components/ui/use-modal-behavior.ts` → `Sheet` (зависимость сборки), а `features/catalog` ← `skillHref` ← страница → `features/skills` (`SkillPanel`).

### 3. Layer Interaction — от Controller до Response
Miro link: `не создана (Miro MCP не авторизован)`

**Карточка:** `SkillsController.findOne` (`ParseUUIDPipe`: не UUID → 400) → `GetSkillUseCase.execute({ skillId, roles })` → `SkillQuery.findVisibleView` (`SlonikSkillQuery`: `SELECT_VIEW` + `VISIBLE` + `s.id = :id`). При `null` → `SkillNotFoundError` → `portal-error-status` → 404 `PORTAL_SKILL_NOT_FOUND`. Если в ролях есть `developer`, вызывается `RequestQuery.listLinkedToSkill` (`SlonikRequestQuery`), иначе `requests = null` → `toSkillDetailView` → `new SkillDetailResponse(view)` → 200.

**Группы:** `SkillsController.byAgent` (`RolesGuard`: не developer → 403) → `ListSkillsByAgentUseCase.execute` → `SkillQuery.listAll` (один SQL с `ORDER BY` по агенту, порядку статусов и `status_changed_at DESC`) → группировка по `agent.id` + `toSkillView` → `new SkillsByAgentResponse({ groups, total })` → 200.

**Портал:** `?skill=<id>` → `useSkillPanelParam` → `SkillPanel` → `useQuery(skillDetailQuery(id))` → `getSkill` → `authorizedRequest` + `skillDetailSchema` → `Sheet`. Мутация из панели → `reloadSkillViews` → обновляются деталь, списки и каталог под панелью.

---

## Confirmation Checklist
- [x] Названия entity/aggregate/VO согласованы
- [x] Названия и сигнатуры ключевых методов сервисов согласованы
- [x] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы
- [x] Диаграммы взаимодействия отражают ожидаемую реализацию
- [x] Пользователь подтвердил переход к tasks.md
