## Context

Мотивация — см. proposal.md («Why»). Что уже есть и на что опираемся:

- `backend/src/modules/auth`. Временный пароль генерирует `PasswordGenerator` (`infrastructure/random-password-generator.ts`), хэширует `PasswordHasher` (argon2, медленно). `User.createWithTemporaryPassword` ставит `mustChangePassword = true`, `User.changePassword` его сбрасывает. `LoginUseCase` сверяет один хэш `user.passwordHash`, а для неизвестного логина вызывает `verifyDummy`. `ChangePasswordUseCase` проверяет текущий пароль по `user.passwordHash` и отзывает прочие сессии. `DismissEmployeeUseCase` в одной операции вызывает `AuthSessionRepository.revokeAllForUser`, затем `UserRepository.setActive` (порядок «сессии, потом пользователь» выбран против дедлоков).
- Email живёт в профиле (`EmployeeProfile`, `UserProfileRepository`): VO `Email` (trim, lower-case, формат, ≤254), сейчас `Email.optional`, уникальность — `isEmailTaken`. `Login` допускает любые символы, в том числе `@`.
- Ограничение частоты — `LoginThrottler` (Redis-счётчики `LoginAttemptStore`, ключи `<subject>` и `ip:<ip>`, лимиты `LoginThrottlerLimits`). `RateLimitedError` превращается в 429 с `Retry-After`, заголовок есть в `exposedHeaders`.
- Outbox — `shared/outbox`. Это relay поверх Postgres: `DomainEventPublisherPort.publish` вызывается внутри транзакции use-case'а, у каждого подписчика свои повторы (`RetryPolicy`, `OUTBOX_MAX_ATTEMPTS=10`), есть `PermanentDeliveryError`, `RetryLaterDeliveryError` (пауза) и `EventSubscriber.isTransactional = false` (обработка вне транзакции отметки). Подписка — через `DomainEventRegistry.subscribe` в `*-event-subscriptions.ts` (образец — `MeetingChatEventSubscriptions`).
- SMTP и почтовых зависимостей в бэкенде нет. `backend/docker-compose.yml` поднимает postgres, redis, minio, prometheus и др.; почтового сервиса нет.
- Логгер редактирует `*.password`, но не `*.temporaryPassword`.
- Портал: `LoginPage`, `ChangePasswordPage` (обязательная смена), админские `EmployeesPage`, `EmployeePage` (блок «Доступ» с увольнением и возвратом), `EmployeeCreatePage` (диалог временного пароля).

## Goals / Non-Goals

**Goals:**
- Сотрудник с рабочей почтой сам восстанавливает доступ, без администратора.
- Запрос восстановления не позволяет третьему лицу навредить сотруднику: прежний пароль и сессии не трогаются, пока сотрудник не вошёл по разовому паролю.
- Ответ публичного эндпоинта не позволяет перебором узнать логины и email.
- Пароль в открытом виде не хранится нигде (БД, outbox, Redis, журналы).
- Отправка писем не зависит от провайдера, а письмо не теряется при кратковременной недоступности SMTP.
- Запасной путь — сброс администратором — для сотрудников без почты.

**Non-Goals:**
- Восстановление по ссылке с токеном, по коду или через Telegram; секретные вопросы.
- Уведомления администраторам о запросах восстановления, а также список и учёт запросов в админке.
- Обязательность email для уже существующих записей: миграция данных и заполнение email у старых сотрудников. Сидирование (`npm run seed:users`) email не требует.
- Немедленная инвалидация уже выданных access-токенов: они живут до истечения, как при увольнении.
- Выравнивание времени ответа публичного эндпоинта (см. Risks).
- Адаптер Microsoft Graph (только порт, который позволяет его добавить; см. Open Questions).
- HTML-вёрстка писем по дизайн-системе: письмо — простой текст плюс минимальный HTML.

## Decisions

### D1. Разовый пароль хранится отдельно от постоянного и не блокирует старый
Таблица `auth_password_recoveries` хранит по одной строке на пользователя: `user_id uuid pk references auth_users(id) on delete cascade`, `requested_at timestamptz not null`, `password_hash text null`, `issued_at timestamptz null`, `expires_at timestamptz null`, `consumed_at timestamptz null`. Агрегат `PasswordRecovery` в `auth/domain` с методами:
- `request(now, cooldown)` — возвращает `false`, если предыдущий запрос был меньше `cooldown` назад;
- `issue(hash, now, ttl)` — сохраняет хэш и срок действия, сбрасывает `consumed_at`;
- `isActive(now)` — пароль выдан, не погашен и `expires_at > now`;
- `consume(now)`;
- `revoke()` — `password_hash = null`.

