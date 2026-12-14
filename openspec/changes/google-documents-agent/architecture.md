# Architecture: google-documents-agent

## Scope

В основном backend, модуль `agent-files`: порты и адаптеры Google Drive/Docs/Sheets/Slides, растеризация PDF, оценка изображений моделью, шлюз проверки, инструменты и промпт специалиста. Точечные правки:
- `files` — pptx в белом списке типов;
- `auth` — экспорт `GetEmployeeUseCase` (почта сотрудника);
- `assistant` — правило маршрутизации и передача ссылок в промпте оркестратора;
- `ui-kit` — `.pptx` в списке прикрепляемых файлов.

Новых страниц и компонентов нет: ссылка на Google-файл выводится markdown-ссылкой ответа, экспорт приходит существующим вложением.

Пути ниже даны относительно `backend/src/modules/`, если не указано иное.

---

## Backend — Domain Model

### Entities
| Name | Status | Aggregate root? | Ключевые поля | Назначение | Файл |
|---|---|---|---|---|---|
| `GoogleFile` | new | нет (снимок файла Drive, не хранится у нас) | `id: RemoteFileId`, `kind: GoogleFileKind`, `title`, `binding: ChatBinding \| null`, `version: number`, `webViewLink` | Файл общего диска глазами специалиста; `assertBoundTo(threadId)` бросает `ForeignRemoteDocumentError` | `agent-files/domain/google/google-file.ts` |
| `VerificationLedger` | new | да | `entries: Map<fileId, VerificationEntry>`, `maxRounds` | Шлюз выдачи на один запуск: какие версии файлов проверены, сколько кругов потрачено | `agent-files/domain/verification/verification-ledger.ts` |
| `VerificationEntry` | new | нет (внутри `VerificationLedger`) | `fileId`, `verifiedVersion \| null`, `rounds`, `lastReport: VerificationReport \| null` | Состояние проверки одного файла | `agent-files/domain/verification/verification-ledger.ts` |

### Aggregates
| Aggregate | Root entity | Входит в состав | Инварианты, которые защищает |
|---|---|---|---|
| VerificationLedger | `VerificationLedger` | `VerificationEntry`, `VerificationReport` | <ul><li>выдача разрешена, только если текущая версия файла = `verifiedVersion`, иначе `DocumentVerificationRequiredError`</li><li>`rounds ≤ maxRounds`; проверка сверх лимита — `VerificationRoundsExhaustedError`, выдача при этом разрешена с последними замечаниями</li><li>отчёт «визуальная оценка не выполнена» засчитывается как проверка</li><li>файл, не проходивший проверку в этом запуске, выдать нельзя</li></ul> |

