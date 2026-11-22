<!--
  Правила выполнения:
  - Только портал: `cd portal`, тесты `npx vitest run <путь>`, типы `npm run typecheck`. Бэкенд и API не меняются.
  - Пути в задачах без префикса — относительно `portal/src` (`features/shell/...` = `portal/src/features/shell/...`).
  - Макеты — `design/synergy-design.pen`, фрейм Portal (`t2DLO`), раздел `21 · Навигация · боковая панель` (`nPSlS`),
    мастеры — раздел `Компоненты навигации` (`ckEtj`). Читать только через `mcp__pencil__*`. Источник правды
    по размерам и поведению — разделы «Общие правила» и «Ключевые состояния экранов» в ui-design.md.
  - Токены — только из `src/styles/index.css` (`surface`, `surface-alt`, `border`, `ink`, `ink-60`, `ink-80`,
    `brand-red`, `brand-red-soft`, `ring`, радиусы `r-sm`/`r-md`/`r-pill`), затемнение — `bg-ink/50`, как у `Dialog`.
  - Фичи портала: публичный API — только `features/<feature>/index.ts`; `shell` импортирует только `@/features/auth`
    (`useSession`) и `@/features/decision` (`queueQuery`), как сейчас.
  - Ширина окна в jsdom — локальный мок `window.matchMedia` в тесте (глобального setup-файла у vitest нет).
  - Сверка с макетом (правило frontend-ui-verification) — часть задачи вёрстки: Playwright-скриншот на 1440 и 390 px
    (и 1024 / 1920, где указано), отдельных задач «сверить с макетом» нет.
-->

## 1. portal, UI Kit: общий хук `useModalBehavior` и перевод `Dialog`
> track: portal
> depends: —
> specs: featurer-portal-navigation → «Доступность навигации»; featurer-portal-navigation → «Навигация на узком экране»
> arch: Hooks/useModalBehavior; UI-компоненты/Dialog
> files: portal/src/components/ui/use-modal-behavior.ts; portal/src/components/ui/use-modal-behavior.test.tsx; portal/src/components/ui/dialog.tsx; portal/src/components/ui/dialog-scroll-lock.test.tsx
> frames: —

- [x] 1.1 TDD: `useModalBehavior(containerRef, { open, onClose, dismissible = true, lockScroll = true, returnFocusFallback? })` при `open` переводит фокус на `[data-autofocus]` / первое фокусируемое поле / контейнер, зацикливает Tab и Shift+Tab внутри контейнера (селектор `FOCUSABLE` переносится из `dialog.tsx`), по Esc вызывает `onClose` только при `dismissible`, блокирует прокрутку `body` (`overflow: hidden`, при закрытии и размонтировании восстанавливается прежнее значение); при закрытии возвращает фокус на элемент, активный в момент открытия, а если его нет в DOM — на `returnFocusFallback`. Клик по подложке хук не обрабатывает. Тесты: portal/src/components/ui/use-modal-behavior.test.tsx. Реализация: portal/src/components/ui/use-modal-behavior.ts
- [x] 1.2 TDD: `Dialog` переведён на `useModalBehavior` без изменения API и вёрстки: фокус-ловушка, Esc и возврат фокуса берутся из хука, закрытие по подложке остаётся в компоненте; новое поведение — блокировка прокрутки `body`, пока диалог открыт. Тесты: portal/src/components/ui/dialog-scroll-lock.test.tsx (новый); существующие `dialog.test.tsx` и `confirm-dialog.test.tsx` остаются зелёными БЕЗ правок. Реализация: portal/src/components/ui/dialog.tsx

## 2. portal, shell model: данные навигации `nav-items`
> track: portal
> depends: —
> specs: featurer-portal-ui → «Видимость разделов по роли»; featurer-portal-navigation → «Активный раздел»; featurer-portal-navigation → «Блок пользователя и выход»
> arch: Features/shell; Hooks/visibleGroups; Hooks/isItemActive; Hooks/roleLabel
> files: portal/src/features/shell/model/nav-items.ts; portal/src/features/shell/model/nav-items.test.ts
> frames: —

