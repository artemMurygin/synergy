# Architecture: portal-idea-form-v2

## Scope

Бэкенд-модуль `backend/src/modules/portal`: новые поля анкеты заявки, вложения (подача, чтение, ссылка на скачивание). Модуль `backend/src/modules/files`: закрепление файла (`pinned`), запрет удаления закреплённого файла, выдача ссылки без проверки владельца для API сущности. Миграция БД (`portal_requests`, `portal_request_attachments`, `stored_file`). Портал `portal/src`: фича `requests` (анкета, вложения, экран заявки), `lib/schemas`, `lib/api-client`. Control Center, Manager Helper и `notifications` не меняются.

---

## Backend — Domain Model

### Entities
| Name | Status (new/existing) | Aggregate root? | Ключевые поля | Назначение |
|---|---|---|---|---|
| `IdeaRequest` (`portal/domain/idea-request.ts`) | existing, меняется | да | `authorId`, `title`, **`currentProcess: ProcessText`** (вместо `description: string`), **`details: IdeaDetails \| null`**, **`attachments: RequestAttachments`**, `frequency`, `minutesPerRun`, `peopleCount`, `decision` | Заявка на автоматизацию. `create` требует `IdeaDetails`, `restore` допускает `null` (заявка до расширения анкеты) |
| `StoredFile` (`files/domain/stored-file.ts`) | existing, меняется | да | `ownerId`, `mediaType` (→ `kind`), `status`, `retention` (с **`pinnedAt`**), `deletedAt` | Файл модуля `files`; получает закрепление и запрет удаления закреплённого |

### Aggregates
| Aggregate | Root entity | Входит в состав (entities/VO) | Инварианты, которые защищает |
|---|---|---|---|
| IdeaRequest | `IdeaRequest` | `RequestTitle`, `ProcessText`, `IdeaDetails` (`ProcessText`, `DetailText`, `PriorUsage`), `RequestAttachments`, `Frequency`, `RequestDecision` | Новая заявка всегда с полной анкетой (`IdeaDetails` не `null`). Не больше 10 вложений, без повторов, порядок сохраняется. Вложения и поля анкеты после подачи не меняются (`take` / `accept` / `reject` их не трогают). Правила решения — без изменений |
| StoredFile | `StoredFile` | `Retention`, `MediaType`, `FileName` | Закрепить можно только `active` файл вида `document`. Повторное закрепление ничего не меняет. У закреплённого файла нет срока (`expiresAt` и `heldUntil` пусты), он не истекает. Активный документ имеет срок **или** закреплён. Закреплённый файл владелец не удаляет (`FilePinnedError`) |

### Value Objects
| Name | Поля | Почему VO (immutable/self-validating) |
|---|---|---|
| `ProcessText` (new, `portal/domain/process-text.ts`) | `value`; `MAX_PROCESS_TEXT_LENGTH = 10000` | По образцу `RequestTitle`: trim, 1..10000. Для «Как сейчас» и «Как хотелось бы». Константа общая для Zod-схемы |
| `DetailText` (new, `portal/domain/detail-text.ts`) | `value`; `MAX_DETAIL_TEXT_LENGTH = 2000` | trim, 1..2000. Для «Источники данных», «Выгода для компании», «Где и что» |
| `PriorUsage` (new, `portal/domain/prior-usage.ts`) | `used: boolean`, `details: DetailText \| null` | Самопроверка: при `used = true` `details` обязателен, при `used = false` запрещён (`InvalidPriorUsageError`, 400) |
| `IdeaDetails` (new, `portal/domain/idea-details.ts`) | `desiredOutcome: ProcessText`, `dataSources: DetailText`, `companyBenefit: DetailText`, `priorUsage: PriorUsage` | Поля анкеты v2 существуют только вместе: либо все, либо `null` у старой заявки (то же правило, что CHECK в БД) |
| `RequestAttachments` (new, `portal/domain/request-attachments.ts`) | `fileIds: readonly string[]`; `MAX_REQUEST_ATTACHMENTS = 10` | Не больше 10, без повторов (`InvalidRequestAttachmentsError`, 400), порядок = порядок подачи; `includes(fileId)` |
| `Retention` (existing, `files/domain/retention.ts`) | `heldUntil`, `expiresAt`, **`pinnedAt`** | Третье состояние `pinned(at)`: «закреплён и оба срока пусты, либо не закреплён и задан ровно один срок» |

