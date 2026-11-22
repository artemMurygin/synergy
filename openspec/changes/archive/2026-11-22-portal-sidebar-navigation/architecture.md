# Architecture: portal-sidebar-navigation

## Scope

Только портал `portal/src`: каркас `layouts/AppLayout.tsx`, фича `features/shell` (навигация разбивается на данные, модель и три представления), маршрут-обёртка `Shell` в `router.tsx`, UI Kit `components/ui` (общий хук поведения модалки) и контейнеры ширины у страниц-«чтения». Бэкенд, API, маршруты и `RequireRole` не меняются.

---

## Backend — Domain Model

Бэкенд в этом change не меняется: новых и изменённых entity, aggregate, VO, сервисов и методов нет. Счётчик очереди по-прежнему берётся из существующего `GET` очереди через `queueQuery(0)` фичи `decision`.

### Entities
| Name | Status (new/existing) | Aggregate root? | Ключевые поля | Назначение |
|---|---|---|---|---|
| — | — | — | — | Не затрагиваются |

### Aggregates
| Aggregate | Root entity | Входит в состав (entities/VO) | Инварианты, которые защищает |
|---|---|---|---|
| — | — | — | Не затрагиваются |

### Value Objects
| Name | Поля | Почему VO (immutable/self-validating) |
|---|---|---|
| — | — | Не затрагиваются |

### Services
| Service | Слой (application/domain/infrastructure) | Ответственность |
|---|---|---|
| — | — | Не затрагиваются |

### Method Signatures (ключевые, по каждому сервису)
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| — | — | — | Не затрагиваются |

---

## Frontend — UI Model

### Pages
| Page | Route | Структура (ui / +model / +mediator) | Назначение |
|---|---|---|---|
| `Shell` (existing, функция в `router.tsx`) | обёртка всех маршрутов под `RequireAuth`, кроме `/change-password` | ui; читает `useSidebarCollapsed()` из `@/features/shell` | `<AppLayout nav={<NavMenu collapsed onToggleCollapsed />} navCollapsed={collapsed} body={<Outlet />} />` вместо `header={<NavMenu />}` |
| `NewIdeaPage`, `RequestPage`, `NewBugPage`, `BugPage` (existing) | `/ideas/new`, `/requests/:id`, `/bugs/new`, `/bugs/:id` | ui, без изменений логики | Получают собственный контейнер ширины «чтения» (≈ 960 px, значение из макета) — следствие D7 |
| `EmployeeCreatePage`, `EmployeePage` (existing) | `/admin/employees/new`, `/admin/employees/:id` | без изменений | Форма уже ограничена 720 px (`EmployeeForm`); только проверка на широком экране |
| `SkillsPage`, `QueuePage`, `MyRequestsPage`, `MyBugsPage`, `CatalogPage`, `AgentPage`, `RoadmapPage`, `EmployeesPage`, `DepartmentsPage`, `BugQueuePage`, `ArchivePage` (existing) | без изменений | без изменений | Занимают всю ширину колонки содержимого; аудит пустых состояний и карточек на 1920 px (риск из design.md) |

Новых страниц и маршрутов нет.

### Features (переиспользуемые модули с бизнес-логикой)
| Feature | Статус (new/existing) | Публичный API (index.ts) | model/ (хуки, api.ts) | Назначение |
|---|---|---|---|---|
| `shell` | existing, перестраивается | `NavMenu`, `useSidebarCollapsed`, `AppLayout`, `AppLayoutProps` (реэкспорт из `@/layouts/AppLayout`, как сейчас) | `nav-items.ts` (группы `MAIN`/`DEVELOPER`/`ADMIN`, тип `NavItem` с полем `icon`, `visibleGroups`, `isItemActive`, `roleLabel`), `use-sidebar-collapsed.ts`, `use-nav-drawer.ts` | Навигация портала: панель, свёрнутая панель, мобильная полоса и drawer над одним источником данных |
| `decision` | existing, без изменений | `queueQuery` (уже экспортируется) | — | Число заявок в очереди для бейджа |
| `auth` | existing, без изменений | `useSession` (уже экспортируется) | — | Профиль, роли, `logout` |

Импорты `shell → decision` и `shell → auth` через их `index.ts` уже существуют и сохраняются; новых межфичевых импортов нет.

