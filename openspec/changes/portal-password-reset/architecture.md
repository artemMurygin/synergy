# Architecture: portal-password-reset

## Scope

Бэкенд-модуль `backend/src/modules/auth`: новый агрегат `PasswordResetRequest`, публичная подача запроса с ограничением частоты, административные список, отклонение и сброс пароля, правка увольнения, новый `auth/contracts` с событием. Модуль `notifications`: тип `password-reset.requested`, цель `employee`, правило и подписчик. В `shared/logger` добавляется путь редактирования. Портал `portal/src`: публичная страница запроса, ссылка на экране входа, блок запросов, плашка и сброс в фиче `employees`, счётчик у пункта «Сотрудники» боковой панели (`features/shell` после change `portal-sidebar-navigation`). Модуль `telegram` код не меняет: для неизвестной цели он отправляет сообщение без ссылки (`infrastructure/telegram/messenger.channel.ts`).

---

## Backend — Domain Model

### Entities
| Name | Status (new/existing) | Aggregate root? | Ключевые поля | Назначение |
|---|---|---|---|---|
| `PasswordResetRequest` (`auth/domain/password-reset-request.ts`) | new | да | `id`, `userId`, `status`, `comment: PasswordResetComment \| null`, `createdAt`, `lastRequestedAt`, `closedAt \| null`, `closedBy \| null` | Запрос сотрудника на сброс пароля и его жизненный цикл |
| `User` (`auth/domain/user.ts`) | existing, меняется | да | `passwordHash`, `mustChangePassword`, `passwordChangedAt`, `isActive` | Новый метод `resetToTemporaryPassword` |
| `AuthSession` (`auth/domain/auth-session.ts`) | existing, без изменений | да | `userId`, `revokedAt` | Отзывается целиком через `AuthSessionRepository.revokeAllForUser` |
| `Notification` (`notifications/domain/notification.ts`) | existing, без изменений | да | `type`, `target` | Получает новый тип и цель через правило |

### Aggregates
| Aggregate | Root entity | Входит в состав (entities/VO) | Инварианты, которые защищает |
|---|---|---|---|
| PasswordResetRequest | `PasswordResetRequest` | `PasswordResetRequestStatus`, `PasswordResetComment` | Закрыть (`complete`/`reject`/`cancel`) и обновить (`touch`) можно только открытый запрос, иначе `PasswordResetRequestClosedError`. `closedBy` задан для `completed`/`rejected` и `null` для `cancelled`. Один открытый запрос на сотрудника: частичный уникальный индекс в БД, use-case блокирует открытый запрос `FOR UPDATE` |
| User | `User` | `PasswordHash`, `Login` | Сброс на временный пароль всегда ставит `mustChangePassword = true` и обновляет `passwordChangedAt` |

### Value Objects
| Name | Поля | Почему VO (immutable/self-validating) |
|---|---|---|
| `PasswordResetRequestStatus` (`auth/domain/password-reset-request-status.ts`, new) | `'open' \| 'completed' \| 'rejected' \| 'cancelled'` | Закрытое множество, разбор из строки БД, единственное место списка статусов |
| `PasswordResetComment` (`auth/domain/password-reset-comment.ts`, new) | `value: string` | Самопроверка: trim, ≤500 символов (`PASSWORD_RESET_COMMENT_MAX_LENGTH`), пустая строка → `null` через `PasswordResetComment.fromOptional` |
| `Login` (existing) | `value` | Невалидный формат при подаче запроса трактуется как неизвестный логин |
| `PasswordHash` (existing) | `value` | Без изменений |
| `NotificationTarget` (existing, меняется) | `type`, `id` | В `NOTIFICATION_TARGET_TYPES` добавляется `employee` |