### Services
| Service | Слой (application/domain/infrastructure) | Ответственность |
|---|---|---|
| `SubmitRequestUseCase` (existing, `portal/application/submit-request.use-case.ts`) | application | Собирает `IdeaRequest` с `IdeaDetails` и `RequestAttachments`; в одной транзакции (`TransactionRunnerPort`) закрепляет файлы через `RequestAttachmentFilesPort.pin` и сохраняет заявку со связями вложений |
| `CreateRequestAttachmentLinkUseCase` (new, `portal/application/create-request-attachment-link.use-case.ts`) | application | Читает `RequestView`, проверяет `RequestAccessPolicy.canView` и принадлежность файла заявке (иначе `RequestNotFoundError` / `RequestAttachmentNotFoundError` → 404), получает ссылку через порт |
| `RequestAttachmentFilesPort` (new port, `portal/domain/ports/request-attachment-files.port.ts`) | domain port | Контракт портала к файлам: закрепить файлы автора, выдать ссылку на закреплённый файл. Ошибки — доменные ошибки портала |
| `RequestAttachmentFiles` (new adapter, `portal/infrastructure/files/request-attachment-files.ts`) | infrastructure | Адаптер поверх экспортируемых `PinFilesUseCase` и `CreateDownloadLinkForProcessingUseCase` модуля `files`, перевод ошибок по образцу `FilesAttachmentLookup` (`assistant`): `FileNotFoundError` → `RequestAttachmentNotFoundError`, `FileGoneError` → `RequestAttachmentGoneError`, `FileKindNotPinnableError` → `RequestAttachmentKindNotAllowedError`; `DownloadLinksUnavailableError` пробрасывается (503) |
| `RequestRepository` / `SlonikRequestRepository` (existing) | domain port / infrastructure | Колонки `current_process` и полей v2; при вставке — строки `portal_request_attachments` с `position`; `findById` читает `file_id` вложений (`array_agg … ORDER BY position`). Условное обновление решения не трогает анкету и вложения |
| `RequestQuery` / `SlonikRequestQuery` (existing) | domain port / infrastructure | `RequestView` получает `currentProcess`, `desiredOutcome`, `dataSources`, `companyBenefit`, `priorUsage`, `attachments` (`json_agg` с JOIN `stored_file` по `position`, без N+1 для списков) |
| `RequestsController` (existing, `portal/interface/http/requests.controller.ts`) | interface | Новое тело `POST /portal/requests`; новый маршрут `POST /portal/requests/:id/attachments/:fileId/download-link` |
| `requests.schemas.ts` / `requests.responses.ts` (existing) | interface | `submitRequestSchema` (strict, новые поля, `attachmentFileIds` ≤10 уникальных uuid, `priorUsage` с правилом `details`), `RequestResponse` с новыми полями, новый `AttachmentLinkResponse` (`{ url, expiresAt }`) |
| `portal-error-status.ts` (existing) | interface | `PORTAL_ATTACHMENT_NOT_FOUND` → 404, `PORTAL_ATTACHMENT_GONE` → 410, `PORTAL_ATTACHMENT_KIND_NOT_ALLOWED` → 400 |
| `PinFilesUseCase` (new, `files/application/pin-files.use-case.ts`, экспорт модуля) | application | Под `findByIdForUpdate` проверяет каждый файл (свой, `active`, `document`) и закрепляет; работает в ambient-транзакции вызывающего; идемпотентен; при первой ошибке бросает, не сохранив ни одного файла |
| `CreateDownloadLinkForProcessingUseCase` (new, `files/application/create-download-link-for-processing.use-case.ts`, экспорт модуля) | application | Ссылка `/files/:id/content?token=…` без проверки владельца, только для закреплённого файла; 404 / 410 / 503 |
| `CreateDownloadLinkUseCase` (existing) | application | Формирование URL выносится в общую функцию (`application/download-link.ts`), чтобы оба use case'а давали одинаковую ссылку |
| `DeleteFileUseCase` (existing) | application | Закреплённый файл → `FilePinnedError` (409), файл не меняется |
| `RetentionPolicy` (existing, `files/domain/retention-policy.ts`) | domain | `effectiveExpiry` возвращает `null` для закреплённого файла |
| `StoredFileRepository` (existing, `files/infrastructure/persistence/stored-file.repository.ts`) | infrastructure | Чтение и запись `pinned_at`; `findExpired` не меняется (закреплённые файлы без дат в выборку не попадают) |
| `toStoredFileView` / `files.responses.ts` (existing) | application / interface | Признак `pinned` в метаданных `GET /files/:id` |
| `files-error-status.ts` (existing) | interface | `FILE_PINNED` → 409, `FILE_KIND_NOT_PINNABLE` → 400 |

