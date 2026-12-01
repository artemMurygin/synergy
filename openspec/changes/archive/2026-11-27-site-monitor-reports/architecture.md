# Architecture: site-monitor-reports

## Scope

Новый backend-модуль `src/modules/site-monitor/`: приём отчёта монитора, хранение, use case'ы чтения (для HTTP портала и будущего агента), сводка в Telegram-группу, очистка. Точечные изменения: каталог прав (`auth`), публичный контракт отправки в группу (`telegram`), парсеры тела (`shared/http`). Фронтенда в этом change нет: он в `site-monitor-portal`, здесь только контракт API (фикстуры).

Путь модуля дальше — `sm/` = `backend/src/modules/site-monitor/`.

---

## Backend — Domain Model

### Entities
| Name | Status | Aggregate root? | Ключевые поля | Назначение | Файл |
|---|---|---|---|---|---|
| `MonitorRun` | new | да | `id`, `date: ReportDate`, `oldDate`, `status: RunStatus`, `header: RunHeader`, `reliabilitySummary`, `createdAt`, `publishedAt`, `shotsPurgedAt` | прогон (отчёт дня) и его жизненный цикл: загрузка → публикация → замена | `sm/domain/monitor-run.ts` |
| `RunDraft` | new | нет (входит в `MonitorRun` при создании) | `cards: ChangeCard[]`, `pagesAdded`, `pagesRemoved`, `reliabilityPages` | полное содержимое прогона, собранное из тела приёма; пишется один раз при создании черновика | `sm/domain/run-draft.ts` |
| `ChangeCard` | new | нет | `key: CardKey`, `position`, `tag: ChangeTag`, `title`, `pages: CardPage[]`, `section`, `summary`, `summarySource`, `changesCount`, `meta`, `outside`, `blocks: ChangeBlock[]` | карточка изменённых страниц «было / стало» | `sm/domain/change-card.ts` |
| `ChangeBlock` | new | нет | `key: BlockKey`, `kind`, `heading`, `label`, `textDiff`, `lines`, `preview`, `textLines`, `links`, `images` | блок карточки | `sm/domain/change-card.ts` |
| `BlockShot` | new | нет (в составе `MonitorRun`) | `cardKey`, `blockKey`, `side: ShotSide`, `expected`, `objectKey`, `sizeBytes`, `unavailable: ShotUnavailableReason \| null` | снимок блока: ожидается, загружен или недоступен | `sm/domain/block-shot.ts` |
| `DailyDigest` | new | да | `date: ReportDate`, `runId`, `status: DigestStatus`, `reservedAt`, `sentAt`, `telegramMessageId`, `failureReason` | сводка дня в Telegram-группу: не больше одной на дату | `sm/domain/daily-digest.ts` |
| `AccessRole` / каталог прав | existing | — | + `site_monitor.read` без области | право просмотра отчётов | `auth/domain/access/permission-catalog.ts` |

### Aggregates
| Aggregate | Root entity | Входит в состав | Инварианты |
|---|---|---|---|
| `MonitorRun` | `MonitorRun` | `RunDraft` (только при создании), `BlockShot[]` | переходы статуса `uploading → published → superseded`, других нет; снимок принимается, только если `status = uploading` и снимок `expected`; публикация отмечает незагруженные ожидаемые снимки `not_uploaded`; повторная публикация опубликованного прогона ничего не меняет (идемпотентна); `card.key` уникален в прогоне, `block.key` — в карточке. Единственность опубликованного прогона на дату держит `PublishRunUseCase` в транзакции (вытесняет прежний) и уникальный частичный индекс |
| `DailyDigest` | `DailyDigest` | — | одна на дату; переходы `pending → sending → sent`, `sending → pending` (временный сбой), `sending → failed`, `pending → skipped`; резерв `sending` считается протухшим через `deliveryReservationMs`; `sent`/`failed`/`skipped` — конечные |

Карточки, блоки, страницы — неизменяемые после создания черновика; чтение идёт через отдельный query-порт (read model), а не через загрузку агрегата.