### UI-компоненты (page-local и shared)
| Component | Расположение (features/<f>/ui · components/ui · pages) | Props (основные) | Назначение |
|---|---|---|---|
| `AppLayout` (existing, меняется) | `layouts/AppLayout.tsx` | `nav: ReactNode`, `body: ReactNode`, `navCollapsed: boolean` (слот `header` удаляется) | На `lg+` — сетка: sticky `aside` 240 / 72 px высотой `100dvh` + колонка `main` (`w-full min-w-0`, без `max-w-[1264px]` и `mx-auto`). Ниже `lg` — sticky верхняя полоса 56 px и `main` под ней. Прокручивается окно |
| `NavMenu` (existing → тонкая композиция) | `features/shell/ui/NavMenu.tsx` (переезжает из корня фичи) | `collapsed: boolean`, `onToggleCollapsed: () => void` | Берёт `useSession`, `queueQuery`, `visibleGroups`; рендерит `SidebarNav` (`hidden lg:flex`) и `MobileTopBar` + `NavDrawer` (`lg:hidden`) |
| `SidebarNav` | `features/shell/ui/SidebarNav.tsx` | `groups: NavGroup[]`, `collapsed`, `onToggleCollapsed`, `queueCount`, `user: { fullName; role; initials }`, `onLogout` | Панель на десктопе: логотип со ссылкой на `/requests`, кнопка «Свернуть меню» / «Развернуть меню» (`aria-expanded`, `aria-controls`), прокручиваемый `nav aria-label="Разделы"`, `UserBlock` внизу |
| `MobileTopBar` | `features/shell/ui/MobileTopBar.tsx` | `onOpenMenu: () => void`, `menuOpen: boolean`, `menuButtonRef` | Полоса < 1024 px: логотип и кнопка «Меню» (`aria-expanded`, `aria-controls`); имени и аватара в полосе нет (открытое решение, см. чеклист) |
| `NavDrawer` | `features/shell/ui/NavDrawer.tsx` | `open`, `onClose`, `groups`, `queueCount`, `user`, `onLogout` | Портал в `body`: затемнение токеном оверлея + панель слева 280 px (не шире `calc(100vw - 56px)`), `role="dialog"`, `aria-modal`, `aria-label="Меню"`, кнопка закрытия; поведение — через `useModalBehavior` |
| `NavSectionList` | `features/shell/ui/NavSectionList.tsx` | `groups`, `variant: 'expanded' \| 'collapsed' \| 'drawer'`, `queueCount`, `onNavigate?` | Группы с подписями (`ul aria-label`), пункты с иконкой; в свёрнутом виде — только иконки с `aria-label` и CSS-подсказкой |
| `SectionLink` (existing, переезжает) | `features/shell/ui/SectionLink.tsx` | `item: NavItem`, `className: (active) => string`, `aria-label?`, `onClick?`, `children` | `NavLink` (сам ставит `aria-current="page"`); на исключённом пути (`isItemActive` = false из-за `excludePath`) — обычный `Link` без `aria-current` |
| `UserBlock` | `features/shell/ui/UserBlock.tsx` | `user`, `collapsed?: boolean`, `onLogout` | Аватар, имя (обрезка с полным именем в `title`), роль, «Выйти»; в свёрнутом виде — аватар и иконка выхода с `aria-label` |
| `CountBadge` (existing, переезжает) | `features/shell/ui/CountBadge.tsx` | `count: number`, `compact?: boolean` | Счётчик очереди; в свёрнутой панели — на иконке «Очереди» |
| `nav-icons` | `features/shell/ui/nav-icons.tsx` | `size?: number` | 11 иконок разделов + свернуть/развернуть, меню, закрыть, выход, `Mark`/`Bulb`; встроенные SVG 24×24, stroke 2, `currentColor`, `aria-hidden` (контуры Lucide) |
| `Dialog` (existing, рефакторинг без изменения API) | `components/ui/dialog.tsx` | без изменений | Фокус-ловушка, Esc, возврат фокуса переносятся в `useModalBehavior`; `dialog.test.tsx` остаётся зелёным без правок. Новое для `Dialog`: блокировка прокрутки `body` (раньше её не было) |

