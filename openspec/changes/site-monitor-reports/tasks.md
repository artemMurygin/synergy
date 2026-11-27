Сокращение в путях: `sm/` = `backend/src/modules/site-monitor/`. DB-тесты запускаются с `PROGRAMS_ETL_TEST_ADMIN_URL` (см. `backend/CLAUDE.md`, раздел «Тесты»).

## 1. auth: право `site_monitor.read` в каталоге
> track: backend
> depends: —
> specs: access-control → «Каталог прав»
> arch: Entities/AccessRole / каталог прав
> files: backend/src/modules/auth/domain/access/permission-catalog.ts; backend/src/modules/auth/domain/access/*.spec.ts; backend/src/modules/auth/interface/http/roles-contract.spec.ts; portal/src/test/contract/*roles*.json; backend/src/modules/auth/README.md

- [x] 1.1 TDD: каталог содержит `site_monitor.read` без области; роль с `site_monitor.read` = `all` отвергается (400 `PERMISSION_UNKNOWN`/недопустимая область); `admin` получает право через `adminGrants()`; `employee` и `developer` по умолчанию его не имеют. Тесты: `auth/domain/access/permission-catalog.spec.ts`, `access-role.spec.ts`. Реализация: `permission-catalog.ts`. Готово, когда тесты green и typecheck проходит
- [x] 1.2 TDD: `GET /admin/permissions` отдаёт `site_monitor.read` без допустимых областей; обновить фикстуры контракта ролей (`UPDATE_CONTRACT=1`). Тесты: `auth/interface/http/roles-contract.spec.ts`. Реализация: фикстуры `portal/src/test/contract/`, строка каталога в `auth/README.md`. Готово, когда контракт-тест green

## 2. site-monitor, домен: value objects, `MonitorRun`, `DailyDigest`
> track: backend
> depends: —
> specs: site-monitor-ingest → «Загрузка снимков блоков»; site-monitor-ingest → «Публикация прогона»; site-monitor-telegram-digest → «Одна сводка на день»; site-monitor-reports → «Список карточек изменённых страниц»; site-monitor-reports → «Полная карточка «было / стало»»
> arch: Value Objects/ReportDate; Value Objects/RunStatus; Value Objects/ChangeTag; Value Objects/CardKey; Value Objects/BlockKey; Value Objects/ShotSide; Value Objects/ShotUnavailableReason; Value Objects/SitePath; Value Objects/RunHeader; Value Objects/DigestStatus; Value Objects/LinkPairs; Entities/MonitorRun; Entities/RunDraft; Entities/ChangeCard; Entities/ChangeBlock; Entities/BlockShot; Entities/DailyDigest; Aggregates/MonitorRun; Aggregates/DailyDigest; Services/Ошибки
> files: backend/src/modules/site-monitor/domain/**

- [x] 2.1 TDD: VO `ReportDate` (формат и реальность даты, `minusDays`, сравнение), `ChangeTag` (5 меток, `rank` 0/1/2, `isSubstantive`), `CardKey` (64 hex), `BlockKey` (`changed|added|removed:<n>`), `SitePath` (pathname из URL, `isWithin` по сегментам: `/about` ≠ `/about-us`, `section()` — первые два сегмента). Тесты: `sm/domain/*.spec.ts`. Реализация: `report-date.ts`, `change-tag.ts`, `card-key.ts`, `block-key.ts`, `site-path.ts`. Готово, когда тесты green и typecheck проходит
- [x] 2.2 TDD: `LinkPairs.from(links)` — пары по одинаковому тексту и разным адресам, остаток в `removed`/`added` (сценарий «Пары ссылок» из спеки). Тесты: `sm/domain/link-pairs.spec.ts`. Реализация: `link-pairs.ts`
- [x] 2.3 TDD: агрегат `MonitorRun` с `BlockShot`: создание в `uploading`; `acceptShot` только для `expected` и только в `uploading` (`ShotNotExpectedError`, `RunNotUploadingError`); `ShotSide` `old` недопустим у `added`, `new` — у `removed`; `publish` переводит в `published` и помечает незагруженные `not_uploaded`, возвращает `missingShots`; повторный `publish` опубликованного — без изменений; `supersede` только из `published`. Плюс `RunDraft`/`ChangeCard`/`ChangeBlock` с проверкой уникальности `card.key` в прогоне и `block.key` в карточке. Тесты: `sm/domain/monitor-run.spec.ts`, `run-draft.spec.ts`. Реализация: `monitor-run.ts`, `block-shot.ts`, `run-draft.ts`, `change-card.ts`, `errors.ts`
- [x] 2.4 TDD: агрегат `DailyDigest`: переходы `pending → sending → sent`, `sending → pending` (временный сбой), `sending → failed` с причиной, `pending → skipped` (`not_configured`); конечные статусы не меняются; резерв протухает по `staleBefore`. Тесты: `sm/domain/daily-digest.spec.ts`. Реализация: `daily-digest.ts`
- [x] 2.5 Порты домена (`site-monitor-run-repository.port.ts`, `daily-digest-repository.port.ts`, `shot-storage.port.ts`, `shot-url-signer.port.ts`, `site-monitor-access.port.ts`, `clock.port.ts`) по сигнатурам architecture.md, без тестов: только абстрактные классы. Готово, когда typecheck проходит

## 3. site-monitor: миграция 057, конфиг и env
> track: backend
> depends: —
> specs: site-monitor-reports → «Срок хранения»; site-monitor-ingest → «Аутентификация монитора»; access-control → «Каталог прав»
> arch: Services/SITE_MONITOR_CONFIG, SiteMonitorEnv
> files: backend/db/migrations/057_site_monitor.sql; backend/src/database/postgres/site-monitor-migration.spec.ts; backend/src/modules/site-monitor/site-monitor.config.ts; backend/src/modules/site-monitor/site-monitor.config.spec.ts; backend/src/shared/config/env.schema.ts; backend/src/shared/config/env.schema.spec.ts

- [x] 3.1 TDD: миграция `057_site_monitor.sql` по design.md D3 (все таблицы, CHECK, частичный уникальный индекс `run_date WHERE status='published'`, индексы `path` и `text_pattern_ops` из D11), строка `auth_role_permissions` `('admin', 'site_monitor.read', NULL)` через `system_key`; текст отката комментарием в начале файла (design.md, Migration Plan). Тесты на реальной БД: второй опубликованный прогон той же даты нарушает индекс, каскадное удаление прогона удаляет карточки/блоки/снимки, у `admin` есть строка права. Тесты: `src/database/postgres/site-monitor-migration.spec.ts`. Готово, когда тест green (или явно отмечено, что DB-тесты не прогнаны из-за недоступной БД)
- [x] 3.2 TDD: `SITE_MONITOR_CONFIG` (`defineModuleConfig`): лимиты тела 16 МБ и PNG 5 МБ, черновик 24 ч, снимки 90 дней, ссылка 1 ч, резерв сводки 2 мин, `pageSize` по умолчанию 20 / максимум 100, период ≤ 92 дня, расписание очистки; env: `SITE_MONITOR_INGEST_TOKEN` (опц., ≥ 32), `SITE_MONITOR_SHOT_URL_SECRET` (≥ 32, обязателен в production), `SITE_MONITOR_TELEGRAM_CHAT_ID` (опц., целое со знаком). Тесты: `site-monitor.config.spec.ts`, `env.schema.spec.ts`. Реализация: `site-monitor.config.ts`, `env.schema.ts`

## 4. site-monitor, persistence: запись прогона и сводок
> track: backend
> depends: 2, 3
> specs: site-monitor-ingest → «Загрузка модели прогона»; site-monitor-ingest → «Публикация прогона»; site-monitor-ingest → «Брошенные черновики»; site-monitor-telegram-digest → «Одна сводка на день»
> arch: Services/SiteMonitorRunRepository (порт SiteMonitorRunRepositoryPort); Services/DailyDigestRepository (порт)
> files: backend/src/modules/site-monitor/infrastructure/persistence/**

- [x] 4.1 TDD: `SlonikSiteMonitorRunRepository.createDraft` — прогон, карточки, страницы, блоки, снимки, новые/удалённые страницы, надёжность одной транзакцией пакетными вставками (309 карточек укладываются в разумное время, без запроса на строку); `findById`, `findPublishedByDate`, `save` (статус, `published_at`, снимки), `deleteRun`, `findStale`. Тесты на реальной БД: `slonik-site-monitor-run.repository.spec.ts`. Реализация: `slonik-site-monitor-run.repository.ts`
- [x] 4.2 TDD: `SlonikDailyDigestRepository`: `createIfAbsent` (`ON CONFLICT DO NOTHING`), `reserve` (условный `UPDATE … RETURNING`: `pending` или протухший `sending`), `save`. Два параллельных `reserve` — только один получает сводку. Тесты на реальной БД: `slonik-daily-digest.repository.spec.ts`. Реализация: `slonik-daily-digest.repository.ts`

## 5. site-monitor, application: приём и публикация
> track: backend
> depends: 2
> specs: site-monitor-ingest → «Загрузка модели прогона»; site-monitor-ingest → «Загрузка снимков блоков»; site-monitor-ingest → «Публикация прогона»
> arch: Services/CreateRunUploadUseCase; Services/mapMonitorReport; Services/UploadBlockShotUseCase; Services/PublishRunUseCase; Services/registerSiteMonitorEvents
> files: backend/src/modules/site-monitor/application/**; backend/src/modules/site-monitor/contracts/**

- [x] 5.1 TDD: `mapMonitorReport` — тело → `RunDraft`: `tag_rank`, `search_text` (lower: названия и адреса страниц, описание, заголовки и label блоков, строки «было / стало»), `path` страниц, `summary_source` (`none`, если описания нет), `expected`-снимки и `unavailable` из `screenshots`, описания без карточки игнорируются; `cmsOnly`/`programLists`/`cards[].cms` не попадают. Тесты: `sm/application/map-monitor-report.spec.ts` (фикстура `sm/application/__fixtures__/monitor-report.sample.json`: 3 карточки, новые и удалённые страницы, надёжность — форма как у `buildModel` 26.11). Реализация: `map-monitor-report.ts`
- [x] 5.2 TDD: `CreateRunUploadUseCase` — сохраняет черновик через порт и возвращает `{ uploadId, date, expectedShots }`; нарушение доменных правил → `InvalidMonitorReportError` со списком первых нарушений. Тесты: `create-run-upload.use-case.spec.ts` (test doubles в `sm/application/test-doubles.ts`). Реализация: `create-run-upload.use-case.ts`
- [x] 5.3 TDD: `UploadBlockShotUseCase` — проверка PNG по сигнатуре (`InvalidShotImageError`), ожидаемость и статус прогона, `ShotStoragePort.put` под `site-monitor/<runId>/<cardKey>/<blockKey>-<side>.png`, повторная загрузка заменяет. Тесты: `upload-block-shot.use-case.spec.ts`. Реализация: `upload-block-shot.use-case.ts`
- [x] 5.4 TDD: `PublishRunUseCase` — в транзакции вытесняет прежний опубликованный прогон дня, публикует, пишет событие `site_monitor.run_published { runId, date, firstPublication }`; повторный вызов — тот же результат без события; `publish` заменённого → `RunNotUploadingError`; после транзакции удаляет вытесненный прогон и его снимки (ошибка удаления не валит ответ, пишется в лог). Регистрация события — `contracts/register-site-monitor-events.ts`. Тесты: `publish-run.use-case.spec.ts`, `contracts/register-site-monitor-events.spec.ts`. Реализация: `publish-run.use-case.ts`

## 6. site-monitor, приём: хранилище, guard, парсеры, контроллер
> track: backend
> depends: 4, 5
> specs: site-monitor-ingest → «Аутентификация монитора»; site-monitor-ingest → «Загрузка модели прогона»; site-monitor-ingest → «Загрузка снимков блоков»; site-monitor-ingest → «Публикация прогона»
> arch: Services/ShotStorage (порт ShotStoragePort); Services/SiteMonitorIngestGuard; Services/Парсеры тела; Services/Zod-схемы; Services/SiteMonitorIngestController; Services/siteMonitorErrorStatus
> files: backend/src/modules/site-monitor/infrastructure/s3/**; backend/src/modules/site-monitor/interface/**; backend/src/shared/http/configure-http.ts; backend/src/shared/http/configure-http.spec.ts

- [x] 6.1 TDD: `S3ShotStorage` поверх `ObjectStoragePort` из `FilesModule`: `put` с лимитом 5 МБ, `get`, `deleteRunPrefix`. Тесты: `sm/infrastructure/s3/s3-shot-storage.spec.ts` (фейк `ObjectStoragePort`). Реализация: `s3-shot-storage.ts`
- [x] 6.2 TDD: `SiteMonitorIngestGuard` — Bearer = `SITE_MONITOR_INGEST_TOKEN`, `timingSafeEqual`; нет/неверный/JWT сотрудника → 401; токен не задан → 503 `SITE_MONITOR_INGEST_DISABLED`; токен не попадает в логи (редакция заголовка). Плюс в `configure-http`: JSON-парсер 16 МБ с `inflate` и raw `image/png` 5 МБ только для префикса `/site-monitor/ingest`, глобальный лимит не меняется. Тесты: `sm/interface/http/site-monitor-ingest.guard.spec.ts`, `shared/http/configure-http.spec.ts`. Реализация: `site-monitor-ingest.guard.ts`, `configure-http.ts`
- [x] 6.3 TDD: `ingest.schemas.ts` (Zod `schemaVersion: 1`, `strip` лишних полей, пути ошибок) и `SiteMonitorIngestController`: `POST /site-monitor/ingest/reports` (201/400 `SITE_MONITOR_INVALID_RUN`/413), `PUT …/reports/:uploadId/shots/:cardId/:blockKey/:side` (204/400/404/409), `POST …/reports/:uploadId/publish` (200/404/409); `siteMonitorErrorStatus`. Тесты: `site-monitor-ingest.controller.spec.ts` (Nest testing module, gzip-тело, тело > 16 МБ). Реализация: `site-monitor-ingest.controller.ts`, `ingest.schemas.ts`, `site-monitor-error-status.ts`

## 7. site-monitor, чтение: query за день
> track: backend
> depends: 3
> specs: site-monitor-reports → «Список прогонов»; site-monitor-reports → «Отчёт за день»; site-monitor-reports → «Список карточек изменённых страниц»; site-monitor-reports → «Полная карточка «было / стало»»; site-monitor-reports → «Новые и удалённые страницы»; site-monitor-reports → «Надёжность проверки»
> arch: Services/SiteMonitorReportQuery (порт SiteMonitorReportQueryPort)
> files: backend/src/modules/site-monitor/application/ports/site-monitor-report-query.port.ts; backend/src/modules/site-monitor/application/views/**; backend/src/modules/site-monitor/infrastructure/persistence/slonik-site-monitor-report.query.ts; backend/src/modules/site-monitor/infrastructure/persistence/slonik-site-monitor-report.query.spec.ts

- [x] 7.1 TDD: порт `SiteMonitorReportQueryPort` и view-типы; `listRuns` (курсор `before`, только `published`), `findPublishedRun(date | latest)`, `overview` (вкладки, 5 меток с нулями, разделы, доля описаний). Тесты на реальной БД: `slonik-site-monitor-report.query.spec.ts` (черновик и заменённый прогон не видны). Реализация: `slonik-site-monitor-report.query.ts`
- [x] 7.2 TDD: `listCards` — фильтры `tags`, `substantive`, `section` (EXISTS по страницам, экранирование `LIKE`), `q` (`ILIKE` по `search_text`), порядок `tag_rank, position`, `total`/`totalAll`; `getCard` (страницы, блоки, снимки). Тесты: тот же файл, сценарии из спеки «Только содержательные», «Поиск по тексту блока», «Фильтр по разделу», «Порядок». Реализация: тот же файл
- [x] 7.3 TDD: `listAddedPages`, `listRemovedPages` (фильтры `section`/`q`/`reason`, агрегаты `sections`/`reasons` без учёта фильтров, сортировка раздел → адрес), `reliability`. Тесты: тот же файл. Реализация: тот же файл

## 8. site-monitor, чтение: use case'ы, доступ, снимки по ссылке
> track: backend
> depends: 2, 7
> specs: site-monitor-reports → «Доступ к отчётам»; site-monitor-reports → «Список прогонов»; site-monitor-reports → «Отчёт за день»; site-monitor-reports → «Список карточек изменённых страниц»; site-monitor-reports → «Полная карточка «было / стало»»; site-monitor-reports → «Новые и удалённые страницы»; site-monitor-reports → «Надёжность проверки»; site-monitor-reports → «Выдача снимка блока»
> arch: Services/loadReadableActor; Services/ListRunsUseCase; Services/GetRunOverviewUseCase; Services/ListChangeCardsUseCase; Services/GetChangeCardUseCase; Services/ListAddedPagesUseCase, ListRemovedPagesUseCase; Services/GetReliabilityUseCase; Services/OpenBlockShotUseCase; Services/ShotUrlSigner (порт ShotUrlSignerPort); Services/SiteMonitorAccess (порт SiteMonitorAccessPort)
> files: backend/src/modules/site-monitor/application/*.use-case.ts; backend/src/modules/site-monitor/application/load-readable-actor.ts; backend/src/modules/site-monitor/application/errors.ts; backend/src/modules/site-monitor/infrastructure/jwt/**; backend/src/modules/site-monitor/infrastructure/auth/**

- [x] 8.1 TDD: `loadReadableActor` + `AccessScopeSiteMonitorAccess` (через `ACCESS_SCOPE_RESOLVER.effective`): без права → `SiteMonitorAccessDeniedError`; снятие роли действует на следующий вызов. Тесты: `load-readable-actor.spec.ts`, `sm/infrastructure/auth/access-scope-site-monitor-access.spec.ts`. Реализация: `load-readable-actor.ts`, `access-scope-site-monitor-access.ts`
- [x] 8.2 TDD: `ListRunsUseCase`, `GetRunOverviewUseCase` (`latest`, `RunNotFoundError`), `ListChangeCardsUseCase`, `ListAddedPagesUseCase`, `ListRemovedPagesUseCase`, `GetReliabilityUseCase` — проверка доступа и делегирование query-порту, валидация `pageSize`/`q` (2–200). Тесты: `read.use-cases.spec.ts` (fake query). Реализация: по файлу на use case
- [x] 8.3 TDD: `JwtShotUrlSigner` (HS256 на `SITE_MONITOR_SHOT_URL_SECRET`, срок 1 ч, поддельный/истёкший → `null`) и `GetChangeCardUseCase`: `LinkPairs`, снимки → `{ url, expiresAt }` / `{ unavailable }` / `null` (у `added` нет `old`, у `removed` нет `new`), `CardNotFoundError`. Тесты: `sm/infrastructure/jwt/jwt-shot-url-signer.spec.ts`, `get-change-card.use-case.spec.ts`. Реализация: `jwt-shot-url-signer.ts`, `get-change-card.use-case.ts`
- [x] 8.4 TDD: `OpenBlockShotUseCase` — токен → строка снимка → поток из `ShotStoragePort`; истёкший, поддельный, снимок вытесненного прогона, `expired` → `ShotNotFoundError`. Тесты: `open-block-shot.use-case.spec.ts`. Реализация: `open-block-shot.use-case.ts`

## 9. site-monitor, HTTP чтения и контракт для портала
> track: backend
> depends: 6, 8
> specs: site-monitor-reports → «Доступ к отчётам»; site-monitor-reports → «Список прогонов»; site-monitor-reports → «Отчёт за день»; site-monitor-reports → «Список карточек изменённых страниц»; site-monitor-reports → «Полная карточка «было / стало»»; site-monitor-reports → «Новые и удалённые страницы»; site-monitor-reports → «Надёжность проверки»; site-monitor-reports → «Выдача снимка блока»
> arch: Services/SiteMonitorReportsController; Services/SiteMonitorShotsController; Services/Zod-схемы; Services/siteMonitorErrorStatus
> files: backend/src/modules/site-monitor/interface/http/site-monitor-reports.controller.ts; backend/src/modules/site-monitor/interface/http/site-monitor-shots.controller.ts; backend/src/modules/site-monitor/interface/http/reports.schemas.ts; backend/src/modules/site-monitor/interface/http/*.spec.ts; backend/src/modules/site-monitor/interface/site-monitor-error-status.ts; portal/src/test/contract/site-monitor-*.json

- [x] 9.1 TDD: `SiteMonitorReportsController` — 7 эндпоинтов `GET /site-monitor/runs…` (JWT, 401/403/404/400), Zod query (`tags` повторяемый, `substantive`, `section`, `q`, `page`, `pageSize`, `limit`, `before`, `reason`), порядок маршрутов: `ingest/*` и `shots/*` раньше `runs/:date`. Тесты: `site-monitor-reports.controller.spec.ts`. Реализация: `site-monitor-reports.controller.ts`, `reports.schemas.ts`
- [x] 9.2 TDD: `SiteMonitorShotsController` — `GET /site-monitor/shots/:token` без входа, `image/png`, `Cache-Control: private, max-age=3600`, 404 на недействительный токен. Тесты: `site-monitor-shots.controller.spec.ts`. Реализация: `site-monitor-shots.controller.ts`
- [x] 9.3 TDD: контракт с порталом — ответы всех эндпоинтов чтения на фикстуре прогона записываются в `portal/src/test/contract/site-monitor-*.json` (`UPDATE_CONTRACT=1`), как у багов и ролей. Тесты: `sm/interface/http/site-monitor-contract.spec.ts`. Готово, когда контракт-тест green и фикстуры созданы

## 10. site-monitor, чтение через дни (подготовка под агента)
> track: backend
> depends: 7, 8
> specs: site-monitor-reports → «Доступ к отчётам»; site-monitor-reports → «Список карточек изменённых страниц»
> arch: Services/SearchChangesInPeriodUseCase; Services/GetPageHistoryUseCase; Services/SiteMonitorReportQuery (порт SiteMonitorReportQueryPort)
> files: backend/src/modules/site-monitor/application/search-changes-in-period.use-case.ts; backend/src/modules/site-monitor/application/get-page-history.use-case.ts; backend/src/modules/site-monitor/application/*.spec.ts; backend/src/modules/site-monitor/application/ports/site-monitor-report-query.port.ts; backend/src/modules/site-monitor/infrastructure/persistence/slonik-site-monitor-report.query.ts; backend/src/modules/site-monitor/infrastructure/persistence/slonik-site-monitor-report-period.query.spec.ts

- [x] 10.1 TDD: `searchChangesInPeriod` в query (только `published`, `run_date BETWEEN`, фильтры как у дня, курсор, агрегаты `byDate`/`byTag`/`bySection`) и `SearchChangesInPeriodUseCase` (доступ, период ≤ 92 дней, иначе ошибка валидации). Тесты на реальной БД: `slonik-site-monitor-report-period.query.spec.ts`; use case — `search-changes-in-period.use-case.spec.ts`. Реализация: query + `search-changes-in-period.use-case.ts`. HTTP-эндпоинта нет (design.md D11)
- [x] 10.2 TDD: `pageHistory` в query (по `path`: события `changed` из карточек, `added`, `removed` с причиной, по дням по убыванию) и `GetPageHistoryUseCase`. Тесты: те же файлы + `get-page-history.use-case.spec.ts`. Реализация: query + `get-page-history.use-case.ts`

## 11. telegram: отправка в групповой чат
> track: backend
> depends: —
> specs: site-monitor-telegram-digest → «Повторы при сбоях»
> arch: Services/GroupChatMessengerPort; Services/TelegramGroupChatMessenger
> files: backend/src/modules/telegram/contracts/group-chat-messenger.ts; backend/src/modules/telegram/infrastructure/telegram/group-chat-messenger.ts; backend/src/modules/telegram/infrastructure/telegram/group-chat-messenger.spec.ts; backend/src/modules/telegram/telegram.module.ts

- [x] 11.1 TDD: контракт `GroupChatMessengerPort.send({ chatId, html }) → { messageId }` с ошибками `GroupChatTransientError` (`retryAfterMs?`), `GroupChatUnavailableError`, `GroupChatRejectedError`; адаптер `TelegramGroupChatMessenger` на `BotApiClient.sendMessage` (5xx/сеть → transient, 429 → transient с `retry_after`, chat not found/forbidden → unavailable, прочие 400 → rejected); `TelegramModule` экспортирует только порт. Диспетчер апдейтов по-прежнему принимает только `private`. Тесты: `group-chat-messenger.spec.ts` (заглушка Bot API `testing/bot-api-stub.ts`). Реализация: `contracts/group-chat-messenger.ts`, `group-chat-messenger.ts`, `telegram.module.ts`

## 12. site-monitor: сводка в Telegram-группу
> track: backend
> depends: 4, 5, 7, 11
> specs: site-monitor-telegram-digest → «Сводка после публикации»; site-monitor-telegram-digest → «Одна сводка на день»; site-monitor-telegram-digest → «Повторы при сбоях»; site-monitor-telegram-digest → «Группа не настроена»
> arch: Services/formatDigest; Services/SendDailyDigestUseCase; Services/SiteMonitorDigestSubscriber
> files: backend/src/modules/site-monitor/domain/format-digest.ts; backend/src/modules/site-monitor/domain/format-digest.spec.ts; backend/src/modules/site-monitor/application/send-daily-digest.use-case.ts; backend/src/modules/site-monitor/application/send-daily-digest.use-case.spec.ts; backend/src/modules/site-monitor/infrastructure/outbox/**

- [x] 12.1 TDD: `formatDigest` — даты по-русски («26 ноября 2026»), числа с разделителем тысяч, ненулевые метки в порядке спеки, до 3 содержательных карточек с описанием ≤ 200 символов, предупреждение о надёжности, ссылка `<PORTAL_PUBLIC_URL>/site-monitor/<дата>`, вариант «изменений не найдено», экранирование HTML, ≤ 4096 (сначала режутся описания, затем карточки). Тесты: `format-digest.spec.ts`. Реализация: `format-digest.ts`
- [x] 12.2 TDD: `SendDailyDigestUseCase` — `createIfAbsent` → `reserve` → текст из query (`overview`, первые карточки `substantive`, надёжность) → `send` → `sent` + `messageId`; уже обработана → `already_handled`; свежий резерв → `RetryLaterDeliveryError`; transient → `pending` + `RetryLaterDeliveryError` (с `retryAfterMs`); unavailable/rejected → `failed` с причиной + `PermanentDeliveryError`; нет chat id или токена бота → `skipped` / `not_configured` + warn. Тесты: `send-daily-digest.use-case.spec.ts`. Реализация: `send-daily-digest.use-case.ts`
- [x] 12.3 TDD: `SiteMonitorDigestSubscriber` — подписчик `site_monitor.run_published`, `firstPublication = false` → ничего не делает; иначе вызывает use case. Тесты: `sm/infrastructure/outbox/site-monitor-digest.subscriber.spec.ts`. Реализация: `site-monitor-digest.subscriber.ts`

## 13. site-monitor: очистка
> track: backend
> depends: 4, 6
> specs: site-monitor-ingest → «Брошенные черновики»; site-monitor-reports → «Срок хранения»
> arch: Services/PurgeSiteMonitorDataUseCase; Services/SiteMonitorPurgeScheduler / worker
> files: backend/src/modules/site-monitor/application/purge-site-monitor-data.use-case.ts; backend/src/modules/site-monitor/application/purge-site-monitor-data.use-case.spec.ts; backend/src/modules/site-monitor/infrastructure/queue/**

- [x] 13.1 TDD: `PurgeSiteMonitorDataUseCase` — черновики старше 24 ч и вытесненные прогоны: префикс S3, затем строка (каскад); опубликованные старше 90 дней: префикс S3, снимки → `unavailable = 'expired'`, `shots_purged_at`; опубликованный отчёт того же дня не трогается; ошибка одного прогона не останавливает остальные. Тесты: `purge-site-monitor-data.use-case.spec.ts`. Реализация: `purge-site-monitor-data.use-case.ts`
- [x] 13.2 TDD: ежедневная repeatable-задача BullMQ по образцу очистки `files` (`purge-expired-files`), запускает use case; корректное завершение через `graceful-worker-host`. Тесты: `sm/infrastructure/queue/site-monitor-purge.worker.spec.ts`. Реализация: `site-monitor-purge.worker.ts`

## 14. site-monitor: сборка модуля
> track: backend
> depends: 1, 6, 9, 10, 12, 13
> specs: site-monitor-ingest → «Аутентификация монитора»; site-monitor-reports → «Доступ к отчётам»
> arch: Services/SiteMonitorIngestController; Services/SiteMonitorReportsController; Services/SiteMonitorShotsController
> files: backend/src/modules/site-monitor/site-monitor.module.ts; backend/src/modules/site-monitor/site-monitor.tokens.ts; backend/src/modules/site-monitor/site-monitor.module.spec.ts; backend/src/modules/site-monitor/dependency-direction.spec.ts; backend/src/app.module.ts

- [x] 14.1 TDD: `SiteMonitorModule` — провайдеры портов и use case'ов, импорт `FilesModule` (`ObjectStoragePort`), `TelegramModule` (`GroupChatMessengerPort`), `AuthModule` (`ACCESS_SCOPE_RESOLVER`), outbox (регистрация события и подписчика), очередь очистки; подключение в `app.module.ts`. Тесты: `site-monitor.module.spec.ts` (модуль поднимается, контроллеры зарегистрированы), `dependency-direction.spec.ts` (domain не импортирует application/infrastructure/NestJS, модуль не импортирует внутренности `auth` и `telegram`, только контракты). Готово, когда тесты green, `npm run typecheck` и `npm run lint` проходят

## 15. Интеграционная проверка и документация
> track: integration
> depends: 14
> specs: site-monitor-ingest → «Публикация прогона»; site-monitor-reports → «Список карточек изменённых страниц»; site-monitor-telegram-digest → «Одна сводка на день»
> arch: Services/SiteMonitorIngestController; Services/SiteMonitorReportsController; Services/SiteMonitorDigestSubscriber
> files: backend/src/modules/site-monitor/site-monitor.e2e.spec.ts; backend/src/modules/site-monitor/README.md; backend/src/modules/site-monitor/interface/http/__fixtures__/**; backend/CLAUDE.md; backend/.env.example

- [x] 15.1 TDD: сквозной сценарий на реальной БД и заглушках S3/Bot API: приём фикстуры → загрузка снимков → публикация → чтение дня сотрудником с ролью `site_monitor.read` (без роли 403) → открытие снимка по ссылке → одна сводка в группу; повторная отправка того же дня заменяет данные, вторая сводка не уходит. Тесты: `site-monitor.e2e.spec.ts`
- [x] 15.2 Документация, без тестов: `sm/README.md` (эндпоинты, коды ошибок, срок хранения, порядок отправки для монитора с примером `curl` и фикстурой `interface/http/__fixtures__/monitor-report.sample.json`), раздел модуля в `backend/CLAUDE.md` (миграция 057 и откат), переменные в `backend/.env.example`
- [x] 15.3 Напоминание вне репозитория, без тестов: шаг `upload` в `synergy-site-monitor/daily_run.js` по design.md D10 (переменные `MONITOR_API_URL`, `MONITOR_API_TOKEN`, `--from upload`) — оформить как задачу в бэклоге проекта «Синергия» (`bb tasks create --project SYN`) со ссылкой на `sm/README.md`; код того репозитория в этот change не входит

## 16. Code review
> track: review
> depends: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15

- [x] 16.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`)
- [x] 16.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная

## 17. Исправления по итогам ревью
> track: backend
> depends: 14
> specs: site-monitor-ingest → «Загрузка снимков блоков»; site-monitor-telegram-digest → «Повторы при сбоях», «Одна сводка на день»
> arch: Services/UploadBlockShotUseCase; Services/SendDailyDigestUseCase; Services/TelegramGroupChatMessenger; Entities/MonitorRun
> files: backend/src/modules/telegram/infrastructure/telegram/group-chat-messenger.ts; backend/src/modules/telegram/infrastructure/telegram/group-chat-messenger.spec.ts; backend/src/modules/site-monitor/application/send-daily-digest.use-case.ts; backend/src/modules/site-monitor/application/send-daily-digest.use-case.spec.ts; backend/src/modules/site-monitor/application/upload-block-shot.use-case.ts; backend/src/modules/site-monitor/application/upload-block-shot.use-case.spec.ts; backend/src/modules/site-monitor/domain/monitor-run.ts; backend/src/modules/site-monitor/infrastructure/persistence/slonik-site-monitor-run.repository.ts; backend/src/modules/site-monitor/infrastructure/persistence/slonik-site-monitor-run.repository.spec.ts; backend/src/modules/site-monitor/infrastructure/s3/s3-shot-storage.ts; backend/db/migrations/057_site_monitor.sql; backend/db/migrations/058_site_monitor_block_title.sql; backend/src/database/postgres/site-monitor-migration.spec.ts; backend/src/main.ts; backend/src/shared/http/configure-http.ts; backend/src/modules/site-monitor/contracts/**

Файл `backend/src/modules/assistant/assistant.config.ts` (флаг `specWidgets`) — правка пользователя вне этого change: не трогать и не коммитить.

- [x] 17.1 TDD: неповторяемый отказ сводки. Любая ошибка отправки, которую адаптер не отнёс к повторяемой (например `BotApiConflictError` на 409 или непредвиденное исключение клиента), классифицируется как постоянная: `GroupChatMessengerPort` отдаёт `GroupChatPermanentError` с причиной, `SendDailyDigestUseCase` ставит сводке `failed` с `failure_reason` и не бросает `RetryLaterDeliveryError`. Сводка не может остаться в `sending` после исчерпания повторов. Тесты: `group-chat-messenger.spec.ts` (409 и неизвестное исключение → постоянная ошибка), `send-daily-digest.use-case.spec.ts` (постоянная ошибка → `failed` с причиной)
- [x] 17.2 TDD: `runId` сводки. `createIfAbsent` пишет в `site_monitor_digests.run_id` идентификатор прогона, по которому сводка собрана (текущий опубликованный прогон даты), а не `runId` из события; ветка «опубликованного прогона нет» покрыта тестом. Тесты: `send-daily-digest.use-case.spec.ts`
- [x] 17.3 TDD: загрузка снимка без эффекта на опубликованный прогон. Объект в S3 пишется под уникальным ключом попытки (`site-monitor/<runId>/<cardKey>/<blockKey>-<side>-<uploadId>.png` или аналог), `recordShot` атомарно (статус `uploading`, снимок ожидается) переключает `object_key` на новый; при отказе (409/404) новый объект удаляется, при успехе удаляется прежний объект снимка. PNG опубликованного прогона не меняется ни при каком порядке `PUT` и `publish`. Тесты: `upload-block-shot.use-case.spec.ts` (publish между проверкой и записью → 409, прежний объект и `object_key` не изменились, новый объект удалён), `slonik-site-monitor-run.repository.spec.ts` (на реальной БД)
- [x] 17.4 TDD: инварианты приёма снимка в агрегате. `UploadBlockShotUseCase` проверяет «прогон загружается» и «снимок ожидается» через `MonitorRun.acceptShot` (ошибки домена), а атомарная проверка в SQL `recordShot` остаётся защитой от гонки и описана комментарием как дублирующая инвариант агрегата. Неиспользуемого в рабочем коде доменного API не остаётся. Тесты: `upload-block-shot.use-case.spec.ts`, `monitor-run.spec.ts`
- [x] 17.5 TDD: колонка `title` блоков отдельной миграцией. Из `057_site_monitor.sql` убрать добавленную после коммита колонку `title` в `site_monitor_card_blocks` (057 возвращается к составу коммита `12bde24`), новая миграция `058_site_monitor_block_title.sql`: `ALTER TABLE site_monitor_card_blocks ADD COLUMN IF NOT EXISTS title text` с откатом комментарием; раздел модуля в `backend/CLAUDE.md` обновить. Тесты: `site-monitor-migration.spec.ts` (после 057+058 колонка есть, повторное применение 058 безопасно)
- [x] 17.6 TDD: лимиты тела запроса без протечки конфига модуля. `main.ts` не импортирует внутренний `SITE_MONITOR_CONFIG`: лимиты для `/site-monitor/ingest` отдаются через публичный контракт модуля (`site-monitor/contracts/…`), `configureHttp` принимает их параметром. Тесты: `configure-http` (лимит 16 МБ/gzip и raw PNG 5 МБ применяются только к префиксу приёма, глобальный лимит прежний)
- [x] 17.7 Порядок импортов в тестах site-monitor (внешние → внутренние) по правилам линтера; `npm run lint -- --fix` по затронутым файлам, без тестов
- [x] 17.8 Регрессия: `npm run typecheck`, `npm run lint`, `npm test` backend с `PROGRAMS_ETL_TEST_ADMIN_URL`; новых падений нет (известные падения `assistant.config.spec.ts` из-за правки пользователя и `auth-seed.module.spec.ts` из-за env — не новые)

## 18. Исправления по итогам второго ревью
> track: backend
> depends: 17
> specs: site-monitor-telegram-digest → «Одна сводка на день», «Повторы при сбоях»
> arch: Services/SendDailyDigestUseCase; Services/SiteMonitorDigestSubscriber
> files: backend/src/modules/site-monitor/application/send-daily-digest.use-case.ts; backend/src/modules/site-monitor/application/send-daily-digest.use-case.spec.ts; backend/src/modules/site-monitor/infrastructure/outbox/**; backend/db/migrations/057_site_monitor.sql; backend/db/migrations/058_site_monitor_block_title.sql; backend/src/database/postgres/site-monitor-migration.spec.ts; backend/CLAUDE.md; backend/src/modules/site-monitor/README.md

Миграция 057 нигде не деплоилась (только локальная БД разработчика), поэтому правка 057 допустима. Файл `backend/src/modules/assistant/assistant.config.ts` — правка пользователя вне change: не трогать и не коммитить.

- [x] 18.1 TDD: сводка не уходит повторно после успешной отправки. Если `messenger.send` вернул `messageId`, а сохранение `sent` упало, use case повторяет `digests.save` с тем же `messageId` (ограниченное число попыток), а если сохранить не удалось — пишет ошибку в лог с датой и `messageId` и бросает `PermanentDeliveryError`, чтобы outbox не доставлял событие снова и `messenger.send` больше не вызывался. Ошибки до отправки (чтение прогона, `reserve`) остаются повторяемыми, как и прежде. Тесты: `send-daily-digest.use-case.spec.ts` — save после отправки падает один раз → со второй попытки `sent`, одно сообщение; save падает всегда → `PermanentDeliveryError`, повторная доставка того же события после истечения резерва не отправляет второе сообщение (`messenger.sent` = 1); ошибка до отправки → повторяемая
- [x] 18.2 TDD: колонка `title` только в 057. В `057_site_monitor.sql` колонка `title text NOT NULL DEFAULT ''` в `site_monitor_card_blocks` остаётся; `058_site_monitor_block_title.sql` удалить. Тест `site-monitor-migration.spec.ts`: после 057 колонка `title` есть, `NOT NULL`, default `''`; тест на 058 убрать. Из раздела модуля в `backend/CLAUDE.md` и `sm/README.md` убрать упоминания 058. Проверить, как мигратор (`src/database/postgres/migrator.ts`) относится к записи в `schema_migrations` для удалённого файла; в итоге указать команду очистки локальной БД (`DELETE FROM schema_migrations WHERE name = '058_site_monitor_block_title.sql'`, при необходимости пересоздание таблиц site-monitor), сам SQL против локальной БД разработчика не выполнять
- [x] 18.3 Регрессия: `npm run typecheck`, `npm run lint`, `npm test` backend с `PROGRAMS_ETL_TEST_ADMIN_URL`; новых падений нет (известные `assistant.config.spec.ts` и `auth-seed.module.spec.ts` — не новые)