### Value Objects
| Name | Поля | Почему VO | Файл |
|---|---|---|---|
| `ReportDate` | `value: string` (`YYYY-MM-DD`) | самопроверка формата и реальности даты, сравнение, `minusDays` для срока хранения | `sm/domain/report-date.ts` |
| `RunStatus` | `'uploading' \| 'published' \| 'superseded'` | закрытый набор + таблица переходов | `sm/domain/monitor-run.ts` |
| `ChangeTag` | `value`, `rank` (0 содержательные, 1 ссылки, 2 техническое) | закрытый набор из 5 меток, ранг для сортировки и `substantive` | `sm/domain/change-tag.ts` |
| `CardKey` | `value` (sha256 hex, 64 символа) | самопроверка, используется в URL и ключах S3 | `sm/domain/card-key.ts` |
| `BlockKey` | `kind`, `index` (`changed:0`) | разбор и проверка формата, безопасен для ключа S3 | `sm/domain/block-key.ts` |
| `ShotSide` | `'old' \| 'new'` | закрытый набор; `old` недопустим у `added`, `new` — у `removed` | `sm/domain/block-shot.ts` |
| `ShotUnavailableReason` | `no_old_html \| no_new_html \| block_mismatch \| block_not_found \| render_error \| not_uploaded \| expired` | закрытый набор причин | `sm/domain/block-shot.ts` |
| `SitePath` | `value` (pathname) | нормализация из URL, `isWithin(section)` по сегментам (`/about` ≠ `/about-us`), `section()` — первые два сегмента | `sm/domain/site-path.ts` |
| `RunHeader` | `pagesChecked`, `added`, `removed`, `changedPages`, `cards`, `sharedFiltered`, `ignoredByRules` | неотрицательные целые, приходят группой | `sm/domain/monitor-run.ts` |
| `DigestStatus` | `pending \| sending \| sent \| failed \| skipped` | закрытый набор + переходы | `sm/domain/daily-digest.ts` |
| `LinkPairs` | `pairs[{text, old, new}]`, `removed[]`, `added[]` | чистое вычисление из `links` блока, без состояния | `sm/domain/link-pairs.ts` |

