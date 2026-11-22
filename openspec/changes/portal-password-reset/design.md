## Context

Мотивация — см. proposal.md («Why»). Что уже есть и на что опираемся:

- `backend/src/modules/auth`: временный пароль генерирует `PasswordGenerator` (`infrastructure/random-password-generator.ts`), хэширует `PasswordHasher` (argon2, медленно); единственный путь создания — `ProvisionEmployee`, его вызывает `CreateEmployeeUseCase` и возвращает `temporaryPassword` один раз. `User.createWithTemporaryPassword` ставит `mustChangePassword = true`, `User.changePassword` сбрасывает его. `DismissEmployeeUseCase` в одной операции вызывает `AuthSessionRepository.revokeAllForUser` и затем `UserRepository.setActive` (порядок «сессии, потом строка пользователя» уже выбран против дедлоков с `ChangePasswordUseCase`).
- Ограничение частоты входа — `LoginThrottler` (Redis-счётчики `LoginAttemptStore`, ключи `<subject>` и `ip:<ip>`, лимиты `LoginThrottlerLimits`), guard `LoginThrottlerGuard`; `RateLimitedError` превращается в 429 с `Retry-After`.
- `PasswordChangeGuard` проверяет `mustChangePassword` по claim `mcp` access-токена, поэтому выданный до сброса токен действует до истечения (как при увольнении).
- Outbox: `DomainEventPublisherPort.publish` внутри транзакции use-case'а (образец — `ReportBugUseCase`), события-контракты лежат в `<module>/contracts`, подписчики уведомлений — `notifications/application/*.subscriber.ts` + правило в `notifications/domain/*.rule.ts` (образец — `BugReportedSubscriber`/`BugReportedRule`). Каналы доставки (realtime, Telegram) подключаются к созданным уведомлениям без правок правил.
- Портал своих уведомлений не показывает; администраторские страницы — `EmployeesPage`, `EmployeePage` (блок «Доступ» — `features/employees/ui/DismissAction.tsx`, `isSelf` уже вычисляется), `EmployeeCreatePage`; диалог временного пароля уже вынесен в `features/employees/ui/TemporaryPasswordDialog.tsx`, заголовок «Сотрудник создан» в нём зашит. Навигация — боковая панель `features/shell` (change `portal-sidebar-navigation`): `NavMenu` → `SidebarNav`/`NavDrawer` → `NavSectionList`, счётчик `CountBadge` сейчас есть только у «Очереди» (`queueCount`). Вход — `features/auth` + `LoginPage`.
- Логгер редактирует `*.password`, но не `*.temporaryPassword`.

## Goals / Non-Goals

**Goals:**
- Запрос на сброс и сброс администратором как отдельные операции модуля `auth`, без изменения входа и смены пароля.
- Сброс атомарен: пароль, `mustChangePassword`, отзыв сессий и закрытие запроса — одна транзакция.
- Анти-перечисление логинов: одинаковый ответ и одинаковые лимиты для любых логинов.

**Non-Goals:**
- Самостоятельный сброс по ссылке/коду (email, Telegram), секретные вопросы.
- Немедленная инвалидация уже выданных access-токенов (живут до истечения, как при увольнении).
- Автозакрытие запроса, если сотрудник вспомнил пароль и вошёл, — администратор отклоняет вручную.
- Переход по уведомлению `password-reset.requested` в control-center / manager-helper и ссылка «Открыть сотрудника» в Telegram.
- Очистка старых закрытых запросов.
- Выравнивание времени ответа публичного эндпоинта для существующих и несуществующих логинов (см. Risks).

## Decisions

### D1. Запрос на сброс — агрегат `PasswordResetRequest` в модуле `auth`
Статусы `open | completed | rejected | cancelled`; поля: `id`, `userId`, `comment` (VO `PasswordResetComment`, trim, ≤500, пустое → null), `createdAt`, `lastRequestedAt`, `closedAt`, `closedBy` (id администратора, null для `cancelled`). Методы: `open(...)`, `touch(comment, now)` (повторный запрос), `complete(adminId, now)`, `reject(adminId, now)`, `cancel(now)`; закрытие не-`open` бросает `PasswordResetRequestClosedError` (→ 409 `PASSWORD_RESET_REQUEST_CLOSED`). Порт `PasswordResetRequestRepository` (`findOpenByUserIdForUpdate`, `findByIdForUpdate`, `save`) и read-порт `PasswordResetRequestQuery` (страница открытых запросов с данными сотрудника, фильтр по `userId`).
*Альтернатива:* отдельный модуль. Отклонена: запрос живёт рядом с `User` и сессиями, сброс закрывает его в той же транзакции; новый модуль дал бы межмодульную транзакцию.