Генерация разового пароля **не меняет** `User`: постоянный пароль действует, сессии не отзываются, `mustChangePassword` не трогается. Вход принимает либо постоянный пароль, либо действующий разовый (D5).

*Почему так.* Запросить восстановление может кто угодно, кто знает логин или email. Если бы запрос заменял пароль, ставил `mustChangePassword` или отзывал сессии, злоумышленник мог бы раз в 2 минуты разлогинивать сотрудника и делать его пароль недействительным. Получилась бы атака на доступность. Когда разовый пароль хранится отдельно, ничего не происходит, пока не предъявлен пароль из письма, то есть пока не доказан доступ к почте.

*Альтернатива A:* сразу заменять `passwordHash` разовым и ставить `mustChangePassword = true`, как в исходной формулировке. Отклонена: в этом случае в руках злоумышленника, который знает только логин, оказывается возможность блокировать вход и выкидывать сотрудника из сессий.

*Альтернатива B:* ссылка с одноразовым токеном вместо пароля. Отклонена по решению пользователя: обязательная смена пароля и `ChangePasswordPage` уже есть, а ссылка потребовала бы новый экран установки пароля. Кроме того, ссылки в корпоративной почте часто переписывают и предварительно открывают сканеры (Safe Links), что гасит одноразовые токены.

*Альтернатива C:* колонки `recovery_password_hash`/`recovery_expires_at` в `auth_users`. Отклонена: это засоряет агрегат `User` полями, которые нужны только восстановлению, а интервал между письмами всё равно требует хранить `requested_at`.

### D2. Срок действия разового пароля — 1 час, интервал между письмами — 2 минуты
`PASSWORD_RECOVERY_TTL_MINUTES` (по умолчанию 60) и `PASSWORD_RECOVERY_COOLDOWN_SECONDS` (по умолчанию 120) задаются в `env.schema.ts` и читаются через порт настроек модуля (`AuthSettings`). Срок отсчитывается от момента выдачи (`issued_at`, когда пароль сгенерирован перед отправкой), а не от запроса. Просроченный разовый пароль просто перестаёт приниматься (`isActive` = false), фоновая очистка не нужна: строка одна на пользователя и перезаписывается при следующем запросе. Срок 1 час выбрал пользователь: меньше окно, в котором утёкшее письмо опасно; если письмо прочитали позже — сотрудник просто запрашивает новое (интервал 2 минуты).

*TTL вписывается в текущую модель:* срок хранится в отдельной таблице (D1), `User` не меняется, поэтому от «запасного» решения без TTL отказываться не пришлось.

### D3. Запрос: `RequestPasswordRecoveryUseCase`, `POST /auth/password-recovery`
`@Public()`, `@HttpCode(202)`, Zod-схема `{ identifier: string 1..254 после trim }`, ответ всегда `202 { status: 'accepted' }`. Use-case:
1. Ищет пользователя. Сначала `Login.of(identifier)` → `UserRepository.findByLogin`. Если не найден и `Email.of(identifier)` проходит, то `UserProfileRepository.findUserIdByEmail` (новый метод, без учёта регистра) → `findById`. Невалидный формат считается «не найден».
2. Если пользователь не найден, `!isActive` или в профиле нет email — выход без записи.
3. Если `MailSenderPort.isEnabled()` = false — выход с предупреждением в журнале (D8), без записи.
4. Транзакция: `PasswordRecoveryRepositoryPort.findByUserIdForUpdate`, затем `recovery.request(now, cooldown)`. Если запрос внутри интервала — выход без изменений. Иначе `save` и `events.publish([PasswordRecoveryRequestedEvent])`.

Если две вставки идут одновременно, конфликт первичного ключа ловится в репозитории как «уже есть строка». Use-case перечитывает её с блокировкой и повторяет шаг 4, поэтому событие уходит один раз. Исключения домена наружу не пробрасываются, инфраструктурные дают 500 одинаково для всех.

Событие `auth.password_recovery_requested` лежит в новом `backend/src/modules/auth/contracts/password-recovery-requested.event.ts`: `{ userId, requestedAt }`, агрегат — `PasswordRecovery` (id = `userId`). Регистрация — `registerAuthEvents` из `AuthModule` по образцу `register-portal-events.ts`. Пароля в событии нет.