- [x] 2.1 TDD: `nav-items.ts` — типы `NavItem { to; label; icon: NavIconName; excludePath? }` (`icon` — строковый ключ, без JSX: `lightbulb`, `list-checks`, `layout-grid`, `map`, `life-buoy`, `inbox`, `sparkles`, `bug`, `archive`, `users`, `building-2`) и `NavGroup { key: 'main' | 'developer' | 'admin'; caption: string | null; ariaLabel: string; items }`; группы `MAIN` (без видимой подписи, `ariaLabel` «Основное»: «Новая идея» `/ideas/new`, «Мои заявки» `/requests`, «Каталог» `/catalog`, «Роадмап» `/roadmap`, «Поддержка» `/bugs` с `excludePath: "/bugs/queue"`), `DEVELOPER` («Разработка»: «Очередь» `/queue`, «Навыки» `/skills`, «Баги» `/bugs/queue`, «Архив» `/archive`), `ADMIN` («Администрирование»: «Сотрудники» `/admin/employees`, «Отделы» `/admin/departments`) — адреса и подписи переносятся из текущего `features/shell/NavMenu.tsx` без изменений; `visibleGroups(roles)` возвращает `MAIN` + `DEVELOPER` для `developer` + `ADMIN` для `admin`; `roleLabel(roles)` — «сотрудник», «разработчик», «администратор», «разработчик, администратор». Тесты: portal/src/features/shell/model/nav-items.test.ts. Реализация: portal/src/features/shell/model/nav-items.ts
- [x] 2.2 TDD: `isItemActive(item, pathname)` — `true` при совпадении с `to` или вложенном пути (`/requests/42` → «Мои заявки», `/bugs/7` → «Поддержка»), `false` на `excludePath` и его вложенных путях (`/bugs/queue`, `/bugs/queue/…` — «Поддержка» неактивна, «Баги» активны), без ложных совпадений по префиксу (`/requestsX`). Тесты: portal/src/features/shell/model/nav-items.test.ts. Реализация: portal/src/features/shell/model/nav-items.ts

## 3. portal, shell model: `useSidebarCollapsed` и `useNavDrawer`
> track: portal
> depends: —
> specs: featurer-portal-navigation → «Сворачивание панели»; featurer-portal-navigation → «Навигация на узком экране»
> arch: Hooks/useSidebarCollapsed; Hooks/useNavDrawer
> files: portal/src/features/shell/model/use-sidebar-collapsed.ts; portal/src/features/shell/model/use-sidebar-collapsed.test.tsx; portal/src/features/shell/model/use-nav-drawer.ts; portal/src/features/shell/model/use-nav-drawer.test.tsx
> frames: —

- [x] 3.1 TDD: `useSidebarCollapsed()` → `[collapsed, setCollapsed]` на `useSyncExternalStore` поверх `localStorage` по ключу `portal.sidebar.collapsed` (`"1"` / `"0"`): первое открытие (ключа нет) → `false`; значение читается синхронно в первом рендере (без мигания); `setCollapsed` пишет ключ и обновляет все подписанные компоненты; недоступное хранилище (`getItem`/`setItem` бросают) → `false` без ошибки, состояние живёт в памяти до перезагрузки. Тесты: portal/src/features/shell/model/use-sidebar-collapsed.test.tsx. Реализация: portal/src/features/shell/model/use-sidebar-collapsed.ts
- [x] 3.2 TDD: `useNavDrawer()` → `{ open, openDrawer, closeDrawer, menuButtonRef }`: закрывает панель при смене `location.pathname` (переход по пункту и «назад»), при срабатывании `matchMedia('(min-width: 1024px)')` (подписка снимается при размонтировании); открытие и закрытие идемпотентны. Тесты: portal/src/features/shell/model/use-nav-drawer.test.tsx (MemoryRouter + мок `matchMedia`). Реализация: portal/src/features/shell/model/use-nav-drawer.ts