### D2. Таблица и уникальность
Миграция `046_auth_password_reset_requests.sql` (последняя сейчас `045_vocal_ai_speech_analytics_indexes.sql`, `044` занял `portal-idea-form-v2`; перед реализацией перепроверить `ls db/migrations | tail -1`): таблица `auth_password_reset_requests` (`id uuid pk`, `user_id uuid not null references auth_users(id)`, `status text check`, `comment text null`, `created_at`, `last_requested_at`, `closed_at null`, `closed_by uuid null references auth_users(id)`), частичный уникальный индекс `UNIQUE (user_id) WHERE status = 'open'`, индекс `(status, created_at)` для списка. Откат: `DROP TABLE auth_password_reset_requests;`.
Гонка двух одновременных запросов: use-case в транзакции ищет открытый запрос `FOR UPDATE`; если его нет — вставка; нарушение уникального индекса ловится в репозитории и превращается в повторное чтение + `touch` (без события). Так событие и уведомление уходят ровно один раз.

### D3. Подача запроса: `SubmitPasswordResetRequestUseCase`, `POST /auth/password-reset-requests`
`@Public()`, Zod-схема `{ login: string 1..64 после trim, comment?: string ≤500 }`, ответ всегда `202 { status: 'accepted' }`. Use-case: `Login.of` (невалидный формат → тихо считается неизвестным), `UserRepository.findByLogin`; неизвестный или `!isActive` → выход без записи; иначе транзакция D2 и при создании — `events.publish([PasswordResetRequestedEvent])`. Исключения домена наружу не пробрасываются, кроме инфраструктурных (500 одинаково для всех).
Событие `auth.password_reset_requested` в новом `backend/src/modules/auth/contracts/password-reset-requested.event.ts`: `{ requestId, userId, requestedAt }`, агрегат — запрос; регистрация в реестре событий по образцу `register-portal-events.ts`.

### D4. Ограничение частоты: тот же `LoginThrottler`, отдельные ключи
Новый guard `PasswordResetThrottlerGuard` вызывает `LoginThrottler.acquire` с subject `reset:login:<login>`; ключ адреса параметризуется префиксом (`reset-ip:<ip>` вместо `ip:<ip>`) — добавляем необязательный параметр пространства ключей в `LoginThrottler` (по умолчанию прежнее поведение). `release()` не вызывается: учитывается каждый запрос. Лимиты — те же `LoginThrottlerLimits`.
*Альтернатива:* общие счётчики со входом. Отклонена: злоумышленник мог бы блокировать вход чужого логина запросами на сброс (и наоборот). *Альтернатива:* `@nestjs/throttler`. Отклонена: второй механизм ради одного эндпоинта.

### D5. Сброс: `ResetEmployeePasswordUseCase`, `POST /admin/employees/:id/reset-password`
Вход: `actorId` (из `@CurrentUser`), `userId`. Порядок: `actorId === userId` → `OwnPasswordResetForbiddenError` (409); генерация пароля и хэш **до** транзакции (argon2 медленный, как `credentials` в `ProvisionEmployee`); в транзакции: `findById` (нет → 404), `!isActive` → `EmployeeDismissedError` (409 `EMPLOYEE_DISMISSED`), `sessions.revokeAllForUser(userId)`, `user.resetToTemporaryPassword(hash, now)` (новый метод домена: hash, `mustChangePassword = true`, `passwordChangedAt`), `users.save`, открытый запрос `FOR UPDATE` → `complete(actorId, now)`. Ответ `200 { employee, temporaryPassword }` — та же форма, что у создания. Структурный лог `password reset by admin` с `adminId`, `employeeId`, `requestId?`, без пароля.
Самосброс запрещён, потому что отзыв всех сессий выбросит администратора из текущей сессии, а пароль он может сменить сам; это также страхует от сброса последнего администратора самому себе по ошибке.
Отдельный `ActiveAdminGuard` не нужен: роли и активность не меняются.

### D6. Отклонение и список: `RejectPasswordResetRequestUseCase`, `ListOpenPasswordResetRequestsUseCase`
Новый контроллер `AdminPasswordResetRequestsController` (`@Roles('admin')`, префикс `admin/password-reset-requests`): `GET /` (`limit`, `page` с нуля, `employeeId?` uuid → `{ items, total, limit, page }`), `POST /:id/reject` (200, возвращает закрытый запрос). Ошибки маппятся в существующем маппере ошибок auth. Отдельный эндпоинт вместо поля в `EmployeeResponse`, чтобы не менять контракт списка/карточки сотрудников (`user-administration` «Список и карточка» не меняется).

### D7. Увольнение отменяет открытый запрос
`DismissEmployeeUseCase` внутри уже существующего `guard.run` после `setActive(false)` вызывает `findOpenByUserIdForUpdate` → `cancel(now)`. Повторное увольнение — по-прежнему ранний выход.