### Services
| Service | Слой (application/domain/infrastructure) | Ответственность |
|---|---|---|
| `SubmitPasswordResetRequestUseCase` (new, `auth/application/submit-password-reset-request.use-case.ts`) | application | Подача запроса: поиск активного сотрудника, создание или `touch` в транзакции, публикация события только при создании, никаких ошибок домена наружу |
| `ListOpenPasswordResetRequestsUseCase` (new, `auth/application/list-open-password-reset-requests.use-case.ts`) | application | Страница открытых запросов с данными сотрудника, фильтр `employeeId` |
| `RejectPasswordResetRequestUseCase` (new, `auth/application/reject-password-reset-request.use-case.ts`) | application | Отклонение открытого запроса администратором |
| `ResetEmployeePasswordUseCase` (new, `auth/application/reset-employee-password.use-case.ts`) | application | Запрет самосброса, генерация и хэш пароля до транзакции; в транзакции отзыв сессий, `resetToTemporaryPassword`, закрытие открытого запроса; структурный лог без пароля |
| `DismissEmployeeUseCase` (existing, меняется) | application | После `setActive(false)` внутри `guard.run` отменяет открытый запрос |
| `LoginThrottler` (existing, меняется) | application | Необязательное пространство ключей адреса (`ip` по умолчанию, `reset-ip` для сброса); поведение входа не меняется |
| `PasswordGenerator` / `PasswordHasher` (existing ports) | domain port / infrastructure | Переиспользуются как в `ProvisionEmployee` |
| `PasswordResetRequestRepositoryPort` (new, `auth/domain/ports/password-reset-request-repository.port.ts`) / `PasswordResetRequestRepository` (`auth/infrastructure/password-reset-request.repository.ts`) | domain port / infrastructure | Чтение с блокировкой и сохранение агрегата; нарушение уникального индекса при вставке → `PasswordResetRequestAlreadyOpenError` |
| `PasswordResetRequestQueryPort` (new, `auth/domain/ports/password-reset-request-query.port.ts`) / `PasswordResetRequestQuery` (`auth/infrastructure/password-reset-request.query.ts`) | domain port / infrastructure | Read-модель `PasswordResetRequestView` (запрос + ФИО, логин, отдел сотрудника) одним запросом с `JOIN`, пагинация |
| `UserRepository`, `AuthSessionRepository`, `EmployeeQuery` (existing) | port / infrastructure | Без изменений сигнатур; `UserRepository.save` сохраняет новый хэш и флаг |
| `PasswordResetThrottlerGuard` (new, `auth/interface/http/password-reset-throttler.guard.ts`) | interface | `LoginThrottler.acquire` с subject `reset:login:<login>` и пространством `reset-ip`; `release` не вызывается |
| `AuthController` (existing, меняется) | interface | `POST /auth/password-reset-requests` (`@Public()`, `@HttpCode(202)`, guard выше) |
| `AdminPasswordResetRequestsController` (new, `auth/interface/http/admin-password-reset-requests.controller.ts`) | interface | `@Roles('admin')`: `GET /admin/password-reset-requests`, `POST /admin/password-reset-requests/:id/reject` |
| `AdminEmployeesController` (existing, меняется) | interface | `POST /admin/employees/:id/reset-password` (`@CurrentUser` → `actorId`) |
| `auth-error-status.ts` (existing, меняется) | interface | Новые коды → 404/409 |
| `PasswordResetRequestedEvent` (new, `auth/contracts/password-reset-requested.event.ts`) + `registerAuthEvents` (new, `auth/contracts/register-auth-events.ts`) | contracts | Событие `auth.password_reset_requested` `{ requestId, userId, requestedAt }`; регистрация в `DomainEventRegistry` из `AuthModule` по образцу `registerPortalEvents` |
| `PasswordResetRequestedRule` (new, `notifications/domain/password-reset-requested.rule.ts`) | domain | Черновики `password-reset.requested` для админов, кроме самого сотрудника; заголовок и текст без комментария |
| `PasswordResetRequestedSubscriber` (new, `notifications/application/password-reset-requested.subscriber.ts`) | application | Имя, логин и получатели через `UserDirectoryPort`, затем `CreateNotificationsUseCase.execute(event.id, drafts)`; регистрация в `notification-event-subscriptions.ts` |
| `UserDirectoryPort` / `UserDirectory` (existing, меняется) | domain port / infrastructure | Новый `listActiveAdminIds()` по образцу `listActiveDeveloperIds` |