## 4. portal, shell ui: иконки, пункт навигации, список разделов, блок пользователя
> track: portal
> depends: 2
> specs: featurer-portal-navigation → «Активный раздел»; featurer-portal-navigation → «Счётчик очереди»; featurer-portal-navigation → «Сворачивание панели»; featurer-portal-navigation → «Блок пользователя и выход»; featurer-portal-navigation → «Доступность навигации»; featurer-portal-ui → «Имя пользователя в навигации»
> arch: UI-компоненты/nav-icons; UI-компоненты/SectionLink; UI-компоненты/CountBadge; UI-компоненты/NavSectionList; UI-компоненты/UserBlock
> files: portal/src/features/shell/ui/nav-icons.tsx; portal/src/features/shell/ui/SectionLink.tsx; portal/src/features/shell/ui/SectionLink.test.tsx; portal/src/features/shell/ui/CountBadge.tsx; portal/src/features/shell/ui/NavSectionList.tsx; portal/src/features/shell/ui/NavSectionList.test.tsx; portal/src/features/shell/ui/UserBlock.tsx; portal/src/features/shell/ui/UserBlock.test.tsx
> frames: OmQXU; ZIz3k; S4pBz; Qk0LB; mkDZd; QNfFR; PRHsZ; hf8za; BEzB9; IokaY; Kdaqb; C9V6Vd; bsLU3; HC9nv; ccGoy; f1FNJ; m5xR8

- [x] 4.1 `nav-icons.tsx`: встроенные SVG по контурам Lucide (24×24 viewBox, stroke 2, `currentColor`, `aria-hidden="true"`, проп `size`, по умолчанию 18) — 11 иконок разделов по ключам `NavIconName` из `model/nav-items.ts` и карта `NAV_ICONS: Record<NavIconName, Component>`, служебные `panel-left-close`, `panel-left-open`, `menu`, `x`, `log-out`, знак `Mark`/`Bulb` (переносятся из `NavMenu.tsx`). Без тестов: статичная разметка; проверка — `npm run typecheck` (карта покрывает все ключи) и `aria-hidden` проверяется в тестах 4.4
- [x] 4.2 TDD: `SectionLink` (`item`, `className: (active) => string`, `aria-label?`, `onClick?`, `children`) — `NavLink` с `aria-current="page"` на активном и вложенном пути; на исключённом пути (`isItemActive` = `false` из-за `excludePath`, «Поддержка» на `/bugs/queue`) — обычный `Link` без `aria-current` и с неактивным классом. Тесты: portal/src/features/shell/ui/SectionLink.test.tsx. Реализация: portal/src/features/shell/ui/SectionLink.tsx
- [x] 4.3 TDD: `NavSectionList` (`groups`, `variant: 'expanded' | 'collapsed' | 'drawer'`, `queueCount`, `onNavigate?`) и `CountBadge` (`count`, `compact?`) по мастеру `Nav Item / Master` `OmQXU`: группа — `ul` с `aria-label` (подпись группы; у `MAIN` — «Основное» без видимой подписи), подписи «РАЗРАБОТКА»/«АДМИНИСТРИРОВАНИЕ» в `expanded`/`drawer`, в `collapsed` вместо подписей — разделители (`ccGoy`/`f1FNJ`/`m5xR8`), пункты только с иконкой, `aria-label` ссылки = название, у «Очереди» со счётчиком — «Очередь, 3 заявки» (склонение), CSS-подсказка по `:hover`/`:focus-visible` (мастер `QNfFR`); счётчик у «Очереди» только при `queueCount > 0` (в `collapsed` — компактная метка на иконке); иконки `aria-hidden`; клик по пункту вызывает `onNavigate`; активный пункт — `bg-brand-red-soft text-brand-red`, hover — `surface-alt`, видимый `focus-visible:ring-2 ring-ring`. Тесты: portal/src/features/shell/ui/NavSectionList.test.tsx. Реализация: portal/src/features/shell/ui/NavSectionList.tsx, portal/src/features/shell/ui/CountBadge.tsx. Вёрстка по `OmQXU`, `QNfFR` (пример `PRHsZ`), сверка с макетом в этой задаче
- [x] 4.4 TDD: `UserBlock` (`user: { fullName; role; initials }`, `collapsed?`, `onLogout`) по `hf8za`: аватар — существующий `components/ui/person-avatar.tsx` с `className="size-8 text-xs"`, имя 13/600 в одну строку с многоточием и полным именем в `title` (пользователь без ФИО — логин, например `user10`, — подставляет вызывающий), роль 12 `ink-60` с переносом, кнопка «Выйти» 40×40 с `aria-label="Выйти"` вызывает `onLogout`; в `collapsed` — только аватар (полное имя в `title`/подсказке и доступном имени) и иконка выхода. Тесты: portal/src/features/shell/ui/UserBlock.test.tsx. Реализация: portal/src/features/shell/ui/UserBlock.tsx. Вёрстка по `hf8za` (`BEzB9`, `IokaY`, `Kdaqb`), сверка с макетом в этой задаче