### Value Objects
| Name | Поля | Почему VO | Файл |
|---|---|---|---|
| `RemoteFileId` | `value` | Непустой, символы `[A-Za-z0-9_-]`, длина ≤ 200; защищает от инъекции в запрос Drive `q` | `agent-files/domain/google/remote-file-id.ts` |
| `GoogleFileKind` | `document \| spreadsheet \| presentation` | Закрытый набор; Google MIME, MIME импорта из docx/xlsx/pptx, допустимые форматы экспорта (docx/pdf, xlsx, pptx/pdf) | `agent-files/domain/google/google-file-kind.ts` |
| `ChatBinding` | `threadId`, `userId`, `kind` | Неизменяем; `toAppProperties()` / `fromAppProperties()` с ключами `synergyThreadId`, `synergyUserId`, `synergyKind` | `agent-files/domain/google/chat-binding.ts` |
| `DocumentTemplate` | `key`, `kind`, `fileId: RemoteFileId`, `title`, `purpose` | Проверяет `key` (`[a-z0-9-]`), непустые `title`/`purpose` | `agent-files/domain/google/document-template.ts` |
| `TemplateCatalog` | `templates[]` | Уникальность `key`; `find(key, kind)` — `UnknownTemplateError` при отсутствии или несовпадении вида | `agent-files/domain/google/document-template.ts` |
| `DocHtml` | `value` | Непустой, ≤ 1 МБ; изображения только `data:` URI, иначе `InvalidRemoteSpecError` | `agent-files/domain/google/doc-html.ts` |
| `TextReplacement` | `find`, `replace`, `matchCase` | `find` непустой, ≤ 500 символов | `agent-files/domain/google/text-replacement.ts` |
| `SpreadsheetOperation` | union: `writeRange`, `formatRange`, `conditionalFormat`, `addSheet`, `removeSheet`, `renameSheet`, `freeze`, `columnWidth`, `addChart` | Валидация A1-диапазонов, формулы только в поле `formula`, текст с `= + - @` остаётся текстом | `agent-files/domain/google/spreadsheet-operations.ts` |
| `SlideSpec` | `layout`, `title?`, `subtitle?`, `body?`, `notes?`, `elements[]` | Макет из закрытого набора или имя макета шаблона; ограничения длины текста | `agent-files/domain/google/slide-operations.ts` |
| `SlideOperation` | union: `insertSlide`, `replaceSlide`, `deleteSlide`, `moveSlide`, `replaceText` | Номера слайдов ≥ 1, ограничение числа операций на вызов | `agent-files/domain/google/slide-operations.ts` |
| `SlideElement` | union: `textBox`, `image` (имя файла рабочей папки), `sheetsChart` (`spreadsheetId`, `chartId`) + `box: NormalizedSlideBox` | Ссылки на файлы рабочей папки — через `WorkspaceFileName` | `agent-files/domain/google/slide-operations.ts` |
| `NormalizedSlideBox` | `x`, `y`, `width`, `height` в `0..1` | Блок внутри слайда (`x + width ≤ 1`, `y + height ≤ 1`); `toEmu(pageSize)` | `agent-files/domain/google/normalized-slide-box.ts` |
| `ExportFormat` | `docx \| xlsx \| pptx \| pdf` | Совместимость с `GoogleFileKind`, MIME экспорта, расширение имени | `agent-files/domain/google/google-file-kind.ts` |
| `DocumentIssue` | `source: deterministic \| visual`, `kind`, `page \| null`, `location \| null` (лист!ячейка), `description` | Неизменяем; `toText()` для отчёта агенту | `agent-files/domain/verification/document-issue.ts` |
| `VerificationReport` | `status: accepted \| issues \| visual_skipped`, `issues[]`, `reviewedPages[]`, `totalPages`, `skipReason \| null` | Статус согласован с `issues` (accepted — без замечаний); `toText()` | `agent-files/domain/verification/verification-report.ts` |
| `PageSelection` | `pages[]` | `PageSelection.pick(total, changed, limit)`: первые, последняя, изменённые, не больше `limit` | `agent-files/domain/verification/page-selection.ts` |
| `GoogleSettings` | `enabled`, `sharedDriveId`, `folderId`, `templates: TemplateCatalog`, `reviewModel`, `reviewMaxPages`, `reviewMaxRounds`, `reviewImageMaxSidePx`, `maxRetries` | Собирается из конфига; `enabled` только при учётных данных и `sharedDriveId` | `agent-files/agent-files.config.ts` |