`Avatar` из `NavMenu.tsx` заменяется существующим `components/ui/person-avatar.tsx`, если он подходит по размерам из макета; иначе переезжает в `features/shell/ui/` (решается на шаге ui-design).

### Hooks (model)
| Hook | Расположение | Тип (state-хук / query options factory) | Возвращает |
|---|---|---|---|
| `useModalBehavior(containerRef, { open, onClose, dismissible = true, lockScroll = true, returnFocusFallback? })` | `components/ui/use-modal-behavior.ts` | state-хук (эффект) | `void`. При `open`: фокус на `[data-autofocus]` / первое поле / контейнер, Tab-цикл внутри (`FOCUSABLE`), Esc → `onClose` (если `dismissible`), блокировка прокрутки `body`; при закрытии — возврат фокуса на элемент, активный в момент открытия (или `returnFocusFallback`, если его нет). Клик по подложке остаётся у компонента |
| `useSidebarCollapsed()` | `features/shell/model/use-sidebar-collapsed.ts` | state-хук (`useSyncExternalStore` поверх `localStorage`, ключ `portal.sidebar.collapsed`, `"1"`/`"0"`) | `[collapsed: boolean, setCollapsed: (v: boolean) => void]`; недоступное хранилище → `false` без ошибки |
| `useNavDrawer()` | `features/shell/model/use-nav-drawer.ts` | state-хук | `{ open, openDrawer, closeDrawer, menuButtonRef }`; закрывает при смене `location.pathname` и при `matchMedia('(min-width: 1024px)')` |
| `queueQuery(0)` (existing) | `features/decision` | query options factory | Используется как сейчас: `useQuery({ ...queueQuery(0), enabled: isDeveloper })`, ошибка → бейдж не показывается |
| `visibleGroups(roles)` | `features/shell/model/nav-items.ts` | чистая функция | `NavGroup[]` — `MAIN` + `DEVELOPER` для `developer` + `ADMIN` для `admin` |
| `isItemActive(item, pathname)` | `features/shell/model/nav-items.ts` | чистая функция | `boolean`: совпадение или вложенный путь `to`, кроме `excludePath` (`/bugs` неактивен на `/bugs/queue`) |
| `roleLabel(roles)` (existing, переезжает) | `features/shell/model/nav-items.ts` | чистая функция | «разработчик», «администратор», «разработчик, администратор» или «сотрудник» |

**Общий хук с `portal-agent-views-skill-panel`.** `useModalBehavior` (`components/ui/use-modal-behavior.ts`) — один и тот же хук для обоих change: там его используют `Dialog` и `Sheet`, здесь — `Dialog` и `NavDrawer`. Хук создаёт тот change, который реализуется первым. Порядок: сначала `portal-sidebar-navigation`, поэтому хук и перевод `Dialog` на него входят в этот change, а `portal-agent-views-skill-panel` переиспользует готовый хук и добавляет только `Sheet`. Сигнатура выше покрывает оба случая: возврат фокуса на активный элемент момента открытия (кнопка «Меню» здесь), запасная цель `returnFocusFallback` для `Sheet`, открытого по прямой ссылке (там — `main`).

### Паттерны, которые нужно учесть при проектировании
- [x] Публичный API фичи только через `index.ts`: `NavMenu`, `useSidebarCollapsed`, `AppLayout` / `AppLayoutProps`; внутренние компоненты `ui/` и функции `model/` наружу не выходят
- [x] Запросы к backend — через query options factory (новых запросов нет; используется существующий `queueQuery`)
- [x] Ошибки API нормализуются через `ApiError` (не применимо: ошибка счётчика только скрывает бейдж)
- [x] `mediator/`-компонент (не нужен: один stateful-источник — сессия и счётчик в `NavMenu`)
- [x] Layout/контейнерные компоненты принимают именованные слоты: `AppLayout` — `nav` и `body` (вместо `header` и `body`)
- [x] Разделение `isInitialLoad` / `isRefreshing` (не применимо: бейдж просто не показывается, пока числа нет)
- [x] Новые общие компоненты — в UI Kit: `useModalBehavior` в `components/ui/`; цвета, радиусы, оверлей — токенами из `src/styles/index.css`

---

## Diagrams

Miro MCP в этой сессии не авторизован (нужна авторизация сервера `miro` через `/mcp`), поэтому диаграммы пока описаны текстом. Если они нужны на доске, их можно перенести в Miro после авторизации, а сюда вставить ссылки.