### Services
| Service | Слой | Ответственность | Файл |
|---|---|---|---|
| `CreateRunUploadUseCase` | application | проверить модель, собрать `RunDraft`, сохранить черновик со всеми строками в транзакции, вернуть `expectedShots` | `sm/application/create-run-upload.use-case.ts` |
| `mapMonitorReport` | application (чистая функция) | тело приёма → `RunDraft`: `tag_rank`, `search_text`, `path`, `expected`-снимки из `screenshots`, игнор описаний без карточки | `sm/application/map-monitor-report.ts` |
| `UploadBlockShotUseCase` | application | проверить, что снимок ожидается и прогон загружается; положить PNG в хранилище; отметить загрузку | `sm/application/upload-block-shot.use-case.ts` |
| `PublishRunUseCase` | application | транзакция: вытеснить прежний опубликованный прогон дня, опубликовать, отметить `not_uploaded`, записать событие `site_monitor.run_published`; после транзакции — удалить вытесненный прогон (лучшим усилием) | `sm/application/publish-run.use-case.ts` |
| `ListRunsUseCase` | application | список опубликованных дней с курсором `before` | `sm/application/list-runs.use-case.ts` |
| `GetRunOverviewUseCase` | application | шапка дня (`date` или `latest`), вкладки, метки, разделы, доля описаний | `sm/application/get-run-overview.use-case.ts` |
| `ListChangeCardsUseCase` | application | карточки дня с фильтрами и пагинацией | `sm/application/list-change-cards.use-case.ts` |
| `GetChangeCardUseCase` | application | полная карточка: пары ссылок, подписанные ссылки на снимки | `sm/application/get-change-card.use-case.ts` |
| `ListAddedPagesUseCase`, `ListRemovedPagesUseCase` | application | новые / удалённые страницы дня с фильтрами и агрегатами | `sm/application/list-added-pages.use-case.ts`, `list-removed-pages.use-case.ts` |
| `GetReliabilityUseCase` | application | надёжность дня | `sm/application/get-reliability.use-case.ts` |
| `OpenBlockShotUseCase` | application | проверить подписанный токен, вернуть поток PNG | `sm/application/open-block-shot.use-case.ts` |
| `SearchChangesInPeriodUseCase` | application | карточки за период (до 92 дней) с фильтрами и агрегатами; для агента (D11) | `sm/application/search-changes-in-period.use-case.ts` |
| `GetPageHistoryUseCase` | application | история одной страницы по дням; для агента (D11) | `sm/application/get-page-history.use-case.ts` |
| `SendDailyDigestUseCase` | application | создать/зарезервировать `DailyDigest`, собрать текст, отправить, зафиксировать итог | `sm/application/send-daily-digest.use-case.ts` |
| `PurgeSiteMonitorDataUseCase` | application | брошенные черновики (>24 ч), вытесненные прогоны, снимки старше 90 дней | `sm/application/purge-site-monitor-data.use-case.ts` |
| `loadReadableActor` | application | общая проверка `site_monitor.read` для всех use case'ов чтения; иначе `SiteMonitorAccessDeniedError` | `sm/application/load-readable-actor.ts` |
| `formatDigest` | domain (чистая функция) | текст сводки (HTML Telegram): даты, числа, метки, до 3 карточек, надёжность, ссылка; экранирование и лимит 4096 | `sm/domain/format-digest.ts` |
| `SiteMonitorRunRepository` (порт `SiteMonitorRunRepositoryPort`) | domain port → infrastructure | запись: черновик, снимки, публикация/вытеснение, удаление | `sm/domain/ports/site-monitor-run-repository.port.ts` → `sm/infrastructure/persistence/slonik-site-monitor-run.repository.ts` |
| `SiteMonitorReportQuery` (порт `SiteMonitorReportQueryPort`) | application port → infrastructure | все чтения: дни, шапка, карточки, страницы, надёжность, период, история страницы | `sm/application/ports/site-monitor-report-query.port.ts` → `sm/infrastructure/persistence/slonik-site-monitor-report.query.ts` |
| `DailyDigestRepository` (порт) | domain port → infrastructure | `site_monitor_digests`: создание, условное резервирование, итог | `sm/domain/ports/daily-digest-repository.port.ts` → `sm/infrastructure/persistence/slonik-daily-digest.repository.ts` |
| `ShotStorage` (порт `ShotStoragePort`) | domain port → infrastructure | PNG в S3 под `site-monitor/<runId>/…`: put (лимит 5 МБ), get, deleteRunPrefix | `sm/domain/ports/shot-storage.port.ts` → `sm/infrastructure/s3/s3-shot-storage.ts` (поверх `ObjectStoragePort` из `FilesModule`) |
| `ShotUrlSigner` (порт `ShotUrlSignerPort`) | domain port → infrastructure | подпись и проверка ссылки на снимок, срок 1 ч (JWT, как `attachment-download-token` в `tasks`) | `sm/domain/ports/shot-url-signer.port.ts` → `sm/infrastructure/jwt/jwt-shot-url-signer.ts` |
| `SiteMonitorAccess` (порт `SiteMonitorAccessPort`) | domain port → infrastructure | есть ли у пользователя `site_monitor.read` | `sm/domain/ports/site-monitor-access.port.ts` → `sm/infrastructure/auth/access-scope-site-monitor-access.ts` (через `ACCESS_SCOPE_RESOLVER`) |
| `GroupChatMessengerPort` | contract (telegram) | отправка HTML-сообщения в групповой чат | `telegram/contracts/group-chat-messenger.ts` |
| `TelegramGroupChatMessenger` | infrastructure (telegram) | адаптер порта на `BotApiClient`; ошибки Bot API → ошибки контракта | `telegram/infrastructure/telegram/group-chat-messenger.ts` |
| `SiteMonitorDigestSubscriber` | infrastructure (outbox) | подписчик `site_monitor.run_published`: только первая публикация → `SendDailyDigestUseCase`; ошибки → `RetryLater` / `Permanent` | `sm/infrastructure/outbox/site-monitor-digest.subscriber.ts` |
| `registerSiteMonitorEvents` | contracts | регистрация события `site_monitor.run_published` (схема Zod, `toPayload`/`fromRecord`) | `sm/contracts/register-site-monitor-events.ts` |
| `SiteMonitorPurgeScheduler` / worker | infrastructure (queue) | ежедневная repeatable-задача BullMQ → `PurgeSiteMonitorDataUseCase` | `sm/infrastructure/queue/site-monitor-purge.worker.ts` |
| `SiteMonitorIngestController` | interface | 3 эндпоинта приёма | `sm/interface/http/site-monitor-ingest.controller.ts` |
| `SiteMonitorReportsController` | interface | 7 эндпоинтов чтения | `sm/interface/http/site-monitor-reports.controller.ts` |
| `SiteMonitorShotsController` | interface | `GET /site-monitor/shots/:token` без входа | `sm/interface/http/site-monitor-shots.controller.ts` |
| `SiteMonitorIngestGuard` | interface | Bearer = `SITE_MONITOR_INGEST_TOKEN`, `timingSafeEqual`, 503 если не задан | `sm/interface/http/site-monitor-ingest.guard.ts` |
| Zod-схемы | interface | тело приёма (`strip` лишних полей), query-параметры чтения, ответы | `sm/interface/http/ingest.schemas.ts`, `reports.schemas.ts` |
| `siteMonitorErrorStatus` | interface | доменные/прикладные ошибки → HTTP (400/404/409/413/503) | `sm/interface/site-monitor-error-status.ts` |
| `SITE_MONITOR_CONFIG`, `SiteMonitorEnv` | config | лимиты (16 МБ, 5 МБ), сроки (24 ч, 90 дней, 1 ч, 2 мин), размер страниц, расписание очистки; env: `SITE_MONITOR_INGEST_TOKEN`, `SITE_MONITOR_SHOT_URL_SECRET`, `SITE_MONITOR_TELEGRAM_CHAT_ID` | `sm/site-monitor.config.ts`, `shared/config/env.schema.ts` |
| Парсеры тела | shared/http | JSON 16 МБ + gzip и raw `image/png` 5 МБ по префиксу `/site-monitor/ingest` | `shared/http/configure-http.ts` |
| Ошибки | domain / application | `InvalidMonitorReportError`, `RunNotFoundError`, `RunNotUploadingError`, `ShotNotExpectedError`, `InvalidShotImageError`, `CardNotFoundError`, `ShotNotFoundError`, `SiteMonitorAccessDeniedError`, `IngestDisabledError` | `sm/domain/errors.ts`, `sm/application/errors.ts` |