## 5. portal, shell ui: `SidebarNav` — развёрнутая и свёрнутая панель
> track: portal
> depends: 4
> specs: featurer-portal-navigation → «Боковая панель на десктопе»; featurer-portal-navigation → «Сворачивание панели»; featurer-portal-navigation → «Доступность навигации»; featurer-portal-ui → «Имя пользователя в навигации»
> arch: UI-компоненты/SidebarNav
> files: portal/src/features/shell/ui/SidebarNav.tsx; portal/src/features/shell/ui/SidebarNav.test.tsx
> frames: F7I1R; MmdYy; Y4Jxh; OzeaV; mwEJm; c7izt; Wn7rp; CUlDb; IfmNo; m6o6tD; KleUf; PRHsZ; suxfT; STqB0; POKVm; Kg9Bm; EJmhW; p1KXQ; UBOFl; ovUlD; jmXYT; z7mEG; VhvqM

- [x] 5.1 TDD: `SidebarNav` (`groups`, `collapsed`, `onToggleCollapsed`, `queueCount`, `user`, `onLogout`, `id` панели для `aria-controls`) — вертикальный flex на всю высоту: шапка 56 px с брендом-ссылкой на `/requests` (знак + «Портал разработки»; в свёрнутом виде только знак) и кнопкой «Свернуть меню» / «Развернуть меню» (`aria-expanded` = развёрнута, `aria-controls`, вызывает `onToggleCollapsed`, в свёрнутом виде — под знаком); `nav aria-label="Разделы"` с `NavSectionList` (`variant` `expanded`/`collapsed`) — прокручивается только он (`overflow-y-auto`, `min-h-0`), шапка и `UserBlock` закреплены. Сценарии: разработчик + администратор видит три группы, сотрудник без ролей — только общую группу без подписей, переход по логотипу открывает «Мои заявки», свёрнутая панель — иконки с доступными именами и метка счётчика, кнопки достижимы Tab и срабатывают по Enter. Тесты: portal/src/features/shell/ui/SidebarNav.test.tsx. Реализация: portal/src/features/shell/ui/SidebarNav.tsx. Вёрстка развёрнутой панели по `F7I1R` / `CUlDb` (`IfmNo`), свёрнутой — по `c7izt` / `m6o6tD` (`KleUf`, `PRHsZ`), состояния из артборда `suxfT` (`POKVm`, `EJmhW`, `UBOFl`, `jmXYT` — низкое окно 600 px, `VhvqM`); сверка с макетом в этой задаче

## 6. portal, shell ui: `MobileTopBar` и `NavDrawer`
> track: portal
> depends: 1, 4
> specs: featurer-portal-navigation → «Навигация на узком экране»; featurer-portal-navigation → «Доступность навигации»; featurer-portal-ui → «Имя пользователя в навигации»
> arch: UI-компоненты/MobileTopBar; UI-компоненты/NavDrawer
> files: portal/src/features/shell/ui/MobileTopBar.tsx; portal/src/features/shell/ui/MobileTopBar.test.tsx; portal/src/features/shell/ui/NavDrawer.tsx; portal/src/features/shell/ui/NavDrawer.test.tsx
> frames: CciAk; f5ml07; oGjcR; qo1fT; vhXK8; OLK3Y; NTtQl; feLTb; L5jLO; NG90d; E64Bpx; F7I1R