### D4. Ограничение частоты: тот же `LoginThrottler`, отдельные ключи
Новый guard `PasswordRecoveryThrottlerGuard` вызывает `LoginThrottler.acquire` с subject `recovery:<identifier trim+lowercase>` и пространством ключей адреса `recovery-ip` вместо `ip`. Для этого в `acquire` добавляется необязательный параметр, по умолчанию поведение прежнее. `release()` не вызывается, поэтому учитывается каждый запрос. Лимиты — те же `LoginThrottlerLimits`. Отдельно работает интервал между письмами (D1/D2): одно письмо на сотрудника за 2 минуты, даже если запросы идут с разных адресов и по разным идентификаторам (логин и email).

*Альтернатива:* общие счётчики со входом. Отклонена: запросами восстановления можно было бы блокировать вход чужого логина. *Альтернатива:* `@nestjs/throttler`. Отклонена: второй механизм ради одного эндпоинта.

### D5. Вход по разовому паролю — в `LoginUseCase`
`LoginUseCase.execute`:
1. Пользователь не найден → `verifyDummy` → `InvalidCredentialsError`.
2. `hasher.verify(user.passwordHash, password)` прошёл и `canSignIn` → обычный вход, как раньше.
3. Иначе, если `canSignIn`, загружается `PasswordRecovery`. Если `isActive(now)` и `hasher.verify(recovery.passwordHash, password)` прошёл, то в транзакции: `sessions.revokeAllForUser(userId)` → `user.adoptRecoveryPassword(recovery.passwordHash, now)` (новый метод домена: `passwordHash` ← хэш разового, `mustChangePassword = true`, `passwordChangedAt = now`) → `users.save` → `recovery.consume(now)` → `save`. После этого создаётся новая сессия с `mcp = true`.
4. Иначе `InvalidCredentialsError`.

Хэш разового пароля становится постоянным, поэтому `ChangePasswordUseCase` и `ChangePasswordPage` работают без изменений: «текущий пароль» — это пароль из письма. Повторный вход с ним до смены тоже проходит, через шаг 2, и снова требует смены. Прежний постоянный пароль после шага 3 больше не действует. Все прежние сессии отозваны, потому что предъявивший пароль из письма доказал доступ к почте, и старые сессии (возможно, чужие) нужно закрыть. Это даёт ту же гарантию, что и сброс администратором.

`LoginThrottler` для входа не меняется: неудачная попытка, в том числе с неверным разовым паролем, учитывается как раньше. Второй argon2-verify выполняется только у пользователя с действующим разовым паролем и только при неверном постоянном пароле.

*Альтернатива:* при входе по разовому оставлять старый пароль до смены. Отклонена: между входом и сменой было бы два действующих пароля, а `ChangePasswordUseCase` пришлось бы учить принимать «текущим» любой из них.

### D6. Аннулирование разового пароля
- `ChangePasswordUseCase`: после смены пароля вызывается `recoveries.revokeForUser(userId)` (в той же транзакции). Если сотрудник вспомнил пароль и сменил его, письмо больше не действует.
- `ResetEmployeePasswordUseCase` (D9): `revokeForUser` в транзакции сброса.
- При увольнении ничего делать не нужно: вход уволенного отклоняется по `canSignIn` до проверки разового пароля, а после возврата старое письмо скорее всего уже просрочено. Чтобы не трогать `DismissEmployeeUseCase`, при возврате сотрудника тоже ничего не делаем. Риск минимален, срок — 1 час.

### D7. Отправка письма — подписчик outbox `SendRecoveryPasswordSubscriber`
Подписчик лежит в `auth/application/send-recovery-password.subscriber.ts` и регистрируется в `auth/application/auth-event-subscriptions.ts`. `isTransactional = false`, потому что отправка письма — внешний побочный эффект. Шаги:
1. Загружает `User`, профиль и `PasswordRecovery`. Выход без письма, если пользователь не активен, нет email, отправка выключена, `event.requestedAt` старше 1 часа или у записи `requested_at` ≠ `event.requestedAt` (есть более новый запрос, письмо отправит его событие).
2. `PasswordGenerator.generate` → `PasswordHasher.hash`. Затем `recovery.issue(hash, now, ttl)` и `save`, до отправки: если письмо уйдёт, а сохранение упадёт, у сотрудника окажется неработающий пароль. Обратный исход (сохранили, отправка упала) безвреден: пароль никто не знает.
3. Рендер шаблона `renderPasswordRecoveryMail({ fullName, login, password, expiresAt })` (`auth/application/password-recovery-mail.ts`, чистая функция, русский текст, время в `Europe/Moscow`) → `MailSenderPort.send`.
4. Ошибки. Временная ошибка почты (`MailTemporaryError`) пробрасывается, и outbox повторяет попытку по `RetryPolicy`. Постоянная (`MailPermanentError`: аутентификация, отклонённый адрес) превращается в `PermanentDeliveryError`, повторов нет, в журнале error.