Новые ошибки в `auth/domain/errors.ts` (коды в `AuthErrorCode`): `PasswordResetRequestNotFoundError` (`PASSWORD_RESET_REQUEST_NOT_FOUND`, 404), `PasswordResetRequestClosedError` (`PASSWORD_RESET_REQUEST_CLOSED`, 409), `EmployeeDismissedError` (`EMPLOYEE_DISMISSED`, 409), `OwnPasswordResetForbiddenError` (`OWN_PASSWORD_RESET_FORBIDDEN`, 409), внутренняя `PasswordResetRequestAlreadyOpenError` (наружу не выходит, ловится в `SubmitPasswordResetRequestUseCase`).

Имена портов нового кода — с суффиксом `Port`, адаптеры — без технологии (правило `code-style.md`), поэтому они отличаются от `PasswordResetRequestRepository` в design.md D1 и от старых портов модуля (`UserRepository`, `EmployeeQuery`), которые этот change не переименовывает. Валидация входа — существующим механизмом модуля (Zod-схемы в `auth.schemas.ts` / `admin.schemas.ts` + `ZodValidationPipe`); перевод модуля на `class-validator` вне scope.

БД: миграция `db/migrations/<NNN>_auth_password_reset_requests.sql`, где `NNN` — следующий свободный номер на момент реализации (`ls db/migrations | tail -1`; сейчас последняя — `045_vocal_ai_speech_analytics_indexes.sql`, `044` занял `portal-idea-form-v2`, поэтому план — `046_auth_password_reset_requests.sql`, как в design.md D2). Таблица `auth_password_reset_requests`, `UNIQUE (user_id) WHERE status = 'open'`, индекс `(status, created_at)`. `shared/logger/log-redact-paths.ts`: + `*.temporaryPassword`.