### Method Signatures (ключевые, по каждому сервису)
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| `ProcessText.of` / `DetailText.of` | `raw: string` | `ProcessText` / `DetailText` | trim и проверка длины; `ArgumentInvalidError` → 400 |
| `PriorUsage.of` | `{ used: boolean; details?: string \| null }` | `PriorUsage` | `InvalidPriorUsageError` при нарушении правила `details` |
| `IdeaDetails.of` | `{ desiredOutcome, dataSources, companyBenefit, priorUsage }` (VO) | `IdeaDetails` | Группа полей анкеты v2 |
| `RequestAttachments.of` / `.empty` | `fileIds: readonly string[]` / — | `RequestAttachments` | ≤10, без повторов |
| `RequestAttachments.includes` | `fileId: string` | `boolean` | Принадлежность файла заявке |
| `IdeaRequest.create` | `{ id, authorId, title, currentProcess: ProcessText, details: IdeaDetails, attachments: RequestAttachments, frequency, minutesPerRun, peopleCount, now }` | `IdeaRequest` | Новая заявка `new` |
| `IdeaRequest.restore` | `RestoreIdeaRequestInput` (`details: IdeaDetails \| null`) | `IdeaRequest` | Восстановление, в том числе старой заявки |
| `SubmitRequestUseCase.execute` | `SubmitRequestInput { authorId, title, currentProcess, desiredOutcome, dataSources, companyBenefit, priorUsage: { used, details? }, frequency, minutesPerRun, peopleCount, attachmentFileIds: string[] }` | `RequestView` | Транзакция: `pin` → `save`; ошибка любой части откатывает всё |
| `CreateRequestAttachmentLinkUseCase.execute` | `{ actorId, roles, requestId, fileId }` | `AttachmentDownloadLink { url, expiresAt }` | 404 (нет заявки / нет доступа / файл не из заявки), 410, 503 |
| `RequestAttachmentFilesPort.pin` | `ownerId: string, fileIds: readonly string[]` | `Promise<void>` | Закрепление в текущей транзакции; ошибки портала 404 / 410 / 400 |
| `RequestAttachmentFilesPort.createDownloadLink` | `fileId: string` | `Promise<AttachmentDownloadLink>` | Ссылка на закреплённый файл |
| `RequestRepository.save` | `request: IdeaRequest, expected?: RequestStatusKind` | `Promise<void>` | Без `expected` — вставка заявки и строк вложений |
| `RequestQuery.findView` / `listByAuthor` / `listPending` | без изменений | `RequestView` с новыми полями и `attachments: RequestAttachmentView[]` | `RequestAttachmentView { fileId, name, mediaType, sizeBytes, status }` |
| `RequestsController.createAttachmentLink` | `user`, `id: uuid`, `fileId: uuid` | `AttachmentLinkResponse` | `POST /portal/requests/:id/attachments/:fileId/download-link`, 200 |
| `Retention.pinned` / `Retention.isPinned` | `at: Date` / — | `Retention` / `boolean` | Третье состояние срока |
| `RetentionPolicy.effectiveExpiry` | `retention: Retention` | `Date \| null` | `null` у закреплённого |
| `StoredFile.pin` | `now: Date` | `boolean` (изменилось ли состояние) | `FileGoneError` для удалённого, `FileKindNotPinnableError` для `recording` |
| `StoredFile.isPinned` | — | `boolean` | Для запрета удаления и метаданных |
| `StoredFile.markDeleted` | `now: Date, cause: FileDeletionCause` | `void` | При `cause = 'owner'` и закреплённом файле — `FilePinnedError` |
| `PinFilesUseCase.execute` | `{ ownerId: string; fileIds: readonly string[] }` | `Promise<StoredFileView[]>` | В порядке входа; `FileNotFoundError` (чужой/нет), `FileGoneError`, `FileKindNotPinnableError` |
| `CreateDownloadLinkForProcessingUseCase.execute` | `{ fileId: string }` | `Promise<DownloadLink>` | Без проверки владельца; незакреплённый или несуществующий → `FileNotFoundError` |

