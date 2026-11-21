# Architecture: portal-password-reset

## Scope

- Новый общий модуль `backend/src/shared/mail`: порт отправки писем, SMTP-адаптер на nodemailer, адаптер «отправка выключена», настройки.
- Бэкенд-модуль `backend/src/modules/auth`: агрегат `PasswordRecovery` (разовый пароль), публичный запрос восстановления с ограничением частоты, подписчик outbox, который выдаёт разовый пароль и отправляет письмо, вход по разовому паролю, аннулирование разового пароля при смене и сбросе, сброс пароля администратором, обязательный email в профиле, новый `auth/contracts` с событием.
- `shared/logger`: пути редактирования.
- `backend/docker-compose.yml`, `.env.example`: Mailpit и переменные `SMTP_*`.
- Портал `portal/src`: публичная страница восстановления, ссылка на экране входа; в фиче `employees` — обязательный email, пометка «Нет почты», сброс пароля в блоке «Доступ».
- Модули `notifications` и `telegram`, а также клиенты control-center и manager-helper не меняются.

---

## Backend — Domain Model

### Entities
| Name | Status (new/existing) | Aggregate root? | Ключевые поля | Назначение |
|---|---|---|---|---|
| `PasswordRecovery` (`auth/domain/password-recovery.ts`) | new | да | `userId` (id), `requestedAt`, `passwordHash: PasswordHash \| null`, `issuedAt \| null`, `expiresAt \| null`, `consumedAt \| null` | Последний запрос восстановления и разовый пароль сотрудника: интервал между письмами, срок действия, погашение |
| `User` (`auth/domain/user.ts`) | existing, меняется | да | `passwordHash`, `mustChangePassword`, `passwordChangedAt`, `isActive` | Новые методы `adoptRecoveryPassword`, `resetToTemporaryPassword` |
| `EmployeeProfile` (`auth/domain/employee-profile.ts`) | existing, меняется | да | `email: Email \| undefined` | Email обязателен при создании и после правки |
| `AuthSession` (`auth/domain/auth-session.ts`) | existing, без изменений | да | `userId`, `revokedAt` | Отзывается целиком через `AuthSessionRepository.revokeAllForUser` |

### Aggregates
| Aggregate | Root entity | Входит в состав (entities/VO) | Инварианты, которые защищает |
|---|---|---|---|
| PasswordRecovery | `PasswordRecovery` | `PasswordHash` | Одна запись на пользователя (PK `user_id`). Новый запрос принимается только по истечении интервала после `requestedAt`. `issue` перезаписывает хэш, срок и сбрасывает `consumedAt` (новый пароль заменяет прежний). Действующий = выдан, не погашен, `expiresAt > now`. `consume` и `revoke` делают пароль недействующим |
| User | `User` | `PasswordHash`, `Login` | `adoptRecoveryPassword` и `resetToTemporaryPassword` всегда ставят `mustChangePassword = true` и обновляют `passwordChangedAt` |
| EmployeeProfile | `EmployeeProfile` | `Email`, `PersonName` | При создании email задан. После `update` email задан; пустое значение в патче отклоняется |

### Value Objects
| Name | Поля | Почему VO (immutable/self-validating) |
|---|---|---|
| `Email` (existing, меняется) | `value` | `Email.optional` остаётся для чтения старых профилей; новые создание и правка используют `Email.of` (обязательный) |
| `RecoveryIdentifier` (new, `auth/domain/recovery-identifier.ts`) | `raw: string`, `asLogin(): Login \| null`, `asEmail(): Email \| null` | Разбор «логин или email» в одном месте: trim, ≤254, невалидный формат → `null` (без исключений, ради анти-перечисления) |
| `PasswordRecoveryPolicy` (new, `auth/domain/password-recovery-policy.ts`) | `ttlMs`, `cooldownMs`, `maxRequestAgeMs` | Значения из настроек, проверка на положительность; используется агрегатом и подписчиком |
| `Login`, `PasswordHash` (existing) | `value` | Без изменений |