### Method Signatures (ключевые, по каждому сервису)
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| `PasswordResetRequest.open` | `{ id, userId, comment: PasswordResetComment \| null, now: Date }` | `PasswordResetRequest` | Новый запрос в статусе `open`, `createdAt = lastRequestedAt = now` |
| `PasswordResetRequest.restore` | `PasswordResetRequestProps` | `PasswordResetRequest` | Восстановление из БД |
| `PasswordResetRequest.touch` | `comment: PasswordResetComment \| null, now: Date` | `void` | Повторный запрос: `lastRequestedAt = now`, комментарий заменяется, если передан непустой |
| `PasswordResetRequest.complete` / `.reject` | `adminId: string, now: Date` | `void` | Закрытие администратором; не `open` → `PasswordResetRequestClosedError` |
| `PasswordResetRequest.cancel` | `now: Date` | `void` | Закрытие при увольнении, `closedBy = null` |
| `PasswordResetComment.fromOptional` | `raw: string \| undefined` | `PasswordResetComment \| null` | trim, пусто → `null`, >500 → `ArgumentInvalidError` |
| `User.resetToTemporaryPassword` | `hash: PasswordHash, now: Date` | `void` | Новый хэш, `mustChangePassword = true`, `passwordChangedAt = now` |
| `SubmitPasswordResetRequestUseCase.execute` | `{ login: string, comment?: string }` | `void` | Неизвестный, невалидный или уволенный логин → выход без записи; иначе транзакция: `findOpenByUserIdForUpdate` → `touch` или `open` + `save` + `events.publish([PasswordResetRequestedEvent])`; `PasswordResetRequestAlreadyOpenError` → повторное чтение и `touch` без события |
| `ListOpenPasswordResetRequestsUseCase.execute` | `{ limit: number, page: number, employeeId?: string }` | `{ items: PasswordResetRequestView[]; total: number }` | Только открытые, по `created_at` |
| `RejectPasswordResetRequestUseCase.execute` | `{ actorId: string, requestId: string }` | `PasswordResetRequestView` | 404 / 409 |
| `ResetEmployeePasswordUseCase.execute` | `{ actorId: string, userId: string }` | `{ employee: EmployeeView; temporaryPassword: string }` | `actorId === userId` → 409; нет сотрудника → 404; уволен → 409; иначе транзакция «сессии → пользователь → запрос» |
| `DismissEmployeeUseCase.execute` (existing) | `userId: string` | `EmployeeView` | + `findOpenByUserIdForUpdate` → `cancel(now)` → `save` |
| `LoginThrottler.acquire` (existing, меняется) | `subject: string, ip: string, ipKeySpace?: string` | `Promise<void>` | Ключи `[subject, '<ipKeySpace>:<ip>']`, по умолчанию `ip`; `RateLimitedError(retryAfterSeconds)` |
| `passwordResetSubject` (new, `auth/application/login-throttler.ts`) | `login: string` | `string` | `reset:login:<trim+lowercase>` |
| `PasswordResetRequestRepositoryPort.findOpenByUserIdForUpdate` | `userId: string` | `PasswordResetRequest \| null` | `FOR UPDATE` |
| `PasswordResetRequestRepositoryPort.findByIdForUpdate` | `id: string` | `PasswordResetRequest \| null` | `FOR UPDATE` |
| `PasswordResetRequestRepositoryPort.save` | `request: PasswordResetRequest` | `void` | Вставка или обновление по `id`; конфликт уникального индекса → `PasswordResetRequestAlreadyOpenError` |
| `PasswordResetRequestQueryPort.listOpen` | `{ limit, offset, employeeId? }` | `{ items: PasswordResetRequestView[]; total: number }` | Read-модель для списка |
| `PasswordResetRequestQueryPort.findById` | `id: string` | `PasswordResetRequestView \| null` | Ответ отклонения |
| `UserDirectoryPort.listActiveAdminIds` (new) | — | `string[]` | Активные пользователи с ролью `admin` |
| `PasswordResetRequestedRule.apply` | `event: PasswordResetRequestedEvent, employee: { fullName, login }, adminIds: string[]` | `NotificationDraft[]` | Цель `{ type: 'employee', id: userId }`, сотрудник исключён из получателей |
| `PasswordResetRequestedSubscriber.handle` | `event: DomainEvent` | `void` | Неизвестный сотрудник → `NotificationActorNotFoundError`; пустой список → выход |

HTTP-контракты (ответы — response-маппер в `users.responses.ts`):
- `POST /auth/password-reset-requests` `{ login, comment? }` → `202 { status: 'accepted' }`, `429` + `Retry-After`.
- `GET /admin/password-reset-requests?limit&page&employeeId` → `{ items: PasswordResetRequestResponse[], total, limit, page }`, где элемент — `{ id, employee: { id, login, fullName, department: { id, name } | null }, comment, createdAt, lastRequestedAt }`.
- `POST /admin/password-reset-requests/:id/reject` → `200 PasswordResetRequestResponse` (со `status`, `closedAt`).
- `POST /admin/employees/:id/reset-password` → `200 { employee: EmployeeResponse, temporaryPassword }` (форма ответа создания).

---

## Frontend — UI Model

### Pages
| Page | Route | Структура (ui / +model / +mediator) | Назначение |
|---|---|---|---|
| `ForgotPasswordPage` (new, `pages/ForgotPasswordPage.tsx`) | `/forgot-password` (публичный, рядом с `/login`; вошедший пользователь перенаправляется как на `LoginPage`) | ui + `useRequestPasswordReset` из `features/auth` | Форма «логин + комментарий», подтверждение, ошибки 429 / сеть |
| `LoginPage` (existing, меняется) | `/login` | ui | Ссылка «Забыли пароль?» с введённым логином в `state` |
| `EmployeesPage` (existing, меняется) | `/admin/employees` | ui + `use-employees.ts` | Над таблицей — `PasswordResetRequestsBlock` |
| `EmployeePage` (existing, меняется) | `/admin/employees/:id` | ui + `use-employee.ts` | Плашка `PasswordResetRequestBanner` при открытом запросе (только «Отклонить запрос»); `ResetPasswordAction` только внутри блока «Доступ» (`DismissAction`, слот `resetAction`), не передаётся для своей карточки (`isSelf`) и уволенного; `TemporaryPasswordDialog` после сброса |
| `EmployeeCreatePage` (existing, без изменений логики) | `/admin/employees/new` | ui | Продолжает использовать `TemporaryPasswordDialog` |
| `Shell` в `router.tsx` (existing, меняется) | — | композиция | Для `admin` выполняет `useQuery({ ...openPasswordResetRequestsCountQuery(), enabled: isAdmin })` и передаёт число пропсом `NavMenu` (`employeesCount`); ошибка → 0 |