### D8. Уведомление: правило `PasswordResetRequestedRule` + `PasswordResetRequestedSubscriber`
Тип `password-reset.requested` в `notification-type.ts`, цель `employee` в `NOTIFICATION_TARGET_TYPES` (id = `userId` сотрудника). Подписчик берёт имя через `UserDirectoryPort.findFullNameById` и логин через `findLoginById`, получателей — новым `UserDirectoryPort.listActiveAdminIds()` (реализация в `infrastructure/user-directory.ts` по образцу `listActiveDeveloperIds`), правило исключает самого сотрудника. Идемпотентность — общий механизм `CreateNotificationsUseCase` по `event.id`. Заголовок «Запрос на сброс пароля», текст «<ФИО> (<логин>) просит сбросить пароль. Откройте карточку сотрудника в портале». Комментарий не используется (пользовательский ввод без аутентификации не уходит в Telegram).
Telegram: форматтер сообщений для неизвестной цели отправляет заголовок и текст без ссылки — при реализации проверить, что цель `employee` не роняет форматтер (тест на сообщение).

### D9. Журналы
В `LOG_REDACT_PATHS` добавляется `*.temporaryPassword` (защищает ответы создания и сброса, если тело ответа когда-либо попадёт в лог). Тело публичного запроса (логин, комментарий) в лог не пишется — только факт запроса и результат throttling.

### D10. Портал
- Маршрут `/forgot-password` (публичный, рядом с `/login`), страница `ForgotPasswordPage`; API и мутация `useRequestPasswordReset` в `features/auth` (публичный запрос без токена, нормализация 429 в существующий `AuthErrorCode` `RATE_LIMITED`; секунды ожидания сейчас не читаются — добавляется чтение заголовка `Retry-After` (бэкенд его уже отдаёт и выставляет в `exposedHeaders`), экран входа не меняется). `LoginPage` передаёт введённый логин в `state` ссылки.
- `features/employees`: `password-reset.api.ts`, `password-reset.queries.ts` (`openPasswordResetRequestsQuery({ employeeId? })`, `refetchOnWindowFocus`), мутации `useResetPassword`, `useRejectPasswordResetRequest` (инвалидируют запросы и карточку), компоненты `PasswordResetRequestsBlock`, `PasswordResetRequestBanner` (только «Отклонить запрос»), `ResetPasswordAction`. Сброс есть только в блоке «Доступ»: `DismissAction` получает слот для `ResetPasswordAction`, `EmployeePage` передаёт его только для активного сотрудника и не своей карточки (`isSelf`). Существующий `TemporaryPasswordDialog` получает необязательные `title` и `description` («Пароль сброшен») и используется в обоих местах.
- Счётчик у «Сотрудников» в боковой панели: `features/shell` не получает нового импорта `employees` (фичи не импортируют друг друга; существующие `shell → auth/decision` не расширяем) — `Shell` в `router.tsx` выполняет `openPasswordResetRequestsCountQuery()` только для `admin` и передаёт число пропсом `NavMenu`, дальше через `SidebarNav`/`NavDrawer` в `NavSectionList`, где счётчик обобщается с «Очереди» на любой пункт (`CountBadge`, метка на иконке в свёрнутой панели, число в доступном имени ссылки).

## Risks / Trade-offs

- [Время ответа выдаёт существование логина: для активного сотрудника идёт транзакция и запись в outbox] → разница порядка миллисекунд при общем rate limit по IP и логину; перечисление логинов через это малоэффективно. Выравнивание отложено (Non-Goals).
- [Спам запросами на сброс засоряет уведомления администраторов] → одно открытое обращение на сотрудника и повторные запросы без уведомлений; лимиты как у входа.
- [Выданный до сброса access-token живёт до истечения] → короткий TTL access-токена; refresh-сессии отозваны сразу. Так же устроено увольнение.
- [Администратор передаёт пароль небезопасным каналом] → вне системы; временный пароль одноразовый по смыслу — требуется смена при первом входе.
- [Хранилище счётчиков недоступно → лимит не действует] → то же поведение, что у входа, с ошибкой в логе.
- [Номер миграции `046` может занять параллельный change] → перед реализацией перепроверить `ls db/migrations | tail -1` и взять следующий свободный.

## Migration Plan

1. Миграция создаёт пустую таблицу; данных переносить не нужно. Откат: `DROP TABLE auth_password_reset_requests;` и откат кода.
2. Бэкенд выкатывается раньше портала: новые эндпоинты не ломают старый портал. Клиенты уведомлений принимают новый тип цели без обновления.
3. Портал выкатывается после бэкенда; без бэкенда экран запроса получит 404 и покажет ошибку.