- [x] 6.1 TDD: `MobileTopBar` (`onOpenMenu`, `menuOpen`, `menuButtonRef`, `menuId`) по `CciAk`: sticky полоса 56 px, бренд-ссылка на `/requests` (знак + «Портал разработки», название скрыто уже 400 px), кнопка «Меню» (`f5ml07`: иконка `menu` + видимая подпись «Меню», высота 44, `aria-expanded` = `menuOpen`, `aria-controls` = `menuId`, ref = `menuButtonRef`); имени и аватара в полосе нет. Тесты: portal/src/features/shell/ui/MobileTopBar.test.tsx. Реализация: portal/src/features/shell/ui/MobileTopBar.tsx. Вёрстка по `CciAk`, `oGjcR` (768) и `NTtQl` (360), сверка с макетом в этой задаче
- [x] 6.2 TDD: `NavDrawer` (`open`, `onClose`, `groups`, `queueCount`, `user`, `onLogout`, `id`) — портал в `body`: затемнение `bg-ink/50` на всю страницу (клик закрывает), панель слева 280 px, не шире `calc(100vw - 56px)`, высотой окна, тень `shadow-card`, `role="dialog"`, `aria-modal="true"`, `aria-label="Меню"`; шапка с брендом и кнопкой «Закрыть меню» (`x`), `nav aria-label="Разделы"` с `NavSectionList variant="drawer"` и `UserBlock` внизу (длинное имя на 360 px — без горизонтальной прокрутки, «Выйти» доступно); поведение — `useModalBehavior` из `@/components/ui/use-modal-behavior`: фокус в панель при открытии, Tab после последнего элемента → первый, Esc закрывает, блокировка прокрутки `body`, после закрытия фокус на элементе, открывшем панель (кнопка «Меню»); клик по пункту вызывает `onClose`. Тесты: portal/src/features/shell/ui/NavDrawer.test.tsx. Реализация: portal/src/features/shell/ui/NavDrawer.tsx. Вёрстка по `qo1fT` (drawer `vhXK8`, затемнение `OLK3Y`), `feLTb` (`L5jLO`), `NG90d` (`E64Bpx`), сверка с макетом в этой задаче

## 7. portal: каркас `AppLayout`, композиция `NavMenu`, `Shell` и публичный API shell
> track: portal
> depends: 2, 3, 5, 6
> specs: featurer-portal-navigation → «Область содержимого»; featurer-portal-navigation → «Боковая панель на десктопе»; featurer-portal-navigation → «Сворачивание панели»; featurer-portal-navigation → «Счётчик очереди»; featurer-portal-navigation → «Блок пользователя и выход»; featurer-portal-ui → «Видимость разделов по роли»; featurer-portal-ui → «Имя пользователя в навигации»; featurer-portal-ui → «Оформление и доступность»
> arch: UI-компоненты/AppLayout; UI-компоненты/NavMenu; Pages/Shell; Features/shell
> files: portal/src/layouts/AppLayout.tsx; portal/src/layouts/AppLayout.test.tsx; portal/src/features/shell/ui/NavMenu.tsx; portal/src/features/shell/ui/NavMenu.test.tsx; portal/src/features/shell/NavMenu.tsx (удаляется); portal/src/features/shell/NavMenu.test.tsx (удаляется, сценарии переносятся); portal/src/features/shell/index.ts; portal/src/router.tsx; portal/src/App.test.tsx
> frames: CUlDb; IfmNo; KYCuX; m6o6tD; u5AJs; oGjcR; NTtQl