*Почему пароль генерируется в подписчике, а не в запросе.* Если бы пароль генерировался в запросе, его открытый вид пришлось бы положить в payload outbox (Postgres, хранится `OUTBOX_RETENTION_DAYS`) или в задачу BullMQ (Redis). Это пароль в открытом виде «на диске». Подписчик генерирует новый пароль на каждой попытке, и предыдущий хэш перезаписывается. Пароль, который не дошёл, никогда не действует. При at-least-once доставке (письмо ушло, но отметку доставки поставить не удалось) сотрудник может получить два письма, и действует последнее. Это приемлемо.

*Почему outbox, а не отдельная очередь BullMQ.* Outbox уже даёт атомарность с записью запроса, повторы по подписчику, паузы и постоянные отказы. Отдельная очередь писем потребовала бы второго механизма повторов и не дала бы атомарности. Общий почтовый outbox-канал для будущих писем можно сделать позже поверх того же `MailSenderPort`.

*Шаблон письма.*
- Тема: «Временный пароль для входа в портал».
- Текст: «Здравствуйте, <Имя>! Вы запросили восстановление пароля для входа в портал. Логин: <login>. Временный пароль: <password>. Пароль действует до <ДД.ММ.ГГГГ ЧЧ:ММ> (МСК). Войдите с ним в портал — система попросит задать новый пароль. Если вы не запрашивали восстановление пароля, просто проигнорируйте это письмо — ваш текущий пароль продолжает действовать.»
- Ссылки на портал в письме нет (решение пользователя), поэтому `PORTAL_URL` не нужен.

### D8. Модуль почты `backend/src/shared/mail`
- `MailSenderPort` (abstract class): `isEnabled(): boolean`, `send(message: MailMessage): Promise<{ messageId: string }>`. `MailMessage = { to: string; subject: string; text: string; html?: string; purpose: string }`, где `purpose` — метка для журнала, например `password-recovery`.
- Ошибки: `MailTemporaryError`, `MailPermanentError` (`shared/mail/mail-errors.ts`).
- `SmtpMailSender` (infrastructure, nodemailer): `createTransport({ host, port, secure, auth?, requireTLS: !secure && auth != null, logger: false, debug: false })`. Ошибки разбираются по `responseCode` и `code`: 535, 550–554, `EAUTH`, `EENVELOPE` → постоянная; 4xx, `ECONNECTION`, `ETIMEDOUT`, `ESOCKET` → временная.
- `DisabledMailSender`: `isEnabled() = false`; `send` пишет warn `mail not sent: SMTP is not configured` с `purpose` и `maskEmail(to)` и возвращает `{ messageId: 'disabled' }`.
- `MailModule` выбирает адаптер по `MailSettings`: включён, если заданы `SMTP_HOST` и `MAIL_FROM`. При старте пишет либо `info mail transport: smtp <host>:<port>`, либо `warn SMTP is not configured — emails are disabled`.
- Переменные в `env.schema.ts`: `SMTP_HOST?`, `SMTP_PORT` (по умолчанию 587), `SMTP_SECURE` (по умолчанию `false` → STARTTLS), `SMTP_USER?`, `SMTP_PASSWORD?`, `MAIL_FROM?` (например, `"Портал СИНЕРГИЯ" <portal@company.ru>`).
- Журнал: только `purpose`, `maskEmail(to)`, `messageId`, код ошибки. `subject/text/html` не логируются никогда. В `LOG_REDACT_PATHS` добавляются `*.temporaryPassword`, `*.oneTimePassword`, `*.SMTP_PASSWORD`/`*.smtpPassword`.

*Как разработчик видит, что SMTP не настроен:* warn при старте, warn на каждый пропущенный запрос (D3, шаг 3) и на каждое пропущенное письмо, а `.env.example` по умолчанию указывает на Mailpit. Публичный ответ не меняется (анти-перечисление). Отдельный health-индикатор не делаем: отсутствие почты — допустимая конфигурация.