### Features (переиспользуемые модули с бизнес-логикой)
| Feature | Статус (new/existing) | Публичный API (index.ts) | model/ (хуки, api.ts) | Назначение |
|---|---|---|---|---|
| `auth` | existing | + `useRequestPasswordReset`, тип `PasswordResetRequestInput` | `model/password-reset.api.ts` (`requestPasswordReset` — запрос без токена), `model/use-request-password-reset.ts`; в `auth.api.ts` — чтение `Retry-After` в `AuthError` (`retryAfterSeconds?`) | Публичная подача запроса |
| `employees` | existing | + `PASSWORD_RESET_REQUESTS_KEY`, `openPasswordResetRequestsQuery`, `openPasswordResetRequestsCountQuery`, `useResetPassword`, `useRejectPasswordResetRequest`, `PasswordResetRequestsBlock`, `PasswordResetRequestBanner`, `ResetPasswordAction`, тип `PasswordResetRequest` | `password-reset.api.ts`, `password-reset.queries.ts`, `password-reset.schema.ts`, `password-reset.errors.ts`, `use-reset-password.ts`, `use-reject-password-reset-request.ts` | Список, отклонение, сброс, однократный показ пароля |
| `shell` | existing (после `portal-sidebar-navigation`) | `NavMenu` получает проп `employeesCount?: number` | — | `NavMenu` → `SidebarNav`/`NavDrawer` → `NavSectionList`: проп `queueCount` заменяется на `counts: Partial<Record<string, number>>` по `item.to` (`/queue`, `/admin/employees`); `CountBadge` в развёрнутой панели и drawer, `compact` — метка на иконке свёрнутой; число входит в доступное имя ссылки. `shell` не импортирует `employees` |

### UI-компоненты (page-local и shared)
| Component | Расположение (features/<f>/ui · components/ui · pages) | Props (основные) | Назначение |
|---|---|---|---|
| `ForgotPasswordForm` | `pages/ForgotPasswordPage.tsx` (page-local) | `initialLogin`, `onSubmit`, `isPending`, `error` | Поля логина и комментария, счётчик символов, отправка |
| `PasswordResetRequestsBlock` | `features/employees/ui` | — (сам берёт `openPasswordResetRequestsQuery`) | Список открытых запросов: сотрудник, комментарий, время; «Открыть карточку», «Отклонить»; пусто → блок не рендерится; ошибка → сообщение, таблица работает |
| `PasswordResetRequestBanner` | `features/employees/ui` | `employeeId` | Плашка с комментарием и «Отклонить»; без открытого запроса не рендерится |
| `ResetPasswordAction` | `features/employees/ui` | `employee`, `onReset: (result: ResetPasswordResult) => void` | Кнопка «Сбросить пароль» рядом с «Уволить» и `ConfirmDialog`, ошибки 409 (`EMPLOYEE_DISMISSED`, `OWN_PASSWORD_RESET_FORBIDDEN`) |
| `DismissAction` (existing, меняется) | `features/employees/ui` | + `resetAction?: ReactNode` | Блок «Доступ»: слот для `ResetPasswordAction` в ряду действий активного сотрудника |
| `TemporaryPasswordDialog` (existing, меняется) | `features/employees/ui` | `login`, `password`, `onClose` + `title?`, `description?` (по умолчанию — тексты создания) | Однократный показ пароля с копированием; «Пароль сброшен» после сброса |
| `CountBadge` (existing, из `portal-sidebar-navigation`) | `features/shell/ui` | `count`, `compact?` | Переиспользуется для «Сотрудников» в `NavSectionList` |
| `Alert`, `Badge`, `Button`, `ConfirmDialog`, `Dialog` (existing) | `components/ui` | — | Новых компонентов UI Kit нет |