### Services
| Service | Слой (application/domain/infrastructure) | Ответственность |
|---|---|---|
| `RequestPasswordRecoveryUseCase` (new, `auth/application/request-password-recovery.use-case.ts`) | application | Поиск активного сотрудника с email по логину, затем по email. Если почта выключена — выход. В транзакции: `findByUserIdForUpdate` → `request(now)` → `save` + `publish(PasswordRecoveryRequestedEvent)`. Ошибок домена наружу нет |
| `SendRecoveryPasswordSubscriber` (new, `auth/application/send-recovery-password.subscriber.ts`) | application | `isTransactional = false`. Проверки (активен, есть email, почта включена, запрос не старше 1 ч и последний). Генерация и хэш пароля → `issue` → `save` → `renderPasswordRecoveryMail` → `MailSenderPort.send`. `MailPermanentError` → `PermanentDeliveryError` |
| `AuthEventSubscriptions` (new, `auth/application/auth-event-subscriptions.ts`) | application | `DomainEventRegistry.subscribe(PASSWORD_RECOVERY_REQUESTED_EVENT_TYPE, subscriber)` |
| `renderPasswordRecoveryMail` (new, `auth/application/password-recovery-mail.ts`) | application (чистая функция) | Тема, текст и HTML письма на русском; срок в МСК |
| `LoginUseCase` (existing, меняется) | application | Если постоянный пароль не подошёл — проверка действующего разового. Если подошёл, в транзакции: отзыв сессий → `adoptRecoveryPassword` → `consume` |
| `ChangePasswordUseCase` (existing, меняется) | application | + `PasswordRecoveryRepositoryPort.revokeForUser(userId)` в транзакции смены |
| `ResetEmployeePasswordUseCase` (new, `auth/application/reset-employee-password.use-case.ts`) | application | Запрет самосброса, генерация и хэш до транзакции; в транзакции отзыв сессий, `resetToTemporaryPassword`, `revokeForUser`; структурный лог без пароля |
| `CreateEmployeeUseCase` / `ProvisionEmployee` / `UpdateEmployeeProfileUseCase` (existing, меняются) | application | Обязательный email через `EmployeeProfile` |
| `LoginThrottler` (existing, меняется) | application | Необязательное пространство ключей адреса (`ip` по умолчанию, `recovery-ip` для восстановления) |
| `PasswordGenerator` / `PasswordHasher` (existing ports) | domain port / infrastructure | Переиспользуются как в `ProvisionEmployee` |
| `PasswordRecoveryRepositoryPort` (new, `auth/domain/ports/password-recovery-repository.port.ts`) / `PasswordRecoveryRepository` (`auth/infrastructure/password-recovery.repository.ts`) | domain port / infrastructure | Чтение (с блокировкой и без), upsert, `revokeForUser`; конфликт PK при вставке → `PasswordRecoveryAlreadyExistsError` (внутренняя) |
| `UserProfileRepository` (existing, меняется) | port / infrastructure | + `findUserIdByEmail(email)` (без учёта регистра) |
| `AuthSettings` (existing, меняется) | port / infrastructure | + `passwordRecoveryTtlMs`, `passwordRecoveryCooldownMs` |
| `PasswordRecoveryThrottlerGuard` (new, `auth/interface/http/password-recovery-throttler.guard.ts`) | interface | `LoginThrottler.acquire(recoverySubject(identifier), ip, 'recovery-ip')`, без `release` |
| `AuthController` (existing, меняется) | interface | `POST /auth/password-recovery` (`@Public()`, `@HttpCode(202)`, guard выше) |
| `AdminEmployeesController` (existing, меняется) | interface | `POST /admin/employees/:id/reset-password` (`@CurrentUser` → `actorId`); схемы создания и правки — email обязателен |
| `auth-error-status.ts` (existing, меняется) | interface | `EMPLOYEE_DISMISSED`, `OWN_PASSWORD_RESET_FORBIDDEN` → 409, `EMAIL_REQUIRED` → 400 |
| `PasswordRecoveryRequestedEvent` (new, `auth/contracts/password-recovery-requested.event.ts`) + `registerAuthEvents` (new, `auth/contracts/register-auth-events.ts`) | contracts | Событие `auth.password_recovery_requested` `{ userId, requestedAt }`, без пароля; регистрация из `AuthModule` |
| `MailSenderPort` (new, `shared/mail/mail-sender.port.ts`) | port | `isEnabled()`, `send(MailMessage)`; ошибки `MailTemporaryError`, `MailPermanentError` (`shared/mail/mail-errors.ts`) |
| `SmtpMailSender` (new, `shared/mail/infrastructure/smtp-mail-sender.ts`) | infrastructure | nodemailer-транспорт, `logger: false`, классификация ошибок, лог `purpose` + `maskEmail(to)` + `messageId` |
| `DisabledMailSender` (new, `shared/mail/infrastructure/disabled-mail-sender.ts`) | infrastructure | `isEnabled() = false`, warn на каждое письмо |
| `MailSettings` / `MailModule` (new, `shared/mail/mail.settings.ts`, `shared/mail/mail.module.ts`) | infrastructure | Чтение `SMTP_*`/`MAIL_FROM` из `env.schema.ts`, выбор адаптера, предупреждение при старте |
| `maskEmail` (new, `shared/mail/mask-email.ts`) | shared | `ivanov@corp.ru` → `i***@corp.ru` |