Новые ошибки портала в `portal/domain/errors.ts`: `RequestAttachmentNotFoundError` (`PORTAL_ATTACHMENT_NOT_FOUND`), `RequestAttachmentGoneError` (`PORTAL_ATTACHMENT_GONE`), `RequestAttachmentKindNotAllowedError` (`PORTAL_ATTACHMENT_KIND_NOT_ALLOWED`); `InvalidPriorUsageError` и `InvalidRequestAttachmentsError` — наследники `ArgumentInvalidError` (400). Новые ошибки `files/domain/errors.ts`: `FilePinnedError` (`FILE_PINNED`), `FileKindNotPinnableError` (`FILE_KIND_NOT_PINNABLE`).

Новый порт назван по правилу `.claude/rules/code-style.md` (суффикс `Port`, адаптер без названия технологии). Существующие `RequestRepository` / `SlonikRequestRepository` и `RequestQuery` / `SlonikRequestQuery` в этом change не переименовываются.

`PortalModule` импортирует `FilesModule`. `FilesModule.exports` дополняется `PinFilesUseCase` и `CreateDownloadLinkForProcessingUseCase`. README модуля `files` описывает закрепление и новые экспорты.

Миграция: `backend/db/migrations/NNN_portal_request_form_v2.sql`, где `NNN` — следующий свободный номер на момент реализации (сейчас в каталоге уже есть 042 и 043, а change `portal-password-reset` тоже заводит миграцию). Содержание — design.md D5: переименование `description` → `current_process`, NULL-колонки `desired_outcome`, `data_sources`, `company_benefit`, `prior_usage_used`, `prior_usage_details` с CHECK «анкета v2 целиком или пусто», таблица `portal_request_attachments (request_id, file_id, position)` с индексом по `file_id`, `stored_file.pinned_at` и пересоздание `stored_file_retention_one_of`. Тест миграции — `backend/src/database/postgres/portal-request-form-v2-migration.spec.ts`. Контрактные фикстуры — `portal/src/test/contract/request-responses.json` (+ новый `request-attachment-link-response.json`).

---

## Frontend — UI Model

### Pages
| Page | Route | Структура (ui / +model / +mediator) | Назначение |
|---|---|---|---|
| `NewIdeaPage` (existing, `pages/NewIdeaPage.tsx`) | `/ideas/new` | ui, без изменений кода страницы | Рендерит `RequestForm`; новая анкета приходит из фичи |
| `RequestPage` (existing, `pages/RequestPage.tsx`) | `/requests/:id` | ui, без изменений кода страницы | `RequestDetails` с новыми блоками и вложениями; открывается и автором из «Моих заявок», и разработчиком из очереди |
| `QueuePage` (existing, `pages/QueuePage.tsx`) | `/queue` | ui, без изменений | Строки ведут на `/requests/:id`; полная заявка показывается на `RequestPage` |

### Features (переиспользуемые модули с бизнес-логикой)
| Feature | Статус (new/existing) | Публичный API (index.ts) | model/ (хуки, api.ts) | Назначение |
|---|---|---|---|---|
| `requests` | existing, меняется | без новых экспортов: `RequestForm`, `RequestDetails`, `useSubmitRequest`, `requestQuery`, … | `requests.api.ts` (+`uploadFile`, `deleteFile`, `requestAttachmentLink`), `requests.schema.ts` (новые поля формы и `RequestBody`), новый `attachments.ts` (предпроверка типа/размера/лимита, константы), новый `use-attachments.ts`, новый `use-download-attachment.ts`, новый `requests.errors.ts` (тексты 404/410/413/415 и `PORTAL_ATTACHMENT_*`) | Анкета v2, вложения, показ заявки |

### UI-компоненты (page-local и shared)
| Component | Расположение (features/<f>/ui · components/ui · pages) | Props (основные) | Назначение |
|---|---|---|---|
| `RequestForm` (existing) | `features/requests/ui` | `onSubmitted`, `onCancel?` | Новые поля, вопрос о прежнем опыте, блок вложений; отправка недоступна, пока файл загружается; при 404/410 по вложению — ошибка у файла, анкета остаётся |
| `PriorUsageField` (new) | `features/requests/ui` | `value: '' \| 'yes' \| 'no'`, `details`, `errors`, `onChange` | Радио «Да/Нет» и поле «Где и что» при «Да»; при «Нет» уточнение очищается |
| `AttachmentPicker` (new) | `features/requests/ui` | `attachments: AttachmentItem[]`, `onAdd(files)`, `onRemove(localId)`, `error?` | Выбор файлов и список: имя, размер, состояние, «Убрать» |
| `RequestDetails` (existing) | `features/requests/ui` | `request`, `decision`, `comments` | «Как сейчас» вместо описания; пустые блоки скрыты |
| `IdeaDetailsSection` (new) | `features/requests/ui` | `request: IdeaRequest` | Блоки «Как хотелось бы», «Источники данных», «Выгода для компании», «Пользовались раньше»; текст с переносами строк, без разметки |
| `RequestAttachmentList` (new) | `features/requests/ui` | `requestId`, `attachments: RequestAttachment[]` | Имя, размер, «Скачать»; сообщение при 410 и других ошибках; не рендерится при пустом списке |
| `Button`, `FormField`, `Input`, `Textarea`, `Alert` (existing) | `components/ui` | — | Переиспользуются. Новый общий компонент UI Kit (радио-группа, файловый инпут) — только если его потребует ui-design.md |