- [x] 7.1 TDD: `AppLayout` (`nav`, `body`, `navCollapsed`; слот `header` удалён): на `lg+` — сетка из sticky `aside` (`top-0`, `h-dvh`, 240 px / 72 px при `navCollapsed`, фон `surface`, линия справа `border`) и колонки `main` (`w-full min-w-0`, фон `surface-alt`, отступы `28 32 40 32`, без `max-w-[1264px]` и `mx-auto`); ниже `lg` — `nav` сверху (sticky полоса) и `main` под ним с отступами `24 32 32` (768) / `20 16 24` (360); прокручивается окно, не колонка. Тесты: portal/src/layouts/AppLayout.test.tsx (слоты рендерятся, ширина `aside` зависит от `navCollapsed`, у `main` нет ограничения ширины). Реализация: portal/src/layouts/AppLayout.tsx. Вёрстка по `CUlDb` (тело `KYCuX`) и `m6o6tD` (тело `u5AJs`), `oGjcR`, `NTtQl`; сверка — скриншоты 1440 (развёрнута/свёрнута) и 390 px
- [x] 7.2 TDD: `NavMenu` (`collapsed`, `onToggleCollapsed`) в `features/shell/ui/NavMenu.tsx` — тонкая композиция: `useSession` (профиль, роли, `logout`; имя — ФИО или логин, инициалы, `roleLabel`), `visibleGroups(roles)`, `useQuery({ ...queueQuery(0), enabled: isDeveloper })` → `queueCount` (ошибка/загрузка → без счётчика), `useNavDrawer`; рендерит `SidebarNav` (`hidden lg:flex`) и `MobileTopBar` + `NavDrawer` (`lg:hidden`). Перенести сценарии из `features/shell/NavMenu.test.tsx`: состав групп по ролям (сотрудник / разработчик / администратор / обе роли), счётчик 3 / 0 / ошибка / нет роли — запрос не уходит, имя пользователя и `user10` без ФИО, роль «разработчик, администратор», «Выйти» завершает сессию (в т. ч. из свёрнутой панели), `aria-current` на «Каталог»; плюс открытие drawer кнопкой «Меню» и закрытие после перехода в раздел. Тесты: portal/src/features/shell/ui/NavMenu.test.tsx. Реализация: portal/src/features/shell/ui/NavMenu.tsx; старые `features/shell/NavMenu.tsx` и `NavMenu.test.tsx` удалить
- [x] 7.3 TDD: `Shell` в `router.tsx` читает `useSidebarCollapsed()` и рендерит `<AppLayout nav={<NavMenu collapsed={collapsed} onToggleCollapsed={() => setCollapsed(!collapsed)} />} navCollapsed={collapsed} body={<Outlet />} />`; `features/shell/index.ts` экспортирует `NavMenu`, `useSidebarCollapsed`, `AppLayout`, `AppLayoutProps` (внутренние `ui/`/`model/` наружу не выходят). Сценарии: свёрнутое состояние восстанавливается из `localStorage` (`portal.sidebar.collapsed = "1"`) при монтировании приложения; сворачивание с клавиатуры (Tab до кнопки, Enter) и переход в «Навыки» по Enter. Тесты: portal/src/App.test.tsx (зелёный; найти и обновить проверки, завязанные на верхнюю шапку / слот `header`). Реализация: portal/src/router.tsx, portal/src/features/shell/index.ts. Проверка: `npm run typecheck` и `npm test` по `features/shell`, `layouts`, `App.test.tsx`