### Method Signatures
| Service.Method | Params | Returns | Описание |
|---|---|---|---|
| `CreateRunUploadUseCase.execute` | `{ report: MonitorReportInput }` | `{ uploadId, date, expectedShots: { cardId, blockKey, side }[] }` | `MonitorReportInput` — тип после Zod; бросает `InvalidMonitorReportError` |
| `mapMonitorReport` | `report: MonitorReportInput` | `RunDraft` | чистая функция, без I/O |
| `UploadBlockShotUseCase.execute` | `{ uploadId, cardKey, blockKey, side, body: Readable }` | `void` | `RunNotFound`, `RunNotUploading`, `ShotNotExpected`, `InvalidShotImage` |
| `PublishRunUseCase.execute` | `{ uploadId }` | `{ uploadId, date, missingShots }` | идемпотентно для `published` |
| `MonitorRun.publish` | `now: Date` | `{ missingShots: number }` | переход `uploading → published`, `not_uploaded` для незагруженных |
| `MonitorRun.supersede` | — | `void` | `published → superseded` |
| `MonitorRun.acceptShot` | `cardKey, blockKey, side, objectKey, sizeBytes` | `void` | проверка `uploading` и `expected` |
| `ListRunsUseCase.execute` | `{ actorUserId, limit, before? }` | `{ items: RunListItem[], nextBefore }` | |
| `GetRunOverviewUseCase.execute` | `{ actorUserId, date: ReportDate \| 'latest' }` | `RunOverview` | `RunNotFound` |
| `ListChangeCardsUseCase.execute` | `{ actorUserId, date, filter: CardFilter, page, pageSize }` | `{ items: CardListItem[], total, totalAll, page, pageSize }` | `CardFilter = { tags?, substantive?, section?: SitePath, q? }` |
| `GetChangeCardUseCase.execute` | `{ actorUserId, date, cardKey }` | `ChangeCardView` | снимки → `{ url, expiresAt }` / `{ unavailable }` / `null` |
| `ListAddedPagesUseCase.execute` | `{ actorUserId, date, section?, q? }` | `{ items, sections }` | |
| `ListRemovedPagesUseCase.execute` | `{ actorUserId, date, section?, q?, reason? }` | `{ items, sections, reasons }` | |
| `GetReliabilityUseCase.execute` | `{ actorUserId, date }` | `ReliabilityView` | |
| `OpenBlockShotUseCase.execute` | `{ token }` | `{ stream: Readable, sizeBytes }` | `ShotNotFound` на истёкший/поддельный токен и удалённый снимок |
| `SearchChangesInPeriodUseCase.execute` | `{ actorUserId, from, to, filter: CardFilter, limit, cursor? }` | `{ items: (CardListItem & { date })[], nextCursor, aggregates: { byDate, byTag, bySection } }` | период ≤ 92 дней |
| `GetPageHistoryUseCase.execute` | `{ actorUserId, path: SitePath, from, to, limit }` | `{ items: { date, event: 'changed' \| 'added' \| 'removed', cardKey?, tag?, summary?, reason? }[] }` | |
| `SendDailyDigestUseCase.execute` | `{ runId, date }` | `{ outcome: 'sent' \| 'already_handled' \| 'skipped' \| 'failed' }` | `RetryLaterDeliveryError` при временном сбое или свежем резерве |
| `formatDigest` | `{ overview: RunOverview, topCards: CardListItem[], reliability: { notDownloaded, doubtful }, reportUrl }` | `string` | ≤ 4096, экранирование |
| `PurgeSiteMonitorDataUseCase.execute` | `{ now: Date }` | `{ draftsDeleted, supersededDeleted, runsShotsPurged }` | |
| `SiteMonitorRunRepositoryPort.createDraft` | `run: MonitorRun, draft: RunDraft` | `void` | одна транзакция, пакетные вставки |
| `SiteMonitorRunRepositoryPort.findById` / `findPublishedByDate` / `save` / `deleteRun` | … | `MonitorRun \| null` / `void` | `save` пишет статус и снимки |
| `SiteMonitorRunRepositoryPort.findStale` | `{ uploadingBefore, supersededAny, publishedShotsBefore: ReportDate }` | `{ drafts, superseded, expiredShots }` (id) | для очистки |
| `SiteMonitorReportQueryPort.*` | по одному методу на use case чтения | view-типы | только `status = 'published'` |
| `DailyDigestRepositoryPort.createIfAbsent` | `date, runId` | `void` | `ON CONFLICT DO NOTHING` |
| `DailyDigestRepositoryPort.reserve` | `date, now, staleBefore` | `DailyDigest \| null` | условный `UPDATE … RETURNING` |
| `DailyDigestRepositoryPort.save` | `digest: DailyDigest` | `void` | |
| `ShotStoragePort.put` / `get` / `deleteRunPrefix` | `key, stream` / `key` / `runId` | `{ sizeBytes }` / `Readable \| null` / `void` | |
| `ShotUrlSignerPort.sign` / `verify` | `{ cardRowId, blockKey, side }, expiresAt` / `token` | `string` / `{ cardRowId, blockKey, side } \| null` | |
| `SiteMonitorAccessPort.canRead` | `userId` | `Promise<boolean>` | |
| `GroupChatMessengerPort.send` | `{ chatId: bigint, html: string }` | `{ messageId: bigint }` | бросает `GroupChatTransientError` (с `retryAfterMs?`), `GroupChatUnavailableError`, `GroupChatRejectedError` |