*Альтернатива:* бросать ошибку при старте без SMTP. Отклонена: тогда у разработчиков без Mailpit и в стендах без почты не будет запускаться весь бэкенд.

### D9. Сброс администратором: `ResetEmployeePasswordUseCase`, `POST /admin/employees/:id/reset-password`
На входе `actorId` (из `@CurrentUser`) и `userId`. Порядок:
1. `actorId === userId` → `OwnPasswordResetForbiddenError` (409 `OWN_PASSWORD_RESET_FORBIDDEN`).
2. Генерация и хэш пароля **до** транзакции (argon2 медленный).
3. В транзакции: `findById` (нет → 404 `EMPLOYEE_NOT_FOUND`), `!isActive` → `EmployeeDismissedError` (409 `EMPLOYEE_DISMISSED`), `sessions.revokeAllForUser(userId)`, `user.resetToTemporaryPassword(hash, now)` (hash, `mustChangePassword = true`, `passwordChangedAt`), `users.save`, `recoveries.revokeForUser(userId)`.

Ответ `200 { employee, temporaryPassword }` — та же форма, что у создания. Структурный лог `password reset by admin` с `adminId` и `employeeId`, без пароля. Самосброс запрещён: отзыв всех сессий выбросил бы администратора, а свой пароль он может сменить сам. Это также страхует от того, чтобы последний администратор по ошибке сбросил пароль сам себе. Email для сброса не нужен.

### D10. Обязательный email
- `EmployeeProfile.create` требует `Email.of` (пустое значение → `ArgumentInvalidError` → 400). Zod-схема создания в `admin.schemas.ts` делает `email` обязательным.
- `EmployeeProfile.update(patch)`: если в `patch.email` пустая строка или `null` → 400. После применения патча `email === undefined` → `EmailRequiredError` (400 `EMAIL_REQUIRED`). Так правка профиля старого сотрудника без email требует его указать.
- `ReplaceEmployeeRolesUseCase`, `DismissEmployeeUseCase`, `RestoreEmployeeUseCase` профиль не валидируют и не меняются.
- БД: колонка email профиля остаётся nullable. Миграции данных нет, старые сотрудники без email продолжают работать.
- `EmployeeResponse` уже содержит `email`, поэтому пометку «Нет почты» портал вычисляет сам, без изменений контракта списка.
- Где видна пометка: бейдж «Нет почты» в строке списка «Сотрудники» (рядом с логином) и предупреждение в блоке «Доступ» карточки. В блоке «Доступ» — потому что там же действие «Сбросить пароль», единственный путь для такого сотрудника.

*Альтернатива:* `NOT NULL` в БД с заполнением заглушками. Отклонена: заглушки сломали бы уникальность и отправляли бы письма в никуда.

### D11. Локальная разработка: Mailpit
В `backend/docker-compose.yml` добавляется сервис:
- `mailpit`: `image: axllent/mailpit:<закреплённая версия>`, `ports: ["127.0.0.1:${MAILPIT_SMTP_PORT:-1025}:1025", "127.0.0.1:${MAILPIT_UI_PORT:-8025}:8025"]`, healthcheck по HTTP `/readyz`;
- у `app` в `environment`: `SMTP_HOST: mailpit`, `SMTP_PORT: "1025"`, `SMTP_SECURE: "false"`, `MAIL_FROM: portal@localhost`.

В `.env.example` для локального запуска без compose: `SMTP_HOST=localhost`, `SMTP_PORT=1025`, `MAIL_FROM=portal@localhost`. Ниже закомментированный пример Exchange Online: `SMTP_HOST=smtp.office365.com`, `SMTP_PORT=587`, `SMTP_SECURE=false`, `SMTP_USER`/`SMTP_PASSWORD` ящика-отправителя, `MAIL_FROM` = адрес этого ящика. Письма видны на `http://localhost:8025`.

### D12. Портал
- Маршрут `/forgot-password` (публичный, рядом с `/login`), страница `ForgotPasswordPage`. API и мутация `useRequestPasswordRecovery` в `features/auth`: публичный запрос без токена, 429 нормализуется в существующий `AuthErrorCode` `RATE_LIMITED`, добавляется чтение `Retry-After` в `AuthError.retryAfterSeconds`. Экран входа не меняется, кроме ссылки. `LoginPage` передаёт введённый логин в `state` ссылки.
- `features/employees`: схема форм создания и правки делает `email` обязательным; `MissingEmailBadge` в строке списка; предупреждение в блоке «Доступ»; `ResetPasswordAction` (кнопка + `ConfirmDialog`, скрыт для уволенного и своей карточки) и мутация `useResetPassword` (инвалидирует карточку). Диалог временного пароля выносится из `EmployeeCreatePage` в общий `TemporaryPasswordDialog`.
- Навигация (`features/shell`) не меняется.

