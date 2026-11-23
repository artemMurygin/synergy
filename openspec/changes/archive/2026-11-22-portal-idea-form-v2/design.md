## Context

Мотивация — см. proposal.md («Why»). Требования — в `specs/featurer-requests`, `specs/featurer-portal-ui`, `specs/file-storage`. Изображения в чате — change `chat-image-attachments` (D9, D10).

Текущее состояние:
- Заявка (`portal_requests`, миграция 029, затем 035/036) хранит одно поле `description` (1..10000 символов). Домен — `IdeaRequest` в `backend/src/modules/portal/domain/idea-request.ts`, подача — `SubmitRequestUseCase`, чтение — `RequestQuery.findView` → `RequestView` → `RequestResponse`. Доступ к заявке — `RequestAccessPolicy.canView` (автор или `developer`, админ отдельно не выделен).
- Модуль `files` хранит содержимое в S3, метаданные в `stored_file`. Срок хранения — `Retention`, инвариант «ровно одно из `held_until` / `expires_at`» (CHECK `stored_file_retention_one_of`). Документ живёт 30 дней. Наружу экспортируются `FindOwnedFilesUseCase` (проверка вложений, его использует `chat-attachments`), `OpenFileForProcessingUseCase`, `HoldFile` / `ReleaseFileHold`, `StoreGeneratedFile`. Ссылку на скачивание выдаёт `POST /files/:id/download-link`: это JWT `aud: file-download`, `sub: fileId`. Сам маршрут `GET /files/:id/content?token=` проверяет только токен.
- `TransactionRunnerPort` даёт общую (ambient) транзакцию. Репозиторий `stored_file` и репозитории портала работают через `executor()`, поэтому операции двух модулей можно выполнить в одной транзакции.
- Портал файлы пока не загружает. API заявок вызывает только портал: в control-center есть лишь построение URL `<portal>/requests/<id>`, manager-helper заявки не использует (проверено grep'ом).
- Вид файла (`FILE_KINDS = ['recording', 'document']`, `files/domain/file-kind.ts`) выводится из типа содержимого (`ALLOWED_MEDIA_TYPES`), тип определяет `MediaTypeDetector` по сигнатуре (`file-type`), для csv/txt — по расширению. Лимиты: `FILES_MAX_RECORDING_MB`, `FILES_MAX_DOCUMENT_MB`; срок документа — `FILES_DOCUMENT_RETENTION_DAYS`. В БД `stored_file.kind` ограничен CHECK (миграция 020).
- Потребители вида файла: `shared/agent-capability/attachment-ref.ts` (`ATTACHMENT_KINDS`, проверка в `AttachmentRef.of` и `MessageAttachment`), `assistant` (`thread-history.response.ts`, блок `[Вложения]` в `run-input.ts` — агент видит только метаданные: id, имя, вид, размер), `orchestrator-prompt.ts` (вложение `recording` → специалист по встречам), `transcription` (подписчики `file.uploaded` / `file.deleted` фильтруют `kind === 'recording'`, открывает файлы только он), `tasks/infrastructure/meeting-recordings.ts` (только `recording`). Агенты `sheets-qa`, `price-policy-rag`, `audit-agent` файлы чата не открывают. Клиенты чата (`@synergy/ui-kit`, control-center) знают только `recording` / `document` — их обновляет `chat-image-attachments`. В этом change `AttachmentRef` и `assistant` не меняются: файл `image` в чате отклоняется, как сейчас любой неизвестный вид.
- Вложения задач (`task-attachments`) — отдельное хранилище на диске сервера без белого списка типов (лимит `TASKS_MAX_FILE_SIZE_MB` = 20, отдаются только как скачивание с `nosniff`). Изображения там уже принимаются; `ui-kit/src/tasks/AttachmentList.tsx` не ограничивает выбор (`accept` нет).

## Goals / Non-Goals

**Goals:**
- Новые структурированные поля анкеты с серверной и клиентской проверкой.
- Вложения заявки по паттерну `chat-attachments`: файл загружается заранее, в заявку передаётся `fileId`. Плюс гарантия, что вложения не исчезнут по сроку хранения.
- Скачивание вложений автором и разработчиками без ослабления общего правила «файл видит только владелец» в маршрутах `/files`.
- Безопасная миграция существующих заявок.
- Изображения (скриншоты, фото документов) как третий вид файла `image` в `files`; в этом change их прикрепляет анкета портала.
- Удаление автором вложения из уже поданной заявки в любом статусе.
- Процент загрузки файла в анкете.

**Non-Goals:**
- Редактирование полей заявки после подачи и добавление файлов к поданной заявке (удалять вложения автор может, добавлять — нет).
- Записи (аудио/видео) во вложениях заявки: отклоняются (400).
- Изображения в чате ассистента — change `chat-image-attachments`. Зрение (vision) — там же в Non-Goals, отдельный change.
- Миниатюры изображений на экране заявки (там иконка вида). Миниатюра есть только у ещё не отправленного файла в анкете, из локального `File` (`URL.createObjectURL`), без запросов к серверу.
- gif, heic/heif, svg, bmp, tiff во вложениях.
- Событие в истории заявки или уведомление об удалении вложения.
- Открепление файла без удаления и удаление заявок.
- Изменение расчёта сэкономленных часов.
- Доступ админа к вложениям в обход `RequestAccessPolicy`: если правило доступа к заявке расширят, вложения последуют за ним автоматически.

## Decisions

### D1. Вложения — ссылки на файлы модуля `files`, а не собственное хранилище
Файл загружается через `POST /files`, в `POST /portal/requests` передаётся `attachmentFileIds: uuid[]`. Связь хранится в новой таблице `portal_request_attachments (request_id → portal_requests ON DELETE CASCADE, file_id → stored_file, position, PK (request_id, file_id), UNIQUE (request_id, position))`, по образцу `chat_message_attachment`. Статус файла не копируется: при чтении он берётся JOIN'ом из `stored_file`.

- Альтернатива A — как в `task-attachments`: загрузка `POST /portal/requests/:id/attachments` на диск сервера. Отклонена. Заявки ещё нет на момент заполнения анкеты, так что пришлось бы либо создавать черновик, либо делать вторую фазу. Кроме того, это второе хранилище со своими лимитами, а проверку типов по содержимому, S3 и подписанные ссылки `files` уже даёт.
- Альтернатива B — multipart-подача анкеты вместе с файлами. Отклонена: долгий запрос на 10×50 МБ, нет прогресса по файлам, повтор при ошибке заново гонит все байты.

Проверка: порт портала `RequestAttachmentFilesPort` с адаптером поверх use case'ов `files` (см. D2, D8), ошибки `files` переводятся в ошибки домена портала, как в `FilesAttachmentLookup` модуля `assistant`. Лимит 10 и запрет повторов проверяются в Zod-схеме (400). Допустимы виды `document` и `image`; `recording` → 400 `PORTAL_ATTACHMENT_KIND_NOT_ALLOWED`. Чужой или несуществующий файл → 404 `PORTAL_ATTACHMENT_NOT_FOUND`. Удалённый → 410 `PORTAL_ATTACHMENT_GONE`. Файл, уже закреплённый за другой заявкой → 409 `PORTAL_ATTACHMENT_IN_USE`.

Файл принадлежит не больше чем одной заявке: `UNIQUE (file_id)` в `portal_request_attachments` (вместо прежнего «файл MAY быть в нескольких заявках»). Это нужно для удаления вложения (D8): флаг `pinned` — не счётчик ссылок, и удаление файла из одной заявки не должно ломать другую. Портал всегда загружает файлы заново, поэтому на сценарии это не влияет.

### D2. Бессрочное хранение — «закрепление» (`pinned`) в модуле `files`
В `stored_file` добавляется `pinned_at TIMESTAMPTZ NULL`. CHECK срока хранения меняется на «закреплён и оба срока пусты, либо не закреплён и задан ровно один срок». `Retention` получает третье состояние `pinned()`. `RetentionPolicy.effectiveExpiry` для него возвращает «никогда», `StoredFile.isExpired` → `false`, выборка очистки уже фильтрует по `expires_at` / `held_until` и закреплённые файлы не видит. Инвариант «активный документ имеет срок» в `StoredFile.validate` ослабляется до «или закреплён». Новый экспортируемый use case `PinFilesUseCase({ ownerId, fileIds })` под `SELECT … FOR UPDATE` проверяет каждый файл (свой, `active`, вид `document` или `image`, ещё не закреплён) и закрепляет. Уже закреплённый файл → `FileAlreadyPinnedError` (`FILE_ALREADY_PINNED`): закрепление эксклюзивно — один файл за одной сущностью. Use case работает в ambient-транзакции вызывающего.

`SubmitRequestUseCase` выполняет `transactions.run(() => { pin(files); save(request + attachments) })`. Ошибка любой части откатывает всё (сценарий «Откат вместе с сущностью»).

- Альтернатива A — новый вид файла `attachment` с собственным сроком. Отклонена: вид определяется типом содержимого при загрузке, а не назначением; на момент загрузки назначение неизвестно; ломает `kind` в событиях `file.uploaded`.
- Альтернатива B — продлевать `expires_at` на далёкую дату. Отклонена: неявная семантика («2126 год»), видна в API как реальный срок.
- Альтернатива C — копировать содержимое в объект портала. Отклонена: двойное хранение и отдельная очистка.
- Альтернатива D — подсчёт ссылок (pin count) с откреплением. Отклонена: эксклюзивное закрепление (один файл — одна сущность) проще и достаточно для удаления вложения (D8). При появлении удаления заявок — отдельный change.

Удаление закреплённого файла через `DELETE /files/:id` → 409 `FILE_PINNED` (`DeleteFileUseCase`): иначе в заявке осталась бы связь на удалённый файл. Закреплённый файл удаляется только через API сущности (D8), которая в той же транзакции убирает свою связь. Альтернатива «разрешить удаление через `/files` и показывать `deleted`, как в чате» отклонена: в заявке висело бы мёртвое вложение, а разработчик не понимал бы, удалено оно автором или сломалось.

### D3. Скачивание — ссылку выдаёт API заявки
Новый маршрут `POST /portal/requests/:id/attachments/:fileId/download-link` → `{ url, expiresAt }`. Новый use case портала `CreateRequestAttachmentLinkUseCase`:
1. загружает заявку;
2. проверяет `RequestAccessPolicy.canView`, иначе `RequestNotFoundError` → 404;
3. проверяет, что `fileId` есть среди вложений заявки (иначе 404);
4. вызывает новый экспортируемый use case `files` `CreateDownloadLinkForProcessingUseCase(fileId)` без проверки владельца: 410 для удалённого, 503 без секрета.

URL — прежний `/files/:id/content?token=…`, маршрут скачивания не меняется.

- Альтернатива — разрешить в `/files/:id/download-link` доступ «владелец или имеющий доступ к сущности». Отклонена: модулю `files` пришлось бы знать о заявках, а правило 404 для чужих файлов перестало бы быть локальным.
- Альтернатива — проксировать байты через портал (`GET /portal/requests/:id/attachments/:fileId`). Отклонена: дублирует потоковую отдачу из S3 и заголовки, а в браузере всё равно нужна ссылка без `Authorization`.

### D4. Контракт API: переименование `description` → `currentProcess` (**BREAKING**)
Тело `POST /portal/requests` (strict-объект):
```
title, currentProcess, desiredOutcome, dataSources, companyBenefit,
priorUsage: { used: boolean, details?: string },   // details обязателен при used=true, запрещён при used=false
frequency, minutesPerRun, peopleCount,
attachmentFileIds?: uuid[]                          // ≤10, уникальны
```
В ответе заявки `description` заменён на `currentProcess: string`. Добавлены `desiredOutcome`, `dataSources`, `companyBenefit: string | null`, `priorUsage: { used: boolean; details: string | null } | null` и `attachments: { fileId, name, mediaType, kind, sizeBytes, status }[]` (`kind`: `document` | `image`).

Лимиты: `currentProcess` и `desiredOutcome` — 1..10000 (как прежнее `description`), `dataSources`, `companyBenefit`, `priorUsage.details` — 1..2000, всё после trim. Константы живут в домене (value objects по образцу `RequestTitle`), Zod-схема и портал берут те же числа.

- Альтернатива — оставить `description` со значением «Как сейчас» и только добавить поля. Тогда ответ остался бы совместим, но тело запроса всё равно ломается (новые обязательные поля), а двусмысленное имя закрепилось бы навсегда. Единственный клиент — портал, он выкатывается вместе с бэкендом. Поэтому выбрано явное имя.

Строгий `priorUsage.details` при `used=false` (400, а не молча отбросить) нужен, чтобы клиент не отправлял скрытое поле; портал очищает его сам.

### D5. Хранение и миграция
Миграция `NNN_portal_request_form_v2.sql` (номер — следующий свободный на момент реализации; сейчас последняя 043):
- `ALTER TABLE portal_requests RENAME COLUMN description TO current_process`;
- `ADD COLUMN desired_outcome TEXT, data_sources TEXT, company_benefit TEXT, prior_usage_used BOOLEAN, prior_usage_details TEXT`, все NULL для старых строк;
- CHECK `prior_usage_details IS NULL OR prior_usage_used`, CHECK непустоты (`btrim`) для заданных значений;
- CHECK «анкета v2 целиком или пусто»: `desired_outcome`, `data_sources`, `company_benefit`, `prior_usage_used` либо все NULL, либо все заданы, и при `prior_usage_used` задан `prior_usage_details`;
- `CREATE TABLE portal_request_attachments` (D1) с `UNIQUE (file_id)` (он же индекс по `file_id`);
- `ALTER TABLE stored_file ADD COLUMN pinned_at TIMESTAMPTZ`, пересоздание `stored_file_retention_one_of`;
- пересоздание CHECK `stored_file.kind`: `kind IN ('recording', 'document', 'image')` (D7).

В домене `IdeaRequest` новые поля сгруппированы в value object `IdeaDetails | null`: `null` означает заявку, поданную до расширения анкеты. `create` требует `IdeaDetails`, `restore` допускает `null`. Вложения в ответах собираются одним запросом (`json_agg … ORDER BY position` в `slonik-request.query.ts`) без N+1 для списков.

### D6. Портал
- `requests.schema.ts`: новые поля формы, `priorUsage` — `'' | 'yes' | 'no'`, лимиты как на сервере; `requestSchema` в `lib/schemas` — новые поля (nullable) и `attachments`.
- Загрузка файлов с процентом (решено). `fetch` не даёт прогресса отправки тела, поэтому загрузка идёт через `XMLHttpRequest` с `xhr.upload.onprogress`. В `lib/api-client.ts` клиент получает метод `upload<T>(path, form: FormData, { schema, onProgress, signal })`: тот же базовый URL и access-токен, `withCredentials`, без `Content-Type` (границу multipart ставит браузер); ошибка разбирается тем же `toApiError` (через общий разбор статуса и JSON-тела — новый `apiErrorFrom(status, body)` в `lib/errors.ts`), обрыв сети → `unavailableError`, `signal.abort()` → `xhr.abort()`. Поверх него — `uploadFile(file, { onProgress, signal })` в `features/requests/model/requests.api.ts` (`POST /files`, ответ по `storedFileSchema`). Хук `useAttachments` хранит каждый файл как `{ localId, name, sizeBytes, kind, progress: 0..1, previewUrl, state: uploading | uploaded | error, fileId?, error? }`.
- Клиентская предпроверка — по расширению: документы (`.xlsx .xls .csv .docx .doc .pdf .txt`) до `MAX_DOCUMENT_MB` = 50, изображения (`.png .jpg .jpeg .webp`) до `MAX_IMAGE_MB` = 20 (константы в `features/requests/model/attachments.ts`, совпадают с `FILES_MAX_*` по умолчанию); сервер остаётся источником истины. Атрибут `accept` у инпута — тот же список.
- Миниатюра в анкете: для `image/*` — `URL.createObjectURL(file)`, освобождается при «Убрать», после отправки анкеты и при размонтировании (как `previewOf` / `revoke` в `use-composer-attachments.ts` ui-kit). На экране заявки миниатюр нет (Non-Goals), только иконка по `kind`.
- «Убрать» в анкете убирает файл из списка и вызывает `DELETE /files/:id` best effort: незакреплённый файл и так удалится через 30 дней.
- Удаление вложения поданной заявки: `deleteRequestAttachment(requestId, fileId)` (`DELETE /portal/requests/:id/attachments/:fileId`) и мутация `useDeleteRequestAttachment(requestId)`; после успеха — `invalidateQueries` заявки (`requestQuery(id)`) и `MY_REQUESTS_KEY`. Действие «Удалить» в `RequestAttachmentList` показывается, только если текущий пользователь — автор (`request.author.id` совпадает с текущим пользователем), перед запросом — диалог подтверждения с именем файла.
- Скачивание: `requestAttachmentLink(requestId, fileId)` → открыть `url` (через `api-client` base URL) в скрытой ссылке или `window.location`.
- `RequestDetails` показывает блоки по D5: пустые (`null`) скрыты. Используется и на `RequestPage`, и в `QueuePage`, так что изменение одно.
- Макеты новой анкеты, миниатюр изображений, процента загрузки и удаления вложения — в ui-design.md этого change. Плитка изображения в чате — в change `chat-image-attachments`.

### D7. Изображения — третий вид файла `image` в `files`
`FILE_KINDS = ['recording', 'document', 'image']`. В `ALLOWED_MEDIA_TYPES`: `image/png`, `image/jpeg` (синоним `image/jpg`), `image/webp` → `image`. Тип по-прежнему определяет `MediaTypeDetector` по сигнатуре (`file-type` эти форматы распознаёт); fallback по расширению остаётся только для csv/txt, поэтому переименованный файл не пройдёт, а JPEG с расширением `.png` получит `image/jpeg`.
- gif не принимаем: скриншоты и фото документов приходят в png/jpeg/webp, анимация в заявке и чате не нужна, а вес у gif большой. heic не нужен (iPhone при загрузке через браузер отдаёт jpeg). svg не принимаем — это активное содержимое (XSS при открытии).
- Лимит — новая настройка `FILES_MAX_IMAGE_MB` (по умолчанию 20) в `env.schema.ts`; `UploadFileUseCase.maxBytes(kind)` выбирает по трём видам, `FilesSettings` получает `maxImageBytes`.
- Срок хранения — как у документа, та же `FILES_DOCUMENT_RETENTION_DAYS`: отдельная настройка не нужна, жизненный цикл у скриншота тот же, что у документа (загрузили к вопросу или анкете). `RetentionPolicy.initial`: `recording` → удержание, остальные → `expiring(documentDays)`. README фиксирует, что настройка действует на документы и изображения.
- `StoreGeneratedFile` по-прежнему создаёт только документы. Закрепить можно `document` и `image`.
- `file.uploaded` / `file.deleted` получают `kind: 'image'` автоматически (схема события берёт `FILE_KINDS`); подписчики `transcription` фильтруют `recording` и не меняются.
- Альтернатива — изображения как вид `document`. Отклонена: у изображения другой лимит, а клиентам и агенту нужно отличать картинку от документа (иконка, фраза агента «содержимое не анализирую»).

### D8. Удаление вложения автором
Маршрут `DELETE /portal/requests/:id/attachments/:fileId` → 204. Новый use case портала `DeleteRequestAttachmentUseCase({ actorId, roles, requestId, fileId })`:
1. `RequestRepository.findById` (нет → `RequestNotFoundError`, 404);
2. `RequestAccessPolicy.canView` (нет → 404, как для несуществующей заявки);
3. `actorId !== request.authorId` → `RequestAttachmentNotOwnedError` (`PORTAL_ATTACHMENT_NOT_OWNED`, 403; по образцу `CommentNotOwnedError`);
4. `request.removeAttachment(fileId)` — `RequestAttachments.without(fileId)`; файла нет среди вложений → `RequestAttachmentNotFoundError` (404, в том числе при повторном удалении);
5. `transactions.run`: `RequestRepository.removeAttachment(requestId, fileId)` (DELETE строки; позиции остальных не пересчитываются, порядок по `position` сохраняется) → `RequestAttachmentFilesPort.delete(authorId, fileId)` → новый экспортируемый `files` use case `DeletePinnedFileUseCase({ ownerId, fileId })`.

`DeletePinnedFileUseCase` повторяет `DeleteFileUseCase`, но для закреплённого файла: `findByIdForUpdate` → свой и закреплённый, иначе `FileNotFoundError` → уже удалён → выход → `markDeleted(now, 'owner', { viaEntity: true })` → `save` → событие `file.deleted` → `storage.delete` через `TransactionRunner.afterCommit`. `pinned_at` остаётся (история), признак `pinned` в метаданных показывается только у `active` файла; CHECK срока хранения не меняется. Объект в S3 удаляется только после коммита транзакции (в том числе внешней транзакции удаления вложения): откат оставляет и связь, и объект. Сбой S3 после коммита логируется; запись уже `deleted`, объект остаётся сиротой.

Статус заявки не проверяется: удалять можно в `new`, `under_review`, `accepted`, `rejected`. Решение, поля анкеты и outbox-события заявки не меняются; событие в истории заявки и уведомление не создаются — вложение просто пропадает из списка (у разработчика — при следующей загрузке заявки). Ссылка, уже выданная разработчику, даёт 410.

- Альтернатива — открепить файл и оставить его владельцу до срока хранения. Отклонена: пользователь просит именно удалить материалы из заявки; открепление вернуло бы файл в «30 дней» без видимой пользы, а сам файл автору в портале больше негде увидеть.
- Альтернатива — показывать удалённое вложение со статусом `deleted`. Отклонена: удаление автором — осознанное действие, разработчику не нужен «мёртвый» элемент (в отличие от истечения срока в чате).
- Альтернатива — разрешить удаление разработчику. Отклонена: материалы принадлежат автору.

### D9. Изображения в чате ассистента — вне этого change
Изображения в чате ассистента (вид `image` в `AttachmentRef` и истории чата, правило в `orchestrator-prompt.ts`, `ACCEPTED_FILE_TYPES` / `FileTile` / `message-files.ts` в `@synergy/ui-kit`, `files.schema.ts` в control-center) вынесены в change `chat-image-attachments`. Этот change даёт ему только вид `image` в `files` (D7). До его реализации композер чата изображения не предлагает; перетаскивание картинки в чат заканчивается ошибкой загрузки или отклонением запуска — допустимо (см. proposal).

### D10. Размер change: срез B вынесен в `chat-image-attachments`
Вместе с изображениями в чате объём был около 50 задач — больше ориентира ~40. Срез B (чат: `assistant`, ui-kit, control-center, manager-helper, ~13 задач) вынесен в change `chat-image-attachments`; здесь остаётся около 37 задач: `files` (вид `image`, закрепление, удаление через сущность), `portal` (анкета, вложения, удаление вложения), миграция, портал. Порядок: сначала этот change, затем `chat-image-attachments`.

## Risks / Trade-offs

- [Бессрочные файлы растят S3] → лимит 10 файлов на заявку (документ до 50 МБ, изображение до 20 МБ), записи не принимаются; автор может удалить ненужное вложение. Заявок немного (идеи сотрудников). Метрика объёма закреплённых файлов — через существующий `stored_file`, при необходимости отдельный change с откреплением после решения.
- [Рассинхрон выкладки бэкенда и портала из-за BREAKING] → выкладывать вместе. Контрактные фикстуры `portal/src/test/contract/request-*.json` обновляются в той же ветке. Старый портал после выкладки бэкенда получит 400 на подаче, чтение сломается на `currentProcess`: окно — время выкладки.
- [Гонка «очистка удаляет файл в момент подачи»] → `PinFiles` берёт строку под `FOR UPDATE`. Очистка тоже перечитывает строку под блокировкой и пропускает файл, у которого больше нет срока. Если очистка успела первой, подача получает 410.
- [Файл загружен, анкета не отправлена] → незакреплённый документ удаляется по обычному сроку (30 дней), мусора не остаётся.
- [Удаление вложения: коммит прошёл, а удаление объекта из S3 после коммита упало] → запись `deleted`, связи нет, объект остаётся в S3 сиротой; ошибка в логе (`Pinned file object delete failed`). Обратный порядок (S3 до коммита) хуже: откат оставил бы вложение без содержимого.
- [Разработчик скачивает вложение, которое автор удаляет] → 410 «файл удалён», экран заявки показывает «файл недоступен»; после обновления вложения нет.
- [Картинка в чате до `chat-image-attachments`] → композер её не предлагает; перетаскивание даёт ошибку загрузки или отклонение запуска, файл удаляется по сроку. Допустимо до выкатки `chat-image-attachments`.
- [XHR вместо fetch в портале] → единственный путь с прогрессом; токен и базовый URL берутся из того же `api-client`, обработка ошибок общая с `request` через `apiErrorFrom`.
- [Разработчик получает ссылку на чужой файл] → только через проверку доступа к заявке и принадлежности файла заявке. Токен ссылки по-прежнему привязан к одному `fileId` и живёт 5 минут.

## Migration Plan

1. Миграция NNN применяется при старте бэкенда. Переименование колонки и добавление NULL-колонок — мгновенные операции без перезаписи таблицы. Существующие строки получают `current_process` = прежнее описание, остальное NULL.
2. Выкладка одним релизом (решено): бэкенд и портал. BREAKING `description` → `currentProcess` переходного периода не имеет. Клиенты чата — следующим релизом с `chat-image-attachments`.
3. Откат (вручную, комментарий `-- Down` в миграции): `DROP TABLE portal_request_attachments; ALTER TABLE portal_requests DROP COLUMN …, RENAME COLUMN current_process TO description; UPDATE stored_file SET expires_at = now() + interval '30 days' WHERE pinned_at IS NOT NULL; ALTER TABLE stored_file DROP COLUMN pinned_at` с возвратом прежнего CHECK срока; файлы вида `image` перед возвратом CHECK `kind` помечаются удалёнными (`UPDATE stored_file SET status = 'deleted', deleted_at = now() WHERE kind = 'image'`, объекты S3 удаляются вручную) или CHECK `kind` оставляется расширенным. Заявки, поданные после выкладки, при откате теряют новые поля, их «Как сейчас» остаётся описанием.

## Open Questions

- Открепление/удаление вложений после окончательного решения по политике хранения заявок (например, через год после отклонения) — решить, когда появится политика хранения заявок.