---

## Frontend — UI Model

Не входит в этот change. Экраны раздела «Изменения сайта» по макетам «Монитор сайта · 00–08» (без вкладки «Данные страницы») — change `site-monitor-portal`.

Что этот change отдаёт порталу:
- контракт API: фикстуры ответов `portal/src/test/contract/site-monitor-*.json`, генерируются контракт-тестом `sm/interface/http/site-monitor-contract.spec.ts` (`UPDATE_CONTRACT=1`), как у багов и ролей;
- право `site_monitor.read` в `GET /auth/me → permissions` — по нему портал покажет пункт навигации;
- адрес отчёта дня `/site-monitor/:date` — его использует ссылка в сводке, портал обязан сохранить этот маршрут.

### Паттерны
Не применимо в этом change.

---

## Diagrams

Диаграммы — по решению пользователя (см. вопрос в чате): Miro-доска или ASCII ниже.

### 1. Domain Entity Interaction
```
MonitorRun (AR) ──1:1── RunDraft (только при создании)
   │                      ├── ChangeCard[] ──┬── CardPage[] (url, path: SitePath, title)
   │                      │                  └── ChangeBlock[] (key: BlockKey, kind, textDiff, links → LinkPairs)
   │                      ├── PageAdded[] / PageRemoved[] (path: SitePath, reason)
   │                      └── ReliabilityPage[] (not_downloaded | doubtful)
   ├── BlockShot[] (cardKey+blockKey+side, expected, objectKey | unavailable)
   └── status: uploading → published → superseded;   date: ReportDate
DailyDigest (AR, ключ date) ── ссылается на MonitorRun.id; status: pending → sending → sent | failed | skipped
```