### Services
| Service | Слой | Ответственность | Файл |
|---|---|---|---|
| `GoogleDrivePort` | domain (port) | Создание пустого файла и импорт HTML/docx/xlsx/pptx с конвертацией, копия, перезапись содержимым, экспорт, `appProperties`, поиск файлов чата, версия и ссылка, права, удаление временного файла, загрузка изображения | `agent-files/domain/ports/google-drive.port.ts` |
| `GoogleDocsPort` | domain (port) | `replaceAllText`, чтение текста документа | `agent-files/domain/ports/google-docs.port.ts` |
| `GoogleSheetsPort` | domain (port) | Пачка `SpreadsheetOperation`, чтение диапазона, чтение всех значений (для проверки), список листов | `agent-files/domain/ports/google-sheets.port.ts` |
| `GoogleSlidesPort` | domain (port) | Пачка `SlideOperation`, чтение структуры слайдов, миниатюра слайда | `agent-files/domain/ports/google-slides.port.ts` |
| `PageRasterizerPort` | domain (port) | PDF → PNG выбранных страниц, число страниц, текст страницы | `agent-files/domain/ports/page-rasterizer.port.ts` |
| `DocumentReviewPort` | domain (port) | Оценка изображений по чек-листу, ответ — `DocumentIssue[]` и статус | `agent-files/domain/ports/document-review.port.ts` |
| `EmployeeEmailPort` | domain (port) | Рабочая почта сотрудника по `userId` или `null` | `agent-files/domain/ports/employee-email.port.ts` |
| `DeterministicChecks` | domain | Ошибки формул, маркеры `{{…}}`, пустые слайды, пустые страницы → `DocumentIssue[]` | `agent-files/domain/verification/deterministic-checks.ts` |
| `VerificationLedgers` | application | Реестр `VerificationLedger` на запуск (по образцу `PublishedFileRegistries`, очистка в `ctx.onFinish`) | `agent-files/application/google/verification-ledgers.ts` |
| `GoogleFilesUseCases` | application | Список файлов чата, импорт вложения, список шаблонов, загрузка с проверкой привязки | `agent-files/application/google/google-files.use-cases.ts` |
| `GoogleDocsUseCases` | application | Создание (HTML или шаблон + замены), чтение, перезапись, точечные замены | `agent-files/application/google/google-docs.use-cases.ts` |
| `GoogleSheetsUseCases` | application | Создание (пусто или шаблон + операции), чтение диапазона, применение операций | `agent-files/application/google/google-sheets.use-cases.ts` |
| `GoogleSlidesUseCases` | application | Создание по `SlideSpec[]` (шаблон или предопределённые макеты), чтение, операции, загрузка изображений из рабочей папки | `agent-files/application/google/google-slides.use-cases.ts` |
| `VerifyGoogleFileUseCase` | application | Получение изображений (миниатюры или PDF → PNG), `DeterministicChecks`, `DocumentReviewPort`, запись в `VerificationLedger` | `agent-files/application/google/verify-google-file.use-case.ts` |
| `DeliverGoogleFileUseCase` | application | Шлюз ledger, права сотруднику, экспорт в рабочую папку, `PublishFileUseCase` | `agent-files/application/google/deliver-google-file.use-case.ts` |
| `GoogleApiClients` | infrastructure | Один JWT-клиент (scopes drive, documents, spreadsheets, presentations) и клиенты API | `agent-files/infrastructure/google/google-api-clients.ts` |
| `withGoogleRetry` | infrastructure | Повтор 429/5xx с экспоненциальной задержкой; маппинг в `RemoteQuotaExceededError`, `RemoteServiceUnavailableError`, `RemoteAccessDeniedError`; семафор дорогих чтений | `agent-files/infrastructure/google/google-retry.ts` |
| `GoogleDriveAdapter` | infrastructure | `GoogleDrivePort`, `supportsAllDrives`, экспорт листа Sheets в PDF через export URL | `agent-files/infrastructure/google/google-drive.adapter.ts` |
| `GoogleDocsAdapter` | infrastructure | `GoogleDocsPort` | `agent-files/infrastructure/google/google-docs.adapter.ts` |
| `GoogleSheetsAdapter` | infrastructure | `GoogleSheetsPort`: операции → `batchUpdate` | `agent-files/infrastructure/google/google-sheets.adapter.ts` |
| `GoogleSlidesAdapter` | infrastructure | `GoogleSlidesPort`: `SlideSpec`/операции → `batchUpdate`, EMU, `getThumbnail` | `agent-files/infrastructure/google/google-slides.adapter.ts` |
| `PdfJsPageRasterizer` | infrastructure | `PageRasterizerPort` на `pdfjs-dist` + `@napi-rs/canvas` | `agent-files/infrastructure/pdfjs-page-rasterizer.ts` |
| `OpenAiDocumentReview` | infrastructure | `DocumentReviewPort`: пачки по 6 изображений, структурированный ответ (zod), промпт чек-листа | `agent-files/infrastructure/openai-document-review.ts` |
| `AuthEmployeeEmailAdapter` | infrastructure | `EmployeeEmailPort` над `GetEmployeeUseCase` (`EmployeeNotFoundError` → `null`) | `agent-files/infrastructure/auth-employee-email.adapter.ts` |
| `createGoogleFileTools` | interface | Инструменты `gfile_*`, `gdoc_*`, `gsheet_*`, `gslides_*`, `gtemplates_list` (zod `strictObject`, ошибки текстом) | `agent-files/interface/agent/google-file-tools.ts` |
| `buildFilesAgentPrompt` | interface (existing) | Раздел Google при `googleEnabled` | `agent-files/interface/agent/files-agent-prompt.ts` |
| `FilesAgentCapability` | interface (existing) | Подключает инструменты Google при `GoogleSettings.enabled` | `agent-files/interface/agent/files-agent.capability.ts` |
| `MediaTypeDetector`, `ALLOWED_MEDIA_TYPES` | infrastructure/domain (existing) | pptx в белом списке | `files/infrastructure/media-type-detector.ts`, `files/domain/media-type.ts` |
| `orchestrator-prompt` | infrastructure (existing) | Маршрутизация презентаций/PDF/Google к специалисту по файлам, ссылки без изменений | `assistant/infrastructure/orchestrator-prompt.ts` |