Новые ошибки в `auth/domain/errors.ts` (коды в `AuthErrorCode`): `EmployeeDismissedError` (`EMPLOYEE_DISMISSED`, 409), `OwnPasswordResetForbiddenError` (`OWN_PASSWORD_RESET_FORBIDDEN`, 409), `EmailRequiredError` (`EMAIL_REQUIRED`, 400), внутренняя `PasswordRecoveryAlreadyExistsError` (наружу не выходит, ловится в `RequestPasswordRecoveryUseCase`).

Имена портов нового кода — с суффиксом `Port`, адаптеры — без технологии в имени, кроме `SmtpMailSender`: там технология и есть суть адаптера, рядом появится альтернативный `GraphMailSender`. Старые порты модуля (`UserRepository`, `UserProfileRepository`) change не переименовывает. Валидация входа — существующим механизмом модуля (Zod-схемы в `auth.schemas.ts` / `admin.schemas.ts` + `ZodValidationPipe`).

БД: миграция `db/migrations/<NNN>_auth_password_recoveries.sql`, где `NNN` — следующий свободный номер на момент реализации (сейчас последняя — `043`). Таблица `auth_password_recoveries (user_id uuid primary key references auth_users(id) on delete cascade, requested_at timestamptz not null, password_hash text, issued_at timestamptz, expires_at timestamptz, consumed_at timestamptz)`. Дополнительные индексы не нужны. `shared/logger/log-redact-paths.ts`: + `*.temporaryPassword`, `*.oneTimePassword`, `*.smtpPassword`. `env.schema.ts`: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM`, `PASSWORD_RECOVERY_TTL_MINUTES`, `PASSWORD_RECOVERY_COOLDOWN_SECONDS`.

### Method Signatures (ключевые, по каждому сервису)
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| `PasswordRecovery.start` | `{ userId, now: Date }` | `PasswordRecovery` | Первая запись, `requestedAt = now` |
| `PasswordRecovery.restore` | `PasswordRecoveryProps` | `PasswordRecovery` | Восстановление из БД |
| `PasswordRecovery.request` | `now: Date, policy: PasswordRecoveryPolicy` | `boolean` | `false`, если `now - requestedAt < cooldown`; иначе `requestedAt = now`, `true` |
| `PasswordRecovery.issue` | `hash: PasswordHash, now: Date, policy` | `void` | `passwordHash`, `issuedAt = now`, `expiresAt = now + ttl`, `consumedAt = null` |
| `PasswordRecovery.isActive` | `now: Date` | `boolean` | Хэш есть, `consumedAt = null`, `expiresAt > now` |
| `PasswordRecovery.consume` | `now: Date` | `void` | `consumedAt = now` |
| `PasswordRecovery.isLatestRequest` | `requestedAt: Date` | `boolean` | Проверка в подписчике, что событие относится к последнему запросу |
| `User.adoptRecoveryPassword` | `hash: PasswordHash, now: Date` | `void` | Хэш разового становится постоянным, `mustChangePassword = true`, `passwordChangedAt = now` |
| `User.resetToTemporaryPassword` | `hash: PasswordHash, now: Date` | `void` | Новый хэш, `mustChangePassword = true`, `passwordChangedAt = now` |
| `EmployeeProfile.create` | `{ ..., email: string }` | `EmployeeProfile` | `Email.of`, пусто → ошибка валидации |
| `EmployeeProfile.update` | `patch` | `EmployeeProfile` | Пустой email → ошибка валидации; итог без email → `EmailRequiredError` |
| `RecoveryIdentifier.parse` | `raw: string` | `RecoveryIdentifier` | `asLogin()` / `asEmail()` без исключений |
| `RequestPasswordRecoveryUseCase.execute` | `{ identifier: string }` | `void` | Неизвестный, уволенный, без email или почта выключена → выход. Иначе транзакция: `findByUserIdForUpdate` → `start` или `request` → `save` + `events.publish` (только если запрос принят) |
| `SendRecoveryPasswordSubscriber.handle` | `event: DomainEvent` | `void` | Проверки → `generate` → `hash` → `issue` → `save` → `send`; `MailTemporaryError` пробрасывается (повтор), `MailPermanentError` → `PermanentDeliveryError` |
| `renderPasswordRecoveryMail` | `{ firstName: string, login: string, password: string, expiresAt: Date }` | `{ subject, text, html }` | Шаблон на русском |
| `LoginUseCase.execute` (existing) | `rawLogin, password` | `TokenPair` | + ветка разового пароля (D5 design.md) |
| `ChangePasswordUseCase.execute` (existing) | без изменений | без изменений | + `recoveries.revokeForUser(userId)` |
| `ResetEmployeePasswordUseCase.execute` | `{ actorId: string, userId: string }` | `{ employee: EmployeeView; temporaryPassword: string }` | `actorId === userId` → 409; нет сотрудника → 404; уволен → 409; иначе транзакция «сессии → пользователь → разовый пароль» |
| `LoginThrottler.acquire` (existing, меняется) | `subject: string, ip: string, ipKeySpace?: string` | `Promise<void>` | Ключи `[subject, '<ipKeySpace>:<ip>']`, по умолчанию `ip` |
| `recoverySubject` (new, `auth/application/login-throttler.ts`) | `identifier: string` | `string` | `recovery:<trim+lowercase>` |
| `PasswordRecoveryRepositoryPort.findByUserId` / `findByUserIdForUpdate` | `userId: string` | `PasswordRecovery \| null` | Без блокировки (вход, подписчик) / `FOR UPDATE` (запрос) |
| `PasswordRecoveryRepositoryPort.save` | `recovery: PasswordRecovery` | `void` | Upsert по `user_id`; конфликт при вставке новой записи → `PasswordRecoveryAlreadyExistsError` |
| `PasswordRecoveryRepositoryPort.revokeForUser` | `userId: string` | `void` | `password_hash = null` (если строка есть) |
| `UserProfileRepository.findUserIdByEmail` (new) | `email: Email` | `string \| null` | `lower(email) = $1` |
| `MailSenderPort.isEnabled` | — | `boolean` | Настроен ли транспорт |
| `MailSenderPort.send` | `{ to, subject, text, html?, purpose }` | `Promise<{ messageId: string }>` | `MailTemporaryError` / `MailPermanentError` |

HTTP-контракты:
- `POST /auth/password-recovery` `{ identifier }` → `202 { status: 'accepted' }`, `429` + `Retry-After`, `400` при пустом или слишком длинном значении. Валидация формы на 400 не раскрывает существование учётной записи.
- `POST /admin/employees/:id/reset-password` → `200 { employee: EmployeeResponse, temporaryPassword }` (форма ответа создания), `404`, `409 EMPLOYEE_DISMISSED | OWN_PASSWORD_RESET_FORBIDDEN`.
- `POST /admin/employees` — `email` обязателен (400). `PATCH /admin/employees/:id` — пустой `email` → 400; итог без email → `400 EMAIL_REQUIRED`.

---

## Frontend — UI Model

### Pages
| Page | Route | Структура (ui / +model / +mediator) | Назначение |
|---|---|---|---|
| `ForgotPasswordPage` (new, `pages/ForgotPasswordPage.tsx`) | `/forgot-password` (публичный, рядом с `/login`; вошедший пользователь перенаправляется так же, как с `LoginPage`) | ui + `useRequestPasswordRecovery` из `features/auth` | Поле «Логин или email», одинаковый экран успеха, ошибки 429 / сеть |
| `LoginPage` (existing, меняется) | `/login` | ui | Ссылка «Забыли пароль?» с введённым логином в `state` |
| `ChangePasswordPage` (existing, без изменений) | — | — | Срабатывает после входа по разовому паролю (`mustChangePassword = true`) |
| `EmployeesPage` (existing, меняется) | `/admin/employees` | ui + `use-employees.ts` | Пометка `MissingEmailBadge` у сотрудников без email |
| `EmployeePage` (existing, меняется) | `/admin/employees/:id` | ui + `use-employee.ts` | Обязательный email в форме профиля; в блоке «Доступ» предупреждение «Нет рабочей почты», `ResetPasswordAction` (скрыт для своей карточки и уволенного), `TemporaryPasswordDialog` после сброса |
| `EmployeeCreatePage` (existing, меняется) | `/admin/employees/new` | ui | Email обязателен (схема формы), пояснение у поля; `TemporaryPasswordDialog` вынесен в фичу |

### Features (переиспользуемые модули с бизнес-логикой)
| Feature | Статус (new/existing) | Публичный API (index.ts) | model/ (хуки, api.ts) | Назначение |
|---|---|---|---|---|
| `auth` | existing | + `useRequestPasswordRecovery`, тип `PasswordRecoveryInput` | `model/password-recovery.api.ts` (`requestPasswordRecovery` — запрос без токена), `model/use-request-password-recovery.ts`; в `auth.api.ts` — чтение `Retry-After` в `AuthError` (`retryAfterSeconds?`) | Публичный запрос восстановления |
| `employees` | existing | + `useResetPassword`, `ResetPasswordAction`, `TemporaryPasswordDialog`, `MissingEmailBadge`, `NoEmailAccessNotice`, тип `ResetPasswordResult` | `password-reset.api.ts`, `password-reset.errors.ts`, `use-reset-password.ts`; правка `employee.schema.ts` (email обязателен в формах создания и правки, `EMAIL_REQUIRED` → ошибка поля) | Обязательный email, пометка «Нет почты», сброс пароля |
| `shell` | existing | без изменений | — | Бейджа у «Сотрудников» нет |

### UI-компоненты (page-local и shared)
| Component | Расположение (features/<f>/ui · components/ui · pages) | Props (основные) | Назначение |
|---|---|---|---|
| `ForgotPasswordForm` | `pages/ForgotPasswordPage.tsx` (page-local) | `initialIdentifier`, `onSubmit`, `isPending`, `error`, `retryAfterSeconds?` | Поле «Логин или email», отправка, блокировка на время `Retry-After` |
| `ForgotPasswordSuccess` | `pages/ForgotPasswordPage.tsx` (page-local) | — | Одинаковый текст успеха и «Вернуться ко входу» |
| `MissingEmailBadge` | `features/employees/ui` | — | Бейдж «Нет почты» с подсказкой |
| `NoEmailAccessNotice` | `features/employees/ui` | — | Предупреждение в блоке «Доступ» |
| `ResetPasswordAction` | `features/employees/ui` | `employee`, `onReset: (result: ResetPasswordResult) => void` | Кнопка и `ConfirmDialog`, ошибки 409 (`EMPLOYEE_DISMISSED`, `OWN_PASSWORD_RESET_FORBIDDEN`) |
| `TemporaryPasswordDialog` (existing, выносится) | `features/employees/ui` | `login`, `password`, `onClose`, `title?` («Сотрудник создан» / «Пароль сброшен») | Однократный показ пароля с копированием |
| `Alert`, `Badge`, `Button`, `ConfirmDialog`, `Dialog`, `Field` (existing) | `components/ui` | — | Новых компонентов UI Kit нет |

### Hooks (model)
| Hook | Расположение | Тип (state-хук / query options factory) | Возвращает |
|---|---|---|---|
| `useRequestPasswordRecovery()` | `features/auth/model/use-request-password-recovery.ts` | мутация | `mutate({ identifier })`; ошибка `AuthError` с кодом `RATE_LIMITED` (+ `retryAfterSeconds`) / `UNAVAILABLE` |
| `useResetPassword(employeeId)` | `features/employees/model/use-reset-password.ts` | мутация | `{ employee, temporaryPassword }`; инвалидирует карточку (`refresh-employee.ts`); 409 → `ApiError` с кодом |

### Паттерны, которые нужно учесть при проектировании
- [x] Публичный API фичи только через `index.ts` (реэкспорт корневого UI-компонента)
- [x] Запросы к backend — через query options factory в `model/*.queries.ts` (`queryOptions({...})`), не голыми async-функциями (новых запросов на чтение нет, только мутации)
- [x] Ошибки API нормализуются через `ApiError` (`src/lib/errors.ts`); коды `EMPLOYEE_DISMISSED`, `OWN_PASSWORD_RESET_FORBIDDEN`, `EMAIL_REQUIRED` различаются по `code`; публичный запрос — через `AuthError` фичи `auth`
- [x] `mediator/`-компонент для страницы с несколькими stateful-виджетами не нужен: сброс — локальное действие в блоке «Доступ»
- [x] Layout/контейнерные компоненты не меняются
- [x] Новые общие компоненты — в UI Kit приложения; здесь новых нет, цвета пометки «Нет почты» и предупреждения — токенами

---

## Diagrams

Miro MCP в этой сессии не авторизован, поэтому доска не создана; ниже текстовое описание связей (как в `archive/2026-11-15-add-featurer-catalog-roadmap`). Создание диаграмм в Miro — пункт Confirmation Checklist.

### 1. Domain Entity Interaction
Miro link: `не создана`

- `User 1—0..1 PasswordRecovery` по `userId` (PK = FK, каскадное удаление). `PasswordRecovery` хранит `PasswordHash` разового пароля и сроки.
- `User 1—0..1 EmployeeProfile`: `Email` профиля — адрес письма и второй ключ поиска при запросе.
- `User 1—* AuthSession`.
- Запрос восстановления меняет только `PasswordRecovery.requestedAt` и порождает `PasswordRecoveryRequestedEvent`. Подписчик меняет `PasswordRecovery` (`issue`).
- Вход по разовому паролю в одной транзакции меняет `AuthSession` (отзыв всех), `User` (`adoptRecoveryPassword`) и `PasswordRecovery` (`consume`).
- Смена пароля меняет `User` и `AuthSession` (прочие) и делает `PasswordRecovery.revoke`. Сброс администратором меняет `AuthSession` (все), `User` (`resetToTemporaryPassword`) и делает `PasswordRecovery.revoke`.

### 2. External Modules Interaction
Miro link: `не создана`

- Портал (SPA, без токена) → `POST /auth/password-recovery` → `auth`:
  - Redis-счётчики через `LoginAttemptStore`;
  - Postgres: `auth_users`, профили, `auth_password_recoveries`;
  - outbox: `PasswordRecoveryRequestedEvent`, синхронно в транзакции.
- Outbox relay (асинхронно, с повторами) → `auth/SendRecoveryPasswordSubscriber` → `shared/mail/MailSenderPort` → `SmtpMailSender` (nodemailer) → почтовый сервер: Exchange / Outlook в проде, Mailpit в разработке → ящик сотрудника.
- Сотрудник → портал `/login` → `POST /auth/login` → `auth/LoginUseCase` (ветка разового пароля) → `ChangePasswordPage` → `POST /auth/change-password`.
- Портал (admin) → `POST /admin/employees/:id/reset-password`, `POST|PATCH /admin/employees` (обязательный email) → `auth`.
- Внутри портала: `pages` → `features/auth`, `features/employees`. `notifications`, `telegram`, control-center и manager-helper не участвуют.

### 3. Layer Interaction — от Controller до Response
Miro link: `не создана`

**Запрос.**
1. `PasswordRecoveryThrottlerGuard`: `LoginThrottler.acquire(recovery:<id>, ip, 'recovery-ip')`; превышение → `RateLimitedError` → 429 + `Retry-After`.
2. `AuthController.requestPasswordRecovery` (Zod) → `RequestPasswordRecoveryUseCase` → `RecoveryIdentifier.parse` → `UserRepository.findByLogin` → (не найден) `UserProfileRepository.findUserIdByEmail` → `UserRepository.findById` → `UserProfileRepository.findByUserId`.
3. Выход, если пользователь не найден, неактивен, у него нет email или `!MailSenderPort.isEnabled()` (warn).
4. `tx.run`: `PasswordRecoveryRepositoryPort.findByUserIdForUpdate` → `start` | `request` (в интервале → выход) → `save` (конфликт → перечитать с блокировкой) → `DomainEventPublisherPort.publish`.
5. Ответ `202 { status: 'accepted' }`.

**Отправка.**
1. `OutboxRelay` → `SendRecoveryPasswordSubscriber.handle`: `UserRepository.findById`, `UserProfileRepository.findByUserId`, `PasswordRecoveryRepositoryPort.findByUserId`; проверки (активен, email, почта включена, `isLatestRequest`, возраст ≤ 1 ч).
2. `PasswordGenerator.generate` → `PasswordHasher.hash` → `recovery.issue` → `save` → `renderPasswordRecoveryMail` → `MailSenderPort.send`.
3. Успех → доставка отмечена. `MailTemporaryError` → повтор по `RetryPolicy`. `MailPermanentError` → `PermanentDeliveryError`.

**Вход по разовому паролю.**
1. `AuthController.login` (`LoginThrottlerGuard`) → `LoginUseCase`: `findByLogin` → `hasher.verify(passwordHash)` (неуспех) → `PasswordRecoveryRepositoryPort.findByUserId` → `isActive` → `hasher.verify(recovery.passwordHash)`.
2. `tx.run`: `AuthSessionRepository.revokeAllForUser` → `user.adoptRecoveryPassword` → `UserRepository.save` → `recovery.consume` → `save`.
3. Новая `AuthSession` → `AccessTokenService.sign({ mcp: true })` → `200 { access, expiresIn, mustChangePassword: true }`.

**Сброс администратором.**
1. `AdminEmployeesController.resetPassword` (`@Roles('admin')`, `@CurrentUser`) → `ResetEmployeePasswordUseCase`: `actorId === userId` → `OwnPasswordResetForbiddenError`.
2. `PasswordGenerator.generate` + `PasswordHasher.hash` → `tx.run`: `UserRepository.findById` (нет → `EmployeeNotFoundError` 404, `!isActive` → `EmployeeDismissedError` 409) → `AuthSessionRepository.revokeAllForUser` → `user.resetToTemporaryPassword` → `UserRepository.save` → `PasswordRecoveryRepositoryPort.revokeForUser`.
3. Лог `password reset by admin` → `EmployeeQuery.findById` → `200 { employee, temporaryPassword }`.
4. Ошибки маппит `auth-error-status.ts`.

---

## Confirmation Checklist
- [x] Названия entity/aggregate/VO согласованы (`PasswordRecovery`, `RecoveryIdentifier`, `PasswordRecoveryPolicy`)
- [x] Названия и сигнатуры ключевых методов сервисов согласованы (в том числе `MailSenderPort` в `shared/mail` и подписчик в `auth/application`)
- [x] Разовый пароль хранится отдельно и не блокирует прежний; вход по нему делает его постоянным, ставит `mustChangePassword` и отзывает все сессии; срок 1 ч, интервал между письмами 2 мин
- [x] Пароль генерируется в подписчике outbox (не хранится в открытом виде нигде), повторная попытка выдаёт новый пароль
- [x] Обязательный email: старые записи без email остаются, правка профиля требует email (400 `EMAIL_REQUIRED`); пометка «Нет почты» в списке и в блоке «Доступ»
- [x] Без SMTP: тот же 202, предупреждения в журнале при старте и на каждый пропуск; Mailpit в `backend/docker-compose.yml`
- [x] Запрет администратору сбрасывать пароль самому себе (409 `OWN_PASSWORD_RESET_FORBIDDEN`, кнопка скрыта в своей карточке и у уволенного)
- [x] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы
- [x] Диаграммы взаимодействия отражают ожидаемую реализацию; нужны ли диаграммы в Miro (Miro MCP не авторизован, сейчас текстовое описание)
- [x] Open Questions по Exchange решены пользователем: универсальный SMTP-адаптер, рабочий ящик пользователя, без ссылки в письме; тип Exchange уточняется у IT при развёртывании
- [x] `ui-design.md` переработан по списку выше
- [x] Пользователь подтвердил переход к tasks.md