### Hooks (model)
| Hook | Расположение | Тип (state-хук / query options factory) | Возвращает |
|---|---|---|---|
| `useRequestPasswordReset()` | `features/auth/model/use-request-password-reset.ts` | мутация | `mutate({ login, comment? })`; ошибка `AuthError` с кодом `RATE_LIMITED` (+ `retryAfterSeconds`) / `UNAVAILABLE` |
| `openPasswordResetRequestsQuery({ employeeId?, page? })` | `features/employees/model/password-reset.queries.ts` | query options factory | `PasswordResetRequestsPage`, `refetchOnWindowFocus: true` |
| `openPasswordResetRequestsCountQuery()` | `features/employees/model/password-reset.queries.ts` | query options factory (`limit: 1`, `select: total`) | `number` |
| `useRejectPasswordResetRequest()` | `features/employees/model/use-reject-password-reset-request.ts` | мутация | инвалидирует `PASSWORD_RESET_REQUESTS_KEY`; 409 `PASSWORD_RESET_REQUEST_CLOSED` → сообщение и обновление списка |
| `useResetPassword(employeeId)` | `features/employees/model/use-reset-password.ts` | мутация | `{ employee, temporaryPassword }`; инвалидирует `PASSWORD_RESET_REQUESTS_KEY` и карточку (`refresh-employee.ts`) |

### Паттерны, которые нужно учесть при проектировании
- [x] Публичный API фичи только через `index.ts` (реэкспорт корневого UI-компонента)
- [x] Запросы к backend — через query options factory в `model/*.queries.ts` (`queryOptions({...})`), не голыми async-функциями
- [x] Ошибки API нормализуются через `ApiError` (`src/lib/errors.ts`); коды `PASSWORD_RESET_REQUEST_CLOSED`, `EMPLOYEE_DISMISSED`, `OWN_PASSWORD_RESET_FORBIDDEN` различаются по `code` в `password-reset.errors.ts`; публичный запрос — через `AuthError` фичи `auth`
- [x] Для страницы с несколькими stateful-виджетами — `mediator/`-компонент без условного рендера (не нужен: блок и плашка сами берут свой запрос, страница только размещает их)
- [x] Layout/контейнерные компоненты принимают именованные слоты: `AppLayout` со слотами `nav`/`body` из `portal-sidebar-navigation` не меняется, счётчик передаётся пропсом навигации
- [x] Разделение `isInitialLoad` / `isRefreshing`: обновление списка запросов (фокус окна, инвалидация) не скрывает уже отрисованный блок
- [x] Новые общие компоненты — в UI Kit приложения; здесь новых нет, цвета плашки и счётчика — токенами

---

## Diagrams

Miro MCP в этой сессии не авторизован, поэтому доска не создана; ниже текстовое описание связей (как в `archive/2026-11-15-add-featurer-catalog-roadmap`). Создание диаграмм в Miro — пункт Confirmation Checklist.

### 1. Domain Entity Interaction
Miro link: `не создана`

`User 1—0..1 PasswordResetRequest(open)` и `User 1—* PasswordResetRequest(закрытые)` по `userId`; `closedBy` ссылается на `User` администратора. `PasswordResetRequest` содержит VO `PasswordResetRequestStatus` и `PasswordResetComment`. `User 1—* AuthSession`: сброс отзывает все. Сброс меняет `User` (через `resetToTemporaryPassword`), `AuthSession` (отзыв) и `PasswordResetRequest` (`complete`) в одной транзакции; увольнение — `User.isActive`, `AuthSession`, `PasswordResetRequest.cancel`. `PasswordResetRequestedEvent` — факт создания запроса, источник `Notification(type password-reset.requested, target employee:userId)`.