### Method Signatures
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| `GoogleDrivePort.createFromContent` | `{ title, kind, content: Buffer, contentMime, binding: ChatBinding }` | `Promise<GoogleFile>` | Создание с конвертацией на общем диске (HTML для документа, офисный файл при импорте) |
| `GoogleDrivePort.createEmpty` | `{ title, kind, binding }` | `Promise<GoogleFile>` | Пустая таблица или презентация |
| `GoogleDrivePort.copyTemplate` | `{ template: DocumentTemplate, title, binding }` | `Promise<GoogleFile>` | Копия шаблона в папку общего диска |
| `GoogleDrivePort.replaceContent` | `{ id: RemoteFileId, content: Buffer, contentMime }` | `Promise<GoogleFile>` | Перезапись документа тем же `fileId` |
| `GoogleDrivePort.get` | `id: RemoteFileId` | `Promise<GoogleFile>` | Снимок с `version`, `appProperties`, `webViewLink` |
| `GoogleDrivePort.listBound` | `threadId` | `Promise<GoogleFile[]>` | Файлы чата по `appProperties` |
| `GoogleDrivePort.export` | `{ id, format: ExportFormat, sheetGid? }` | `Promise<Buffer>` | Экспорт в офисный формат или PDF |
| `GoogleDrivePort.grantWriter` | `{ id, email }` | `Promise<void>` | Право редактора без письма; существующее право — не ошибка |
| `GoogleDrivePort.uploadTemporaryImage` / `deleteFile` | `{ name, content, mime }` / `id` | `Promise<{ id, url }>` / `Promise<void>` | Временный файл изображения для вставки в слайд |
| `GoogleDocsPort.replaceAll` | `{ id, replacements: TextReplacement[] }` | `Promise<{ occurrences: number }>` | Замены текста и маркеров |
| `GoogleDocsPort.readText` | `{ id, offset, limit }` | `Promise<{ text, nextOffset? }>` | Текст документа (экспорт markdown) |
| `GoogleSheetsPort.apply` | `{ id, operations: SpreadsheetOperation[] }` | `Promise<void>` | Один `batchUpdate` + `values.batchUpdate` |
| `GoogleSheetsPort.readRange` / `readAllValues` | `{ id, range }` / `id` | `Promise<{ rows, nextRange? }>` / `Promise<SheetValues[]>` | Чтение для агента / для проверки формул |
| `GoogleSlidesPort.apply` | `{ id, operations: SlideOperation[], images: Map<name, url> }` | `Promise<{ changedSlideIds: string[] }>` | Операции со слайдами |
| `GoogleSlidesPort.read` | `id` | `Promise<SlideSummary[]>` | Номер, `objectId`, макет, текст, наличие изображений/диаграмм |
| `GoogleSlidesPort.thumbnail` | `{ id, slideObjectId }` | `Promise<Buffer>` | PNG `LARGE` |
| `PageRasterizerPort.render` | `{ pdf: Buffer, pages: number[], maxSidePx }` | `Promise<RenderedPage[]>` | PNG + текст страницы |
| `PageRasterizerPort.pageCount` | `pdf: Buffer` | `Promise<number>` | Число страниц |
| `DocumentReviewPort.review` | `{ kind, images: { page, png }[] }` | `Promise<{ status, issues: DocumentIssue[] }>` | Оценка по чек-листу |
| `EmployeeEmailPort.findEmail` | `userId` | `Promise<string \| null>` | Почта сотрудника |
| `DeterministicChecks.run` | `{ kind, sheets?, slides?, pages?, text }` | `DocumentIssue[]` | Детерминированные дефекты |
| `VerificationLedger.recordCheck` | `{ fileId, version, report }` | `void` | Учёт проверки; `VerificationRoundsExhaustedError` сверх лимита |
| `VerificationLedger.assertDeliverable` | `{ fileId, currentVersion }` | `VerificationEntry` | Шлюз выдачи |
| `GoogleFilesUseCases.list` / `importAttachment` / `templates` | `ctx` / `(ctx, fileId)` / `kind?` | `GoogleFile[]` / `GoogleFile` / `DocumentTemplate[]` | Файлы чата, импорт вложения, шаблоны |
| `GoogleDocsUseCases.create` | `(ctx, { title, html?, templateKey?, replacements? })` | `Promise<GoogleFile>` | Документ из HTML или шаблона |
| `GoogleDocsUseCases.rewrite` / `replace` / `read` | `(ctx, id, html)` / `(ctx, id, replacements)` / `(ctx, id, offset)` | `GoogleFile` / `{ occurrences }` / `{ text, nextOffset? }` | Правки и чтение с проверкой привязки |
| `GoogleSheetsUseCases.create` / `apply` / `read` | `(ctx, { title, templateKey?, operations })` / `(ctx, id, operations)` / `(ctx, id, range)` | `GoogleFile` / `void` / `{ rows, nextRange? }` | Таблицы |
| `GoogleSlidesUseCases.create` / `apply` / `read` | `(ctx, { title, templateKey?, slides })` / `(ctx, id, operations)` / `(ctx, id)` | `GoogleFile` / `{ changedSlideNumbers }` / `SlideSummary[]` | Презентации |
| `VerifyGoogleFileUseCase.execute` | `(ctx, fileId)` | `Promise<VerificationReport>` | Проверка текущей версии файла |
| `DeliverGoogleFileUseCase.execute` | `(ctx, { fileId, formats?, link })` | `Promise<{ webViewLink \| null, published: string[], remainingIssues, visualSkipped, linkUnavailableReason \| null }>` | Выдача |

