# Architecture: control-center-explicit-update

## Scope
Main-процесс `control-center`: модуль `main/auto-update/` переделывается в state machine `UpdateController` с портами для updater и времени, плюс IPC-мост `update`. Renderer: новая фича `features/app-update`, подключённая в `App.tsx` вне `AuthGate`. UI Kit: `UpdateAvailableDialog` и `UpdateProgressToast`. Бэкенд не меняется. Раздел «Backend» описывает доменную модель main-процесса CC.

---

## Backend — Domain Model (main-процесс control-center)

### Entities
| Name | Status (new/existing) | Aggregate root? | Ключевые поля | Назначение |
|---|---|---|---|---|
| `UpdateController` | new | да | `state: UpdateState`, `decided: Set<string>`, `timers` | Жизненный цикл обновления (design D1). Файл: `control-center/src/main/auto-update/application/update-controller.ts` |

### Aggregates
| Aggregate | Root entity | Входит в состав (entities/VO) | Инварианты, которые защищает |
|---|---|---|---|
| AppUpdate | `UpdateController` | `UpdateState`, `DownloadProgress` | Не больше одной загрузки одновременно. Нет проверки во время загрузки или при скачанном обновлении. Окно не предлагается повторно для версии из `decided`. `quitAndInstall` только из `downloaded` |

### Value Objects
| Name | Поля | Почему VO (immutable/self-validating) |
|---|---|---|
| `UpdateState` | дискриминированное объединение по `status`: `idle`, `checking`, `available{version}`, `downloading{version, mode, progress}`, `downloaded{version, mode, restartAt?}`, `failed{version}`, `installing{version}` | Неизменяемый снимок, каждый переход создаёт новый. Файл: `control-center/src/main/auto-update/domain/update-state.ts` |
| `DownloadProgress` | `percent` (0–100, округлён), `transferred`, `total` (байты) | Нормализует сырые данные `electron-updater` (clamp 0..100). Файл: `domain/update-state.ts` |
| `UpdateStateView` | `idle` \| `available{version, currentVersion}` \| `downloading{version, percent, transferred, total}` \| `ready{version, restartAt}` \| `failed{version}` | Сериализуемая проекция для IPC. Фоновые режимы → `idle` (design D4). Тип — в `control-center/src/preload/update-bridge.ts`, функция `toView` — в `domain/update-state.ts` |

### Services
| Service | Слой (application/domain/infrastructure) | Ответственность |
|---|---|---|
| `UpdaterPort` | application (port) | Узкий интерфейс над `electron-updater` (design D2). Файл: `application/updater.port.ts` |
| `ClockPort` | application (port) | `now`, `setTimeout`, `setInterval`, `clear`. Файл: `application/clock.port.ts` |
| `AutoUpdateLoggerPort` | application (port, existing) | Переезжает из `auto-update.ts` в `application/logger.port.ts`, `createFileLogger` не меняется |
| `ElectronUpdaterAdapter` | infrastructure | `autoDownload=false`, `autoInstallOnAppQuit=true`, перевод событий `autoUpdater` в `UpdaterPort`. Файл: `infrastructure/electron-updater-adapter.ts` |
| `update-ipc` | interface | Каналы `update:getState/accept/postpone/retry/dismissError/restartNow`, рассылка `update:stateChanged` во все окна с throttle прогресса 250 мс. Файл: `interface/update-ipc.ts` |
| `auto-update-composition` | composition (existing) | Собирает адаптер, контроллер, IPC и `systemClock`. Файл: `auto-update-composition.ts` (`installAutoUpdateForApp` → `installAutoUpdateForApp({ ipcMain, getWindows })`) |
| `auto-update.ts` | — (existing) | Удаляется, его заменяет `UpdateController`. Тест `auto-update.test.ts` удаляется вместе с ним |

### Method Signatures (ключевые, по каждому сервису)
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| `UpdateController.start` | — | `void` | Подписка на события порта, первая проверка, интервал 4 ч |
| `UpdateController.check` | — | `void` | Только из `idle`. Иначе no-op с записью в лог |
| `UpdateController.accept` | — | `void` | `available` → `downloading(foreground)` + `downloadUpdate()`, версия в `decided` |
| `UpdateController.postpone` | — | `void` | `available` → `downloading(background)` + `downloadUpdate()`, версия в `decided` |
| `UpdateController.retry` | — | `void` | `failed` → `downloading(foreground)` + `downloadUpdate()` |
| `UpdateController.dismissError` | — | `void` | `failed` → `idle`, версия в `decided` |
| `UpdateController.restartNow` | — | `void` | `downloaded(foreground)` → `installing` + `quitAndInstall()` |
| `UpdateController.getState` | — | `UpdateState` | Текущий снимок |
| `UpdateController.onChange` | `listener: (s: UpdateState) => void` | `() => void` | Подписка |
| `UpdateController.dispose` | — | `void` | Снять таймеры и подписки |
| `toView` | `state: UpdateState, currentVersion: string` | `UpdateStateView` | Проекция для renderer |
| `UpdaterPort.checkForUpdates` | — | `Promise<void>` | Ошибка → событие `onError` |
| `UpdaterPort.downloadUpdate` | — | `Promise<void>` | |
| `UpdaterPort.quitAndInstall` | — | `void` | |
| `UpdaterPort.on*` | `listener` | `() => void` | `onAvailable(version)`, `onNotAvailable()`, `onProgress({percent, transferred, total})`, `onDownloaded(version)`, `onError(error)` |
| `registerUpdateIpc` | `{ ipcMain, controller, getWindows, getVersion, clock }` | `() => void` | Каналы и рассылка; возвращает отписку |

---

## Frontend — UI Model

### Pages
| Page | Route | Структура (ui / +model / +mediator) | Назначение |
|---|---|---|---|
| Окно «Доступно обновление» | — (модальное поверх любого экрана) | ui (UI Kit) + model (`features/app-update`) | Предложение обновиться |
| Тост загрузки обновления | — (фиксирован внизу справа) | ui (UI Kit) + model (`features/app-update`) | Прогресс, отсчёт перезапуска, ошибка |

### Features (переиспользуемые модули с бизнес-логикой)
| Feature | Статус (new/existing) | Публичный API (index.ts) | model/ (хуки, api.ts) | Назначение |
|---|---|---|---|---|
| `features/app-update` | new | `UpdateGate` | `update.api.ts` (обёртка над `window.api.update`), `use-update-state.ts`, `use-countdown.ts` | Показ состояния обновления и команды пользователя |

Структура `control-center/src/renderer/src/features/app-update/`: `index.ts`, `UpdateGate.tsx`, `update.api.ts`, `use-update-state.ts`, `use-countdown.ts`, тесты рядом. Структура плоская, как у остальных фич CC. `App.tsx` рендерит `<UpdateGate />` внутри `ToastProvider` рядом с `AuthGate`.

### UI-компоненты (page-local и shared)
| Component | Расположение (features/<f>/ui · components/ui · pages) | Props (основные) | Назначение |
|---|---|---|---|
| `UpdateAvailableDialog` | `ui-kit/src/update/UpdateAvailableDialog.tsx` (new) | `open`, `version`, `currentVersion`, `onAccept`, `onPostpone` | Окно на `Dialog` UI Kit; Esc и крестик вызывают `onPostpone` |
| `UpdateProgressToast` | `ui-kit/src/update/UpdateProgressToast.tsx` (new) | `variant: 'downloading' \| 'ready' \| 'error'`, `title`, `description?`, `percent?`, `actionLabel?`, `onAction?`, `onClose?` | Карточка у нижнего правого угла, `role="status"` |
| `UpdateGate` | `control-center/src/renderer/src/features/app-update/UpdateGate.tsx` (new) | — | Контейнер: состояние → окно или тост, тексты, `formatSize` |

### Hooks (model)
| Hook | Расположение | Тип (state-хук / query options factory) | Возвращает |
|---|---|---|---|
| `useUpdateState` | `features/app-update/use-update-state.ts` | state-хук (getState + подписка `onStateChanged`, `useSyncExternalStore`) | `UpdateStateView` |
| `useCountdown` | `features/app-update/use-countdown.ts` | state-хук | Секунды до `restartAt` (не меньше 0), тик раз в секунду |

### Паттерны, которые нужно учесть при проектировании
- [x] Публичный API фичи только через `index.ts` (реэкспорт корневого UI-компонента)
- [ ] Запросы к backend — через query options factory — не применимо: данные приходят из main по IPC-подписке, а не запросом к бэкенду
- [ ] Ошибки API нормализуются через `ApiError` — не применимо
- [ ] Для страницы с несколькими stateful-виджетами — `mediator/` — не применимо
- [x] Layout/контейнерные компоненты принимают именованные слоты — у компонентов UI Kit пропсы-строки, без `children`
- [ ] Разделение `isInitialLoad` / `isRefreshing` — не применимо
- [x] Новые общие компоненты — в UI Kit (`ui-kit/src/update/`), цвета и радиусы — токенами

---

## Diagrams

Диаграммы на Miro-доске не создаются (решение пользователя для change CC). Ниже текстовое описание.

### 1. Domain Entity Interaction
`UpdateController` владеет `UpdateState` (содержит `DownloadProgress` в `downloading`) и множеством `decided`. Он зависит от `UpdaterPort`, `ClockPort` и `AutoUpdateLoggerPort`. `toView(UpdateState)` → `UpdateStateView`.
Miro link: `не создана — по решению пользователя`

### 2. External Modules Interaction
GitHub Releases ⇄ (HTTPS) `electron-updater` → `ElectronUpdaterAdapter` → `UpdateController` → `update-ipc` → (IPC, push `update:stateChanged`) preload `update` bridge → renderer `UpdateGate` → (IPC invoke `update:accept/...`) обратно в контроллер. По `quitAndInstall` Squirrel.Mac или NSIS ставят новую версию и перезапускают приложение. События идут асинхронно, команды — request/response.
Miro link: `не создана — по решению пользователя`

### 3. Layer Interaction — от Controller до Response
Клик «Обновить» → `UpdateGate` → `window.api.update.accept()` → `ipcMain.handle('update:accept')` → `UpdateController.accept()` (проверка состояния `available`) → `UpdaterPort.downloadUpdate()` → событие `onProgress` → новый `UpdateState` → `onChange` → `update-ipc` (throttle 250 мс, `toView`) → `webContents.send('update:stateChanged')` → `useUpdateState` → `UpdateProgressToast(downloading)`. Затем `onDownloaded` → `downloaded{restartAt}`, `ClockPort.setTimeout(5 с)` → `quitAndInstall()`. Ошибка `onError` в `downloading(foreground)` → `failed` → тост ошибки.
Miro link: `не создана — по решению пользователя`

---

## Confirmation Checklist
- [x] Названия entity/aggregate/VO согласованы
- [x] Названия и сигнатуры ключевых методов сервисов согласованы
- [x] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы
- [x] Диаграммы взаимодействия отражают ожидаемую реализацию
- [x] Пользователь подтвердил переход к tasks.md