### 2. External Modules Interaction
Miro link: `не создана`

Портал (SPA, без токена) → `POST /auth/password-reset-requests` → `auth` (Redis-счётчики через `LoginAttemptStore`, Postgres) → outbox (`PasswordResetRequestedEvent`, синхронно в транзакции) → `notifications` (`PasswordResetRequestedSubscriber`, асинхронно; `UserDirectoryPort` читает `auth_users`/роли) → каналы: realtime (control-center, manager-helper) и `telegram` (`MessengerChannel`, сообщение без ссылки и без комментария). Портал (admin) → `GET|POST /admin/password-reset-requests…`, `POST /admin/employees/:id/reset-password` → `auth`. Внутри портала: `router.tsx/Shell` → `employees` (`openPasswordResetRequestsCountQuery`) → проп `employeesCount` → `shell` (`NavMenu` → `NavSectionList`); `pages` → `employees`, `auth`.

### 3. Layer Interaction — от Controller до Response
Miro link: `не создана`

Подача: `PasswordResetThrottlerGuard` (`LoginThrottler.acquire(reset:login:<login>, ip, 'reset-ip')`, превышение → `RateLimitedError` → 429 + `Retry-After`) → `AuthController.requestPasswordReset` (Zod) → `SubmitPasswordResetRequestUseCase` → `UserRepository.findByLogin` → (неизвестный/уволенный → выход) → `tx.run`: `PasswordResetRequestRepositoryPort.findOpenByUserIdForUpdate` → `touch` | `open` → `save` (конфликт → повторное чтение + `touch`) → `DomainEventPublisherPort.publish` (только при создании) → `202 { status: 'accepted' }`.

Сброс: `AdminEmployeesController.resetPassword` (`@Roles('admin')`, `@CurrentUser`) → `ResetEmployeePasswordUseCase`: `actorId === userId` → `OwnPasswordResetForbiddenError`; `PasswordGenerator.generate` + `PasswordHasher.hash` → `tx.run`: `UserRepository.findById` (нет → `EmployeeNotFoundError` 404, `!isActive` → `EmployeeDismissedError` 409) → `AuthSessionRepository.revokeAllForUser` → `user.resetToTemporaryPassword` → `UserRepository.save` → `findOpenByUserIdForUpdate` → `complete(actorId)` → `save` → лог `password reset by admin` → `EmployeeQuery.findById` → `200 { employee, temporaryPassword }`.

Отклонение: `AdminPasswordResetRequestsController.reject` → `RejectPasswordResetRequestUseCase` → `tx.run`: `findByIdForUpdate` (нет → 404) → `reject(actorId)` (закрыт → 409) → `save` → `PasswordResetRequestQueryPort.findById` → `200`. Ошибки маппит `auth-error-status.ts`.

---

## Confirmation Checklist
- [x] Названия entity/aggregate/VO согласованы
- [x] Названия и сигнатуры ключевых методов сервисов согласованы (в том числе порты с суффиксом `Port` вместо `PasswordResetRequestRepository` из design.md)
- [x] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы (счётчик «Сотрудников» — проп `employeesCount` у `NavMenu` из `Shell` в `router.tsx`, `NavSectionList` обобщает `queueCount` в `counts`)
- [x] Диаграммы взаимодействия отражают ожидаемую реализацию; нужны ли диаграммы в Miro (Miro MCP не авторизован, сейчас текстовое описание)
- [x] Запрет администратору сбрасывать пароль самому себе (409 `OWN_PASSWORD_RESET_FORBIDDEN`, действие скрыто в своей карточке) — подтвердить
- [x] Уведомление администраторам о запросе уходит и в Telegram (без пароля и комментария, без ссылки) — подтвердить
- [x] Пользователь подтвердил переход к tasks.md