### 1. Domain Entity Interaction
Доменных сущностей нет. Модель данных навигации (фронт): `NavGroup { key: 'main' | 'developer' | 'admin'; caption: string | null; items: NavItem[] }` 1—* `NavItem { to; label; icon; excludePath? }`. `visibleGroups(roles)` выбирает группы по ролям из `useSession`. `isItemActive(item, pathname)` вычисляет активность по текущему пути. `collapsed: boolean` (localStorage `portal.sidebar.collapsed`) и `drawerOpen: boolean` (state, сбрасывается при смене пути и на `lg+`) — независимые флаги представления.

Miro link: `—` (Miro не авторизован)

### 2. External Modules Interaction
`router.tsx` → `Shell` → `@/features/shell` (`NavMenu`, `useSidebarCollapsed`, `AppLayout`). `features/shell` → `@/features/auth` (`useSession`: профиль, роли, `logout`; синхронно) и → `@/features/decision` (`queueQuery(0)` → TanStack Query → `GET` очереди бэкенда; асинхронно, только для `developer`). `features/shell/ui/NavDrawer` и `components/ui/dialog.tsx` → `components/ui/use-modal-behavior.ts` (позже также `Sheet` из `portal-agent-views-skill-panel`). `use-sidebar-collapsed` → `window.localStorage`; `use-nav-drawer` → `window.matchMedia` и `useLocation` React Router. Внешних систем нет.

Miro link: `—` (Miro не авторизован)

### 3. Layer Interaction — от Controller до Response
Запросов к бэкенду change не добавляет; описан путь действий пользователя через слои фронта.
- Сворачивание: клик «Свернуть меню» в `SidebarNav` → `onToggleCollapsed` → `setCollapsed` (`useSidebarCollapsed`) → запись в `localStorage` + уведомление подписчиков → `Shell` перерисовывает `AppLayout` (`navCollapsed` меняет ширину `aside` 240 → 72 px) и `NavMenu` (`SidebarNav collapsed`). Недоступное хранилище — `try/catch`, состояние живёт только в памяти до перезагрузки.
- Мобильное меню: клик «Меню» в `MobileTopBar` → `openDrawer` (`useNavDrawer`) → `NavDrawer open` → `useModalBehavior`: фокус внутрь, Tab-цикл, блокировка прокрутки. Закрытие: Esc (хук) / клик по затемнению / кнопка закрытия → `closeDrawer`; переход в раздел → смена `pathname` → `closeDrawer`; окно ≥ 1024 px → `matchMedia` → `closeDrawer`. После закрытия хук возвращает фокус на кнопку «Меню».
- Счётчик: `NavMenu` → `useQuery({ ...queueQuery(0), enabled: isDeveloper })` → `total` → `CountBadge` у «Очереди» (0 или ошибка — бейдж не показывается, навигация работает).

Miro link: `—` (Miro не авторизован)

---

## Confirmation Checklist
- [x] Названия entity/aggregate/VO согласованы (бэкенд не меняется)
- [x] Названия и сигнатуры ключевых методов согласованы: `useModalBehavior`, `useSidebarCollapsed`, `useNavDrawer`, `visibleGroups`, `isItemActive`, `roleLabel`
- [x] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы: разбиение `features/shell` на `model/` и `ui/`, слоты `AppLayout` `nav` + `body` + `navCollapsed`, состояние свёрнутости читает `Shell` в `router.tsx`
- [x] Общий хук `useModalBehavior` (`components/ui/use-modal-behavior.ts`) создаётся в этом change (реализуется раньше `portal-agent-views-skill-panel`); `Dialog` получает блокировку прокрутки `body`, которой раньше не было
- [x] Открытое решение: имя и аватар пользователя на узком экране только в выезжающей панели, в верхней полосе их нет
- [x] Открытое решение: снятие общего `max-w-[1264px]` у `main`, ширину ограничивают сами страницы-«чтения» (≈ 960 px); запасной вариант — общий лимит 1600 px
- [x] Диаграммы взаимодействия (пока текстом, Miro не авторизован) отражают ожидаемую реализацию
- [x] Пользователь подтвердил переход к tasks.md (после ui-design)