## Risks / Trade-offs

- [Время ответа выдаёт, что учётная запись существует: для активного сотрудника с email идёт транзакция и запись в outbox] → это разница в миллисекунды при общем ограничении частоты по адресу и значению, перебирать так неэффективно. Выравнивание отложено (Non-Goals).
- [Почту сотрудника читает кто-то другой (общий ящик, пересылка)] → это равносильно компрометации учётной записи. Вне системы; письмо предупреждает «если это были не вы».
- [Письмо попадает в «Нежелательную почту» или режется фильтрами Exchange] → отправлять с настоящего ящика организации через её же сервер (SPF/DKIM совпадают). Экран успеха подсказывает проверить спам; запасной путь — администратор.
- [Отправка идёт с личного рабочего ящика пользователя] → при смене его пароля, отпуске с блокировкой или увольнении письма перестают уходить (в журнале ошибка SMTP, outbox помечает «не доставлено»). При смене пароля нужно обновить `SMTP_PASSWORD` в `.env`; со временем можно перейти на служебный ящик без изменения кода.
- [SMTP AUTH выключен в Exchange Online или Basic Auth для SMTP выводится Microsoft из эксплуатации] → нужно решение IT (см. Open Questions). Код не зависит от провайдера: замена — один адаптер `MailSenderPort` (OAuth2/XOAUTH2 в nodemailer или Microsoft Graph `sendMail`).
- [Повторная доставка outbox после успешной отправки → два письма] → действует последнее письмо. Выдача идемпотентна по `requested_at`, пароль из второго письма заменяет первый.
- [Долгая недоступность SMTP] → outbox повторяет попытки до `OUTBOX_MAX_ATTEMPTS`, после чего доставка «не доставлено», и это видно в метриках outbox. Запросы старше 1 часа не отправляются, чтобы не прислать пароль, о котором сотрудник уже забыл.
- [Выданный до входа по разовому паролю или до сброса access-token живёт до истечения] → короткий TTL access-токена, refresh-сессии отозваны сразу. Так же устроено увольнение.
- [Администратор передаёт временный пароль небезопасным каналом] → вне системы; при первом входе смена обязательна.
- [Хранилище счётчиков недоступно → лимит не действует] → поведение то же, что у входа, с ошибкой в журнале. Интервал между письмами в Postgres продолжает работать.
- [Номер миграции может занять параллельный change] → номер берётся при реализации (`ls db/migrations | tail -1`).

## Migration Plan

1. Миграция создаёт пустую таблицу `auth_password_recoveries`, переносить данные не нужно. Откат: `DROP TABLE auth_password_recoveries;` и откат кода.
2. Бэкенд выкатывается раньше портала. Обязательный email ломает только запросы создания и правки без email. Старый портал отправляет email, если администратор его ввёл; если нет, получит 400 и покажет ошибку. Это допустимо на время выкатки.
3. На стенде задаются `SMTP_*`/`MAIL_FROM`. Без них восстановление по почте молча не работает, в журнале предупреждения.
4. Портал выкатывается после бэкенда. Без бэкенда экран восстановления получит 404 и покажет ошибку.
5. После выкатки администраторы заполняют email у сотрудников с пометкой «Нет почты».

## Open Questions

- **Exchange / Outlook** — тип пока неизвестен, решено пользователем: делаем универсальный SMTP-адаптер с логином и паролем (`SMTP_HOST/PORT/SECURE/USER/PASSWORD`). При развёртывании уточнить у IT: для Exchange Online нужен включённый Authenticated SMTP для ящика (Basic Auth для SMTP Microsoft выводит из эксплуатации — тогда понадобится отдельный адаптер OAuth2/XOAUTH2 или Graph `Mail.Send`, порт не меняется); для on-premises — адрес SMTP или relay.
- **Ящик-отправитель** — решено пользователем: его рабочий ящик (`SMTP_USER` = `MAIL_FROM`). Учётные данные пользователь вводит в `.env` сам (безопасный ввод секрета). См. риск про смену пароля ящика.
- **Срок действия и интервал между письмами** — решено пользователем: 1 час и 2 минуты.
- **Адрес портала в письме** — решено пользователем: ссылки в письме нет.