## 8. portal: ширина страниц после снятия `max-w-[1264px]` и сквозная проверка каркаса
> track: portal
> depends: 7
> specs: featurer-portal-navigation → «Область содержимого»; featurer-portal-navigation → «Сворачивание панели»; featurer-portal-navigation → «Навигация на узком экране»; featurer-portal-navigation → «Доступность навигации»; featurer-portal-ui → «Оформление и доступность»
> arch: Pages/NewIdeaPage; Pages/RequestPage; Pages/NewBugPage; Pages/BugPage; Pages/EmployeeCreatePage; Pages/EmployeePage; Pages/SkillsPage; Pages/QueuePage; Pages/MyRequestsPage; Pages/MyBugsPage; Pages/CatalogPage; Pages/AgentPage; Pages/RoadmapPage; Pages/EmployeesPage; Pages/DepartmentsPage; Pages/BugQueuePage; Pages/ArchivePage
> files: portal/src/pages/NewIdeaPage.tsx; portal/src/pages/RequestPage.tsx; portal/src/pages/NewBugPage.tsx; portal/src/pages/BugPage.tsx; portal/src/pages/*Page.tsx (точечные правки по итогам аудита); portal/src/pages/*Page.test.tsx
> frames: CUlDb; KYCuX; m6o6tD; u5AJs; feLTb

- [x] 8.1 Страницы-«чтения» `NewIdeaPage` (`/ideas/new`), `RequestPage` (`/requests/:id`), `NewBugPage` (`/bugs/new`), `BugPage` (`/bugs/:id`) получают корневой контейнер `w-full max-w-[960px]`, выровненный по левому краю колонки (без `mx-auto`). Без тестов: только класс ширины контейнера, логика не меняется; проверка — тесты этих страниц (`pages/NewIdeaPage.test.tsx`, `RequestPage.test.tsx`, `NewBugPage.test.tsx`, `BugPage.test.tsx`) зелёные без правок, скриншоты на 1440 и 1920 px: строки формы и текста не шире 960 px, контейнер прижат к панели
- [x] 8.2 Проверка форм с собственным ограничением: `EmployeeCreatePage` (`/admin/employees/new`) и `EmployeePage` (`/admin/employees/:id`) — `EmployeeForm` 720 px, инструкция агента на `AgentPage` (`GuideView` 760 px, `features/guides`) — на 1920 px выглядят как раньше (по левому краю колонки, без растяжения); `ChangePasswordPage` вне `Shell` не меняется. Без тестов: только визуальная проверка; при расхождении — точечная правка класса с повторным прогоном тестов страницы
- [x] 8.3 Аудит страниц во всю ширину на 1920 px и на 1024 px (развёрнутая и свёрнутая панель): `SkillsPage`, `QueuePage`, `MyRequestsPage`, `MyBugsPage`, `CatalogPage`, `AgentPage`, `RoadmapPage`, `EmployeesPage`, `DepartmentsPage`, `BugQueuePage`, `ArchivePage` — пустые состояния, карточки каталога и роадмапа, плитки сводки не растянуты неестественно; на 1024 px с развёрнутой панелью у страницы нет горизонтальной прокрутки, широкая таблица (навыки, очередь, сотрудники, баги) прокручивается внутри своего блока. Найденные дефекты исправляются точечно в странице (ограничение конкретного блока, `min-w-0`/`overflow-x-auto` у таблицы) с прогоном её теста (`npx vitest run src/pages/<Name>Page.test.tsx`). Если правок требуется больше, чем у 3–4 страниц, — остановиться и согласовать с пользователем запасной вариант D7 (общий лимит 1600 px у `main`). Готово, когда по каждой странице в отчёте есть скриншот 1920 и пометка «ок» / «исправлено: …»
- [x] 8.4 Сквозная проверка в браузере (`npm run dev`, Playwright MCP): 1440 px — свернуть панель, перезагрузить страницу → панель свёрнута, развернуть, прокрутить длинный список «Мои заявки» → панель на месте; 1280 px — свернуть панель и перейти в «Навыки» только клавиатурой; 390 px — открыть «Меню», Tab по кругу внутри панели, Esc → фокус на «Меню», клик по затемнению закрывает, переход в раздел закрывает, расширение окна до 1024 px закрывает drawer; разработчик на `/bugs/queue` — подсвечены только «Баги». Один скриншот на вид (развёрнута, свёрнута, 390 с открытым меню), сверка с `CUlDb`, `m6o6tD`, `feLTb`. Без тестов: ручная сквозная проверка, автоматические сценарии покрыты в группах 1–7

## 9. Code review
> track: review
> depends: 1, 2, 3, 4, 5, 6, 7, 8

- [x] 9.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`)
- [x] 9.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная
