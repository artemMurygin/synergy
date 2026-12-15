# Architecture: control-center-server-selection

## Scope
Main-процесс `control-center`: новый модуль `main/backend-endpoint/` (адрес сервера, хранение, смена), перевод auth, протокола `cc-api://` и уведомлений на изменяемый адрес, IPC-мост `server`. Renderer: фича `features/server` и подключение её в `AuthGate`. UI Kit: `ServerLine` (перенос из MH) и `ServerAddressDialog`. Бэкенд (`backend/`) не меняется. Раздел «Backend» ниже описывает доменную модель main-процесса CC, который построен по слоям `domain/application/infrastructure/interface`, как `main/auth`.

---

## Backend — Domain Model (main-процесс control-center)

### Entities
| Name | Status (new/existing) | Aggregate root? | Ключевые поля | Назначение |
|---|---|---|---|---|
| `BackendEndpoint` | new | да | `current: BackendUrl`, `listeners` | Текущий адрес сервера в рантайме: единственный источник для auth, `cc-api` и уведомлений. Файл: `control-center/src/main/backend-endpoint/domain/backend-endpoint.ts` |
| `AuthService` | existing | да | `epoch`, `refreshToken`, `snapshot` | Получает метод `endSessionForServerChange()`. Файл: `control-center/src/main/auth/application/auth-service.ts` |

### Aggregates
| Aggregate | Root entity | Входит в состав (entities/VO) | Инварианты, которые защищает |
|---|---|---|---|
| BackendEndpoint | `BackendEndpoint` | `BackendUrl` | Адрес всегда корректный нормализованный http(s). `set` с тем же адресом не оповещает подписчиков |
| AuthSession | `AuthService` | `RefreshToken`, `AccessToken`, `SessionSnapshot` | При смене сервера токен отзывается на старом адресе до переключения, результаты обменов старого epoch отбрасываются |

### Value Objects
| Name | Поля | Почему VO (immutable/self-validating) |
|---|---|---|
| `BackendUrl` | `value: string` | Неизменяем; фабрика `BackendUrl.parse(raw)` выполняет `normalizeBackendUrl` (trim и обрезку `/`), проверяет схему http/https и возвращает `BackendUrl \| null`. Файл: `control-center/src/main/backend-endpoint/domain/backend-url.ts` |
| `ChangeServerResult` | `ok`, `url`, `changed` \| `code`, `status?` | Результат use case, сериализуемый через IPC. Тип — в `control-center/src/preload/server-bridge.ts` |

### Services
| Service | Слой (application/domain/infrastructure) | Ответственность |
|---|---|---|
| `resolveBackendUrl` | domain | Чистая функция приоритета stored → env → default. Файл: `control-center/src/main/backend-config.ts` (существующий файл, `getBackendUrl` заменяется) |
| `ChangeBackendServer` | application | Сценарий смены и сброса адреса (design D5). Файл: `control-center/src/main/backend-endpoint/application/change-backend-server.ts` |
| `BackendUrlStorePort` / `BackendUrlStore` | application (port) / infrastructure | Чтение, запись и удаление `userData/backend-settings.json`. Файлы: `application/backend-url-store.port.ts`, `infrastructure/backend-url-store.ts` |
| `ServerHealthPort` / `ServerHealthClient` | application (port) / infrastructure | `GET <url>/health` с таймаутом 5 с через `net.fetch`. Файлы: `application/server-health.port.ts`, `infrastructure/server-health-client.ts` |
| `SessionTerminatorPort` | application (port) | Узкий порт над `AuthService.endSessionForServerChange()`. Файл: `application/session-terminator.port.ts` |
| `server-ipc` | interface | Регистрация каналов `server:get`, `server:change`, `server:reset` и валидация аргументов. Файл: `control-center/src/main/backend-endpoint/interface/server-ipc.ts` |
| `createSwitchableNotifications` | infrastructure | Обёртка над `NotificationsSocket`, которая пересоздаёт socket при смене адреса и переносит слушателей. Файл: `control-center/src/main/notifications/switchable-notifications.ts` |
| `AuthApiClient` | infrastructure (existing) | Принимает `getBaseUrl: () => string` вместо строки. Файл: `control-center/src/main/auth/infrastructure/auth-api-client.ts` |
| `cc-api-protocol` | interface (existing) | `forward`/`install` принимают `getBackendUrl: () => string`. Файл: `control-center/src/main/cc-api-protocol.ts` |
| `backend-endpoint-composition` | composition | Сборка модуля из `app.getPath('userData')`, `process.env`, `net.fetch`. Файл: `control-center/src/main/backend-endpoint/backend-endpoint-composition.ts`; подключение в `main/index.ts` |

### Method Signatures (ключевые, по каждому сервису)
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| `BackendUrl.parse` | `raw: string` | `BackendUrl \| null` | Нормализация и проверка схемы |
| `resolveBackendUrl` | `{ stored: string \| null; env: string \| undefined }` | `{ url: BackendUrl; source: 'stored' \| 'env' \| 'default' }` | Первый корректный источник; никогда не бросает |
| `BackendEndpoint.get` | — | `string` | Текущий адрес |
| `BackendEndpoint.set` | `url: BackendUrl` | `boolean` | `true`, если адрес изменился; подписчики оповещаются только тогда |
| `BackendEndpoint.onChange` | `listener: (url: string) => void` | `() => void` | Подписка, возвращает отписку |
| `ChangeBackendServer.change` | `raw: string` | `Promise<ChangeServerResult>` | parse → same? → health → endSession → save → set; сбой хранилища → `STORAGE_ERROR` |
| `ChangeBackendServer.reset` | — | `Promise<ChangeServerResult>` | resolve(null, env) → при изменении endSession → clear store → set; без health; сбой хранилища → `STORAGE_ERROR` |
| `ChangeBackendServer.getCurrent` | — | `{ url: string; isDefault: boolean }` | `isDefault` = источник не `stored` |
| `BackendUrlStorePort.load` | — | `Promise<string \| null>` | `null` при отсутствии или повреждении файла |
| `BackendUrlStorePort.save` | `url: string` | `Promise<void>` | Атомарная запись (tmp + rename) |
| `BackendUrlStorePort.clear` | — | `Promise<void>` | Удаление файла; отсутствие файла — не ошибка |
| `ServerHealthPort.check` | `url: string` | `Promise<{ ok: true } \| { ok: false; code: 'UNREACHABLE' } \| { ok: false; code: 'SERVER_ERROR'; status: number }>` | Таймаут 5 с |
| `AuthService.endSessionForServerChange` | — | `Promise<void>` | Best-effort `logout` на текущем адресе, затем `wipe()` без warning: состояние `unauthenticated`, epoch++ |
| `registerServerIpc` | `{ ipcMain, server: ChangeBackendServer }` | `void` | Каналы `server:get`/`server:change`/`server:reset`; строка ≤ 2048 символов, иначе `INVALID_URL` |
| `createSwitchableNotifications` | `{ endpoint, create: (url) => NotificationsSocket }` | `NotificationsSocket` | dispose старого и create нового на `onChange` |

---

## Frontend — UI Model

### Pages
| Page | Route | Структура (ui / +model / +mediator) | Назначение |
|---|---|---|---|
| Экраны авторизации (`AuthGate`, existing) | — (без роутинга, состояние сессии) | ui + model (`features/auth`) | Вход, восстановление сессии и ошибка подключения получают в `footer` `ServerSwitcher` |
| Диалог смены сервера (`ServerAddressDialog` в `ServerSwitcher`) | — (модальный поверх экрана авторизации) | ui (UI Kit) + model (`features/server`) | Ввод, проверка, сохранение и сброс адреса |

### Features (переиспользуемые модули с бизнес-логикой)
| Feature | Статус (new/existing) | Публичный API (index.ts) | model/ (хуки, api.ts) | Назначение |
|---|---|---|---|---|
| `features/server` | new | `ServerSwitcher` | `server.api.ts` (обёртка над `window.api.server`, `serverQueryOptions`), `use-server.ts`, `server-messages.ts` | Показ текущего сервера и его смена |
| `features/auth` | existing | `AuthGate`, … | без изменений | `AuthGate` вставляет `ServerSwitcher` в footer трёх экранов. Импорт из `features/server` идёт через её `index.ts`; так уже устроены связи между фичами CC (например `layouts` ↔ фичи) |

Структура `control-center/src/renderer/src/features/server/`: `index.ts`, `ServerSwitcher.tsx`, `server.api.ts`, `use-server.ts`, `server-messages.ts` и тесты рядом. В CC фичи плоские, без `model/` и `ui/`, как `features/auth`.

### UI-компоненты (page-local и shared)
| Component | Расположение (features/<f>/ui · components/ui · pages) | Props (основные) | Назначение |
|---|---|---|---|
| `ServerLine` | `ui-kit/src/auth/ServerLine.tsx` (перенос из `manager-helper/src/shared/auth/ui/ServerLine.tsx`) | `serverUrl`, `onChangeServer` | Строка «Сервер: host Изменить» |
| `ServerAddressDialog` | `ui-kit/src/auth/ServerAddressDialog.tsx` (new) | `open`, `value`, `defaultUrl`, `pending`, `error?: string`, `onChange`, `onSubmit`, `onReset`, `onOpenChange` | Модалка ввода адреса на `Dialog` и `Input`/`Button` из UI Kit |
| `ServerSwitcher` | `control-center/src/renderer/src/features/server/ServerSwitcher.tsx` (new) | — | Контейнер: данные из `use-server`, рендер `ServerLine` + `ServerAddressDialog`, сброс поля при открытии |

### Hooks (model)
| Hook | Расположение | Тип (state-хук / query options factory) | Возвращает |
|---|---|---|---|
| `serverQueryOptions` | `features/server/server.api.ts` | query options factory | `queryOptions({ queryKey: ['server'], queryFn: getServer })` |
| `useServer` | `features/server/use-server.ts` | state-хук (query + mutations) | `{ server, change(url), reset(), pending, errorCode }`; после успеха инвалидирует `['server']` |
| `serverErrorText` | `features/server/server-messages.ts` | функция | Текст по `code`/`status` (тексты из спеки) |

### Паттерны, которые нужно учесть при проектировании
- [x] Публичный API фичи только через `index.ts` (реэкспорт корневого UI-компонента)
- [x] Запросы к backend — через query options factory (`serverQueryOptions`), не голыми async-функциями
- [ ] Ошибки API нормализуются через `ApiError` — не применимо: ошибки приходят кодами IPC-контракта, тексты в `server-messages.ts`
- [ ] Для страницы с несколькими stateful-виджетами — `mediator/` — не применимо
- [x] Layout/контейнерные компоненты принимают именованные слоты (`footer` у экранов авторизации)
- [ ] Разделение `isInitialLoad` / `isRefreshing` — не применимо
- [x] Новые общие компоненты — в UI Kit (`ui-kit/src/auth/`), цвета и радиусы — токенами

---

## Diagrams

### 1. Domain Entity Interaction
`BackendEndpoint` 1—1 `BackendUrl`; `ChangeBackendServer` использует `BackendEndpoint`, `BackendUrlStorePort`, `ServerHealthPort`, `SessionTerminatorPort`→`AuthService`; потребители `AuthApiClient`, `cc-api forward`, `SwitchableNotifications` читают/подписываются на `BackendEndpoint`.
Miro link: `не создана — по решению пользователя (2026-12-09) диаграммы описаны текстом`

### 2. External Modules Interaction
Renderer (`ServerSwitcher`) → preload `server` bridge → IPC → `server-ipc` → `ChangeBackendServer` → (HTTP) старый бэкенд `POST /auth/logout`, новый бэкенд `GET /health`; файл `userData/backend-settings.json`; после смены — socket.io к новому бэкенду; `cc-api://backend/*` → новый бэкенд. Всё синхронно (request/response), кроме socket.io и события смены сессии auth → renderer.
Miro link: `не создана — по решению пользователя (2026-12-09) диаграммы описаны текстом`

### 3. Layer Interaction — от Controller до Response
`server:change(raw)` → `registerServerIpc` (валидация длины) → `ChangeBackendServer.change` → `BackendUrl.parse` (INVALID_URL) → сравнение с текущим (changed:false) → `ServerHealthPort.check` (UNREACHABLE / SERVER_ERROR) → `AuthService.endSessionForServerChange` (logout best-effort, wipe, событие сессии → renderer `useSessionReset`) → `BackendUrlStore.save` → `BackendEndpoint.set` → `SwitchableNotifications` пересоздаёт socket → ответ `{ ok: true, url, changed: true }` → renderer инвалидирует `['server']`, закрывает диалог.
Miro link: `не создана — по решению пользователя (2026-12-09) диаграммы описаны текстом`

---

## Confirmation Checklist
- [x] Названия entity/aggregate/VO согласованы
- [x] Названия и сигнатуры ключевых методов сервисов согласованы
- [x] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы
- [x] Диаграммы взаимодействия отражают ожидаемую реализацию
- [x] Пользователь подтвердил переход к tasks.md