### 2. External Modules Interaction
```
synergy-site-monitor (daily_run.js, шаг upload)
   ── HTTPS, Bearer SITE_MONITOR_INGEST_TOKEN ──▶ site-monitor: ingest controller
site-monitor ──sync──▶ FilesModule.ObjectStoragePort ──▶ S3/MinIO (site-monitor/<runId>/…)
site-monitor ──sync──▶ auth: ACCESS_SCOPE_RESOLVER (site_monitor.read)
site-monitor ──outbox (в транзакции публикации)──▶ site_monitor.run_published
      ──async (OutboxRelay)──▶ SiteMonitorDigestSubscriber ──▶ telegram: GroupChatMessengerPort ──▶ Telegram Bot API ──▶ группа
site-monitor ◀── BullMQ repeatable (ежедневно) ── PurgeSiteMonitorDataUseCase
portal (site-monitor-portal) ── JWT ──▶ reports controller;  <img> ──▶ shots/:token
assistant (site-monitor-agent, позже) ──▶ use case'ы чтения (SearchChangesInPeriod, GetPageHistory, …)
```

### 3. Layer Interaction — от Controller до Response
```
POST /site-monitor/ingest/reports
  SiteMonitorIngestGuard (401/503) → JSON-парсер 16 МБ + gzip (413) → Zod ingest.schemas (400)
  → CreateRunUploadUseCase → mapMonitorReport → MonitorRun.createUploading
  → SiteMonitorRunRepository.createDraft (транзакция) → 201 { uploadId, date, expectedShots }

POST /site-monitor/ingest/reports/:uploadId/publish
  Guard → PublishRunUseCase: transaction {
      findById (404) → findPublishedByDate → old.supersede → run.publish
      → save(old), save(run) → outbox.publish(site_monitor.run_published) }
  → после транзакции: deleteRun(old) + ShotStorage.deleteRunPrefix (best effort) → 200

GET /site-monitor/runs/:date/cards
  JwtAuthGuard (401) → Zod query (400) → ListChangeCardsUseCase
  → loadReadableActor → SiteMonitorAccessPort.canRead (403)
  → SiteMonitorReportQuery.findPublishedRun (404) → listCards → 200
Ошибки → siteMonitorErrorStatus → единый формат ошибок shared/http
```

---

## Confirmation Checklist
- [ ] Названия entity/aggregate/VO согласованы
- [ ] Названия и сигнатуры ключевых методов сервисов согласованы
- [ ] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы — не применимо, фронт в `site-monitor-portal`
- [ ] Диаграммы взаимодействия отражают ожидаемую реализацию
- [ ] Пользователь подтвердил переход к tasks.md