---

## Frontend — UI Model

Страниц, фич и хуков нет. Единственная правка — константа `ACCEPTED_FILE_TYPES` в `ui-kit/src/chat/attachments/use-composer-attachments.ts` (+ `.pptx`). Ссылка выводится существующим `MarkdownText` (открывается во внешнем браузере), экспорт — существующим отображением файлов ответа.

### Pages
| Page | Route | Структура | Назначение |
|---|---|---|---|
| — | — | — | новых страниц нет |

### Features
| Feature | Статус | Публичный API | model/ | Назначение |
|---|---|---|---|---|
| chat attachments (ui-kit) | existing | `ACCEPTED_FILE_TYPES` | `use-composer-attachments.ts` | разрешить прикрепление pptx |

### UI-компоненты
| Component | Расположение | Props | Назначение |
|---|---|---|---|
| — | — | — | новых нет |

### Hooks (model)
| Hook | Расположение | Тип | Возвращает |
|---|---|---|---|
| — | — | — | новых нет |

### Паттерны, которые нужно учесть при проектировании
- [ ] Публичный API фичи только через `index.ts` — неприменимо
- [ ] Query options factory — неприменимо
- [ ] `ApiError` — неприменимо
- [ ] `mediator/` — неприменимо
- [ ] Именованные слоты — неприменимо
- [ ] `isInitialLoad` / `isRefreshing` — неприменимо
- [ ] Новые общие компоненты в UI Kit — неприменимо