Общие модули в `lib/`: `schemas/index.ts` — `requestSchema`: `currentProcess` вместо `description`, `desiredOutcome` / `dataSources` / `companyBenefit` (`string | null`), `priorUsage` (`{ used, details: string | null } | null`), `attachments` (новый `requestAttachmentSchema`), новый `downloadLinkSchema`. `api-client.ts` — тело `FormData` (без `Content-Type` и `JSON.stringify`) и функция абсолютного URL от базового адреса API для ссылки скачивания. `format.ts` — размер файла, если подходящего форматтера ещё нет.

### Hooks (model)
| Hook | Расположение | Тип (state-хук / query options factory) | Возвращает |
|---|---|---|---|
| `useAttachments()` | `features/requests/model/use-attachments.ts` | state-хук | `{ items: AttachmentItem[] /* localId, name, sizeBytes, state: 'uploading' \| 'uploaded' \| 'error', fileId?, error? */, add(files), remove(localId), markUnavailable(fileId, message), isUploading, uploadedFileIds }`; «Убрать» вызывает `deleteFile` best effort |
| `useSubmitRequest()` (existing) | `features/requests/model/use-submit-request.ts` | мутация | Тело с новыми полями и `attachmentFileIds`; инвалидирует `MY_REQUESTS_KEY` |
| `useDownloadAttachment(requestId)` | `features/requests/model/use-download-attachment.ts` | мутация | Запрашивает ссылку и запускает скачивание по абсолютному URL; `{ download(fileId), error, pendingFileId }` |
| `requestQuery(id)` / `myRequestsQuery(page)` (existing) | `features/requests/model/requests.queries.ts` | query options factory | Данные по новой `requestSchema`; кода не меняют |

### Паттерны, которые нужно учесть при проектировании
- [ ] Публичный API фичи только через `index.ts` (реэкспорт корневого UI-компонента)
- [ ] Запросы к backend — через query options factory в `model/*.queries.ts` (`queryOptions({...})`), не голыми async-функциями; загрузка, удаление файла и ссылка — мутации поверх функций `requests.api.ts`
- [ ] Ошибки API нормализуются через `ApiError` (`src/lib/errors.ts`); 410/413/415 и `PORTAL_ATTACHMENT_*` различаются по `status` / `code` в `requests.errors.ts`
- [ ] Для страницы с несколькими stateful-виджетами — `mediator/`-компонент без условного рендера (не требуется: страницы не меняются)
- [ ] Layout/контейнерные компоненты принимают именованные слоты (`header`/`body`/`footer`), а не `children` (существующий `Card` в `RequestDetails` не переделывается)
- [ ] Разделение `isInitialLoad` / `isRefreshing` вместо одного `isLoading` (не требуется: фильтров нет)
- [ ] Новые общие компоненты — в UI Kit приложения (`src/components/ui/`), цвета/радиусы — токенами

---

## Diagrams

Miro MCP в этой сессии не авторизован, поэтому диаграммы на доске не созданы. Ниже текстовое описание связей; доску можно сделать после авторизации Miro (или подтвердить, что как в `add-featurer-catalog-roadmap` достаточно текста).

### 1. Domain Entity Interaction
Miro link: `не создано (Miro MCP не авторизован)`