---

## Diagrams

### 1. Domain Entity Interaction
`GoogleFile` 1—0..1 `ChatBinding` (из `appProperties`), имеет `RemoteFileId` и `GoogleFileKind`. `DocumentTemplate` → `RemoteFileId`, собраны в `TemplateCatalog`. `SlideSpec`/`SlideOperation` содержат `SlideElement` с `NormalizedSlideBox`. `VerificationLedger` (на запуск) 1—* `VerificationEntry` (ключ — `fileId`), каждая хранит последний `VerificationReport` 1—* `DocumentIssue`; `PageSelection` определяет `reviewedPages` отчёта.
Miro link: `не создана — Miro не подключён в сессии, диаграммы описаны текстом`

### 2. External Modules Interaction
Оркестратор `assistant` → (fork) capability `files` → инструменты Google → use case'ы `agent-files`. Синхронные исходящие вызовы: Google Drive/Docs/Sheets/Slides API (HTTPS, JWT сервисного аккаунта, общий диск), OpenRouter (модель оценки), `files` (`UserFilesPort`: чтение вложения при импорте, `StoreGeneratedFileUseCase` при публикации), `auth` (`GetEmployeeUseCase` → почта). Результат: `ctx.attachments` → событие `CUSTOM file-attached` клиенту; ссылка — текстом ответа специалиста → оркестратор → поток AG-UI → `MarkdownText` в CC/manager-helper. Асинхронных взаимодействий нет.
Miro link: `не создана — Miro не подключён в сессии, диаграммы описаны текстом`

### 3. Layer Interaction — от инструмента до ответа
Создание: `gslides_create` (zod) → `GoogleSlidesUseCases.create` → `TemplateCatalog.find` → `GoogleDrivePort.copyTemplate` (или `createEmpty`) с `ChatBinding` → загрузка изображений из рабочей папки → `GoogleSlidesPort.apply` → `GoogleFile` → текст «создано, N слайдов, проверь перед выдачей».
Проверка: `gfile_verify` → `VerifyGoogleFileUseCase` → `GoogleDrivePort.get` + `assertBoundTo` → изображения (Slides: `thumbnail` по `PageSelection`; Docs/Sheets: `export pdf` → `PageRasterizerPort.render`) → `SharpImageResizer` → `DeterministicChecks.run` + `DocumentReviewPort.review` (ошибка → `visual_skipped`) → `VerificationLedger.recordCheck` → `VerificationReport.toText()`.
Выдача: `gfile_deliver` → `DeliverGoogleFileUseCase` → `GoogleDrivePort.get` → `VerificationLedger.assertDeliverable` (иначе ошибка текстом) → `EmployeeEmailPort.findEmail` → `grantWriter` (ошибка → `linkUnavailableReason`) → `export` → запись в рабочую папку → `PublishFileUseCase` → результат со ссылкой.
Ошибки Google на любом шаге: `withGoogleRetry` → доменная ошибка → текст агенту, запуск продолжается.
Miro link: `не создана — Miro не подключён в сессии, диаграммы описаны текстом`

---

## Confirmation Checklist
- [x] Названия entity/aggregate/VO согласованы
- [x] Названия и сигнатуры ключевых методов сервисов согласованы
- [x] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы
- [x] Диаграммы взаимодействия отражают ожидаемую реализацию
- [x] Пользователь подтвердил переход к tasks.md