`IdeaRequest` владеет `ProcessText` (`currentProcess`), `IdeaDetails | null` (`ProcessText desiredOutcome`, `DetailText dataSources`, `DetailText companyBenefit`, `PriorUsage { used, DetailText | null }`) и `RequestAttachments` (упорядоченный список `fileId`, ≤10). `RequestAttachments` ссылается на `StoredFile` только по идентификатору (другой bounded context), в БД — `portal_request_attachments (request_id → portal_requests ON DELETE CASCADE, file_id → stored_file, position)`. `StoredFile` владеет `Retention` (одно из трёх: `expiring` / `heldUntil` / `pinned`). Статус и имя файла в заявку не копируются, `RequestView.attachments` собирается JOIN'ом.

### 2. External Modules Interaction
Miro link: `не создано (Miro MCP не авторизован)`

Портал (SPA) → `POST /files` (multipart, синхронно) → `files` → S3; файл живёт 30 дней. Портал → `POST /portal/requests` с `attachmentFileIds` → `portal` → `RequestAttachmentFilesPort` → адаптер → `files.PinFilesUseCase` (синхронно, общая ambient-транзакция PostgreSQL) → `stored_file.pinned_at`. Портал → `POST /portal/requests/:id/attachments/:fileId/download-link` → `portal` (политика доступа) → `files.CreateDownloadLinkForProcessingUseCase` → JWT `aud: file-download` → `{ url }`; браузер → `GET /files/:id/content?token=` → `files` → S3 (без изменений). Портал → `DELETE /files/:id` при «Убрать» (best effort; закреплённый → 409). Очистка `files` (BullMQ `files-purge`) не видит закреплённые файлы. `portal` → `auth` (guard, `@Roles`). Outbox-события заявок и `notifications` не меняются; `files` не знает о `portal`.

### 3. Layer Interaction — от Controller до Response
Miro link: `не создано (Miro MCP не авторизован)`

Подача: `RequestsController.submit` → `ZodValidationPipe(submitRequestSchema)` (400: формат, старое поле `description`, лимиты, >10 / повторы файлов, `priorUsage.details`) → `SubmitRequestUseCase.execute` → сборка VO и `IdeaRequest.create` + `validate` (400) → `transactions.run`: `RequestAttachmentFilesPort.pin` → `PinFilesUseCase` (`findByIdForUpdate` → `StoredFile.pin` → `save`) → `RequestRepository.save` (INSERT заявки и вложений) → `RequestQuery.findView` → `RequestResponse` (201). Ошибки: `RequestAttachmentNotFoundError` → 404, `RequestAttachmentGoneError` → 410, `RequestAttachmentKindNotAllowedError` → 400; любая ошибка откатывает закрепление и заявку.

Ссылка: `RequestsController.createAttachmentLink` → `ParseUUIDPipe` → `CreateRequestAttachmentLinkUseCase.execute` → `RequestQuery.findView` (нет → 404) → `RequestAccessPolicy.canView` (нет → 404) → `attachments` содержит `fileId` (нет → 404) → `RequestAttachmentFilesPort.createDownloadLink` → `CreateDownloadLinkForProcessingUseCase` (удалён → 410, нет секрета → 503) → `AttachmentLinkResponse` (200).

Удаление файла: `FilesController.delete` → `DeleteFileUseCase` → `findByIdForUpdate` → закреплён → `FilePinnedError` → 409, объект в S3 не трогается.

---

## Confirmation Checklist
- [ ] Названия entity/aggregate/VO согласованы (`ProcessText`, `DetailText`, `PriorUsage`, `IdeaDetails`, `RequestAttachments`, `Retention.pinned`)
- [ ] Названия и сигнатуры ключевых методов сервисов согласованы (`PinFilesUseCase`, `CreateDownloadLinkForProcessingUseCase`, `CreateRequestAttachmentLinkUseCase`, `RequestAttachmentFilesPort`)
- [ ] `CreateDownloadLinkForProcessingUseCase` выдаёт ссылку только на закреплённый файл (уточнение к design.md D3)
- [ ] Во вложениях принимаются только документы (xlsx, xls, csv, docx, doc, pdf, txt): скриншоты png/jpg и записи не принимаются
- [ ] Закреплённый за заявкой файл владелец удалить не может (`DELETE /files/:id` → 409 `FILE_PINNED`)
- [ ] BREAKING переименование `description` → `currentProcess` в API и БД, выкатка бэкенда и портала одним релизом
- [ ] Номер миграции — следующий свободный на момент реализации (с учётом `portal-password-reset`)
- [ ] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы
- [ ] Диаграммы взаимодействия отражают ожидаемую реализацию (сейчас текстом: Miro MCP не авторизован)
- [ ] Пользователь подтвердил переход к tasks.md
