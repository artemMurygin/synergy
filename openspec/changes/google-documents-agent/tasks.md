## 1. files и auth: pptx в белом списке, экспорт `GetEmployeeUseCase`
> track: backend
> depends: —
> specs: file-storage → «Допустимые типы файлов»; agent-google-documents → «Доступ сотрудника к Google-файлу»
> arch: Services/MediaTypeDetector, ALLOWED_MEDIA_TYPES; Services/AuthEmployeeEmailAdapter
> files: backend/src/modules/files/domain/media-type.ts, backend/src/modules/files/domain/media-type.spec.ts, backend/src/modules/files/infrastructure/media-type-detector.ts, backend/src/modules/files/infrastructure/media-type-detector.spec.ts, backend/src/modules/auth/auth.module.ts, backend/src/modules/auth/spec/auth.module.spec.ts
> frames: —

- [x] 1.1 TDD: файл pptx (сигнатура OOXML презентации, `file-type` отдаёт `application/vnd.openxmlformats-officedocument.presentationml.presentation`) принимается с видом `document`; исполняемый файл с расширением `.pptx` — 415. Тесты: backend/src/modules/files/domain/media-type.spec.ts, backend/src/modules/files/infrastructure/media-type-detector.spec.ts (фикстура — минимальный pptx, собранный в тесте zip-архивом с `[Content_Types].xml` и `ppt/presentation.xml`). Реализация: files/domain/media-type.ts (`ALLOWED_MEDIA_TYPES`). Готово, когда тесты green и typecheck проходит
- [x] 1.2 TDD: `AuthModule` экспортирует `GetEmployeeUseCase`, и его можно получить из модуля-потребителя. Тесты: backend/src/modules/auth/spec/auth.module.spec.ts (проверка списка `exports` метаданных модуля). Реализация: auth/auth.module.ts. Готово, когда тесты green и typecheck проходит

## 2. agent-files, домен: Google-файл, идентификаторы, привязка к чату, шаблоны
> track: backend
> depends: —
> specs: agent-google-documents → «Создание Google-файлов»; agent-google-documents → «Создание по шаблону»; agent-google-documents → «Правка Google-файлов в рамках чата»; agent-google-documents → «Выдача результата»; agent-google-documents → «Работа без Google»
> arch: Entities/GoogleFile; Value Objects/RemoteFileId; Value Objects/GoogleFileKind; Value Objects/ExportFormat; Value Objects/ChatBinding; Value Objects/DocumentTemplate; Value Objects/TemplateCatalog; Value Objects/DocHtml; Value Objects/TextReplacement
> files: backend/src/modules/agent-files/domain/google/{google-file,remote-file-id,google-file-kind,chat-binding,document-template,doc-html,text-replacement}.ts, backend/src/modules/agent-files/domain/errors.ts, backend/src/modules/agent-files/spec/domain/google/**
> frames: —

- [x] 2.1 TDD: `RemoteFileId` принимает только `[A-Za-z0-9_-]`, длина 1..200, иначе `InvalidRemoteFileIdError`. `GoogleFileKind` (`document`, `spreadsheet`, `presentation`) отдаёт Google MIME, MIME импорта из docx/xlsx/pptx и допустимые `ExportFormat` (документ — docx/pdf, таблица — xlsx, презентация — pptx/pdf); несовместимый формат — `UnsupportedExportFormatError`; формат по умолчанию — docx/xlsx/pptx. Тесты: backend/src/modules/agent-files/spec/domain/google/remote-file-id.spec.ts, google-file-kind.spec.ts. Реализация: domain/google/remote-file-id.ts, google-file-kind.ts, domain/errors.ts (ошибки Google: `RemoteDocumentError` и наследники из design D10). Готово, когда тесты green и typecheck проходит
- [x] 2.2 TDD: `ChatBinding` переводится в `appProperties` (`synergyThreadId`, `synergyUserId`, `synergyKind`) и обратно; неполные свойства дают `null`. `GoogleFile.assertBoundTo(threadId)` бросает `ForeignRemoteDocumentError` для чужого или непривязанного файла. Тесты: spec/domain/google/chat-binding.spec.ts, google-file.spec.ts. Реализация: domain/google/chat-binding.ts, google-file.ts. Готово, когда тесты green
- [x] 2.3 TDD: `DocumentTemplate` проверяет `key` (`[a-z0-9-]`), непустые `title` и `purpose`; `TemplateCatalog` отклоняет повтор `key`, `find(key, kind)` бросает `UnknownTemplateError` при отсутствии или несовпадении вида, `list(kind?)` фильтрует. `DocHtml`: непустой, до 1 МБ, `<img>` только с `data:` URI, иначе `InvalidRemoteSpecError`. `TextReplacement`: `find` 1..500 символов. Тесты: spec/domain/google/document-template.spec.ts, doc-html.spec.ts, text-replacement.spec.ts. Реализация: domain/google/document-template.ts, doc-html.ts, text-replacement.ts. Готово, когда тесты green

## 3. agent-files, домен: операции таблиц и слайдов
> track: backend
> depends: 2
> specs: agent-google-documents → «Создание Google-файлов»; agent-google-documents → «Правка Google-файлов в рамках чата»
> arch: Value Objects/SpreadsheetOperation; Value Objects/SlideSpec; Value Objects/SlideOperation; Value Objects/SlideElement; Value Objects/NormalizedSlideBox
> files: backend/src/modules/agent-files/domain/google/{spreadsheet-operations,slide-operations,normalized-slide-box}.ts, backend/src/modules/agent-files/spec/domain/google/**
> frames: —

- [x] 3.1 TDD: `SpreadsheetOperation` (union `writeRange`, `formatRange`, `conditionalFormat`, `addSheet`, `removeSheet`, `renameSheet`, `freeze`, `columnWidth`, `addChart`) проверяет A1-диапазоны и имена листов; значение, начинающееся с `=`, `+`, `-`, `@`, остаётся текстом, формула — только из поля `formula`; диаграмма требует тип из закрытого набора и диапазоны данных; больше 200 операций на вызов — `InvalidRemoteSpecError`. Тесты: spec/domain/google/spreadsheet-operations.spec.ts. Реализация: domain/google/spreadsheet-operations.ts. Готово, когда тесты green
- [x] 3.2 TDD: `NormalizedSlideBox` принимает координаты `0..1` с `x + width ≤ 1`, `y + height ≤ 1`, ширину и высоту > 0; `toEmu({ width, height })` переводит в EMU с округлением. Тесты: spec/domain/google/normalized-slide-box.spec.ts. Реализация: domain/google/normalized-slide-box.ts. Готово, когда тесты green
- [x] 3.3 TDD: `SlideSpec` — макет из набора `TITLE`, `TITLE_AND_BODY`, `SECTION_HEADER`, `TITLE_AND_TWO_COLUMNS`, `BIG_NUMBER`, `TITLE_ONLY`, `BLANK` или имя макета шаблона (`layout: { templateLayout }`), заголовок до 200 символов, тело до 40 абзацев, `SlideElement` (`textBox`, `image` с `WorkspaceFileName`, `sheetsChart` с `RemoteFileId` и `chartId`) с `NormalizedSlideBox`. `SlideOperation` (`insertSlide`, `replaceSlide`, `deleteSlide`, `moveSlide`, `replaceText`): номера слайдов ≥ 1, до 50 операций на вызов. Тесты: spec/domain/google/slide-operations.spec.ts. Реализация: domain/google/slide-operations.ts. Готово, когда тесты green

## 4. agent-files, домен: проверка и шлюз выдачи
> track: backend
> depends: 2
> specs: agent-document-verification → «Обязательная проверка перед выдачей»; agent-document-verification → «Детерминированные проверки»; agent-document-verification → «Лимит объёма визуальной оценки»; agent-document-verification → «Цикл исправлений с лимитом кругов»; agent-document-verification → «Недоступность средства проверки»
> arch: Entities/VerificationLedger; Entities/VerificationEntry; Aggregates/VerificationLedger; Value Objects/DocumentIssue; Value Objects/VerificationReport; Value Objects/PageSelection; Services/DeterministicChecks
> files: backend/src/modules/agent-files/domain/verification/{document-issue,verification-report,page-selection,deterministic-checks,verification-ledger}.ts, backend/src/modules/agent-files/domain/errors.ts, backend/src/modules/agent-files/spec/domain/verification/**
> frames: —

- [x] 4.1 TDD: `DocumentIssue` и `VerificationReport`: `accepted` без замечаний, `issues` — хотя бы одно, `visual_skipped` — с причиной и детерминированными замечаниями, если они есть; `toText()` перечисляет замечания с листом и ячейкой или номером страницы/слайда, номера оценённых страниц и общее число. `PageSelection.pick(total, changed, limit)` берёт первые страницы, последнюю и изменённые, без повторов, не больше `limit`, по возрастанию. Тесты: spec/domain/verification/verification-report.spec.ts, page-selection.spec.ts. Реализация: domain/verification/document-issue.ts, verification-report.ts, page-selection.ts. Готово, когда тесты green
- [x] 4.2 TDD: `DeterministicChecks.run` находит ошибки формул (`#REF!`, `#DIV/0!`, `#VALUE!`, `#NAME?`, `#N/A`, `#NUM!`, `#ERROR!`) с листом и ячейкой A1, маркеры `{{…}}` с местом, пустые слайды (нет текста, изображений и диаграмм) и пустые страницы (нет текста и флаг «почти однотонная» от растеризатора). Тесты: spec/domain/verification/deterministic-checks.spec.ts. Реализация: domain/verification/deterministic-checks.ts. Готово, когда тесты green
- [x] 4.3 TDD: `VerificationLedger`: `recordCheck` запоминает версию и отчёт, считает круги; сверх `maxRounds` — `VerificationRoundsExhaustedError`; `assertDeliverable(fileId, currentVersion)` бросает `DocumentVerificationRequiredError`, если файл не проверялся или версия изменилась, и возвращает запись с замечаниями, если лимит исчерпан с замечаниями; `visual_skipped` разрешает выдачу. Тесты: spec/domain/verification/verification-ledger.spec.ts. Реализация: domain/verification/verification-ledger.ts, domain/errors.ts. Готово, когда тесты green

## 5. agent-files: порты Google и настройки
> track: backend
> depends: 2, 3, 4
> specs: agent-google-documents → «Работа без Google»; agent-document-verification → «Визуальная оценка страниц и слайдов»; agent-document-verification → «Лимит объёма визуальной оценки»
> arch: Services/GoogleDrivePort; Services/GoogleDocsPort; Services/GoogleSheetsPort; Services/GoogleSlidesPort; Services/PageRasterizerPort; Services/DocumentReviewPort; Services/EmployeeEmailPort; Value Objects/GoogleSettings
> files: backend/src/modules/agent-files/domain/ports/{google-drive,google-docs,google-sheets,google-slides,page-rasterizer,document-review,employee-email}.port.ts, backend/src/modules/agent-files/spec/support/google-doubles.ts, backend/src/modules/agent-files/agent-files.config.ts, backend/src/modules/agent-files/agent-files.config.spec.ts
> frames: —

- [x] 5.1 Порты `GoogleDrivePort`, `GoogleDocsPort`, `GoogleSheetsPort`, `GoogleSlidesPort`, `PageRasterizerPort`, `DocumentReviewPort`, `EmployeeEmailPort` (abstract class, сигнатуры — architecture.md, «Method Signatures») и in-memory двойники в spec/support/google-doubles.ts (Drive-двойник хранит файлы, `appProperties`, растущую `version`, права и экспорт). Без тестов: только контракты и двойники, их поведение проверяют тесты групп 9–10. Готово, когда typecheck проходит
- [x] 5.2 TDD: `resolveAgentFilesSettings` собирает `GoogleSettings`: `enabled` только при заданных `GOOGLE_SERVICE_ACCOUNT_EMAIL`/`GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` и непустом `google.sharedDriveId` профиля; шаблоны из конфига → `TemplateCatalog`; значения по умолчанию `reviewModel` `anthropic/claude-sonnet-5.5` (openrouter), `reviewMaxPages` 12, `reviewMaxRounds` 3, `reviewImageMaxSidePx` 1600, `maxRetries` 3; `sharedDriveId` по умолчанию `null` в обоих профилях. Тесты: backend/src/modules/agent-files/agent-files.config.spec.ts. Реализация: agent-files.config.ts. Готово, когда тесты green и typecheck проходит

## 6. agent-files, инфраструктура: клиенты Google, повторы, Drive
> track: backend
> depends: 5
> specs: agent-google-documents → «Создание Google-файлов»; agent-google-documents → «Импорт вложения в Google-формат»; agent-google-documents → «Доступ сотрудника к Google-файлу»; agent-google-documents → «Работа без Google»
> arch: Services/GoogleApiClients; Services/withGoogleRetry; Services/GoogleDriveAdapter
> files: backend/src/modules/agent-files/infrastructure/google/{google-api-clients,google-retry,google-drive.adapter}.ts, backend/src/modules/agent-files/spec/infrastructure/google/{google-retry,google-drive.adapter}.spec.ts
> frames: —

- [x] 6.1 TDD: `withGoogleRetry` повторяет 429/500/502/503/504 с экспоненциальной задержкой и джиттером до `maxRetries` (часы и сон внедряются), затем бросает `RemoteQuotaExceededError` (429) или `RemoteServiceUnavailableError`; 403/404 сразу дают `RemoteAccessDeniedError`; семафор ограничивает одновременные дорогие чтения (4). `GoogleApiClients` создаёт один JWT-клиент со scopes drive, documents, spreadsheets, presentations. Тесты: spec/infrastructure/google/google-retry.spec.ts. Реализация: infrastructure/google/google-retry.ts, google-api-clients.ts. Готово, когда тесты green
- [x] 6.2 TDD: `GoogleDriveAdapter` создаёт файл с конвертацией (`createFromContent`, `createEmpty`), копирует шаблон (`copyTemplate`) в `folderId ?? sharedDriveId`, пишет `appProperties`, всегда передаёт `supportsAllDrives: true`; `listBound` строит запрос `appProperties has { key='synergyThreadId' and value='…' }` с `corpora: 'drive'`; `replaceContent` вызывает `files.update` с media; `get` читает `version`, `webViewLink`, `appProperties`. Тесты: spec/infrastructure/google/google-drive.adapter.spec.ts (фейковый клиент `drive_v3`, проверка параметров вызовов). Реализация: infrastructure/google/google-drive.adapter.ts. Готово, когда тесты green
- [x] 6.3 TDD: `GoogleDriveAdapter.export` — `files.export` с MIME формата; для таблицы в PDF — GET `https://docs.google.com/spreadsheets/d/{id}/export?format=pdf&gid=…&fitw=true&gridlines=false` с токеном JWT; `grantWriter` — `permissions.create` (`role: writer`, `type: user`, `sendNotificationEmail: false`), ответ «уже есть» не ошибка; `uploadTemporaryImage`/`deleteFile`. Тесты: spec/infrastructure/google/google-drive.adapter.spec.ts. Реализация: infrastructure/google/google-drive.adapter.ts. Готово, когда тесты green

## 7. agent-files, инфраструктура: Docs, Sheets, Slides
> track: backend
> depends: 6
> specs: agent-google-documents → «Создание Google-файлов»; agent-google-documents → «Создание по шаблону»; agent-google-documents → «Правка Google-файлов в рамках чата»
> arch: Services/GoogleDocsAdapter; Services/GoogleSheetsAdapter; Services/GoogleSlidesAdapter
> files: backend/src/modules/agent-files/infrastructure/google/{google-docs,google-sheets,google-slides}.adapter.ts, backend/src/modules/agent-files/spec/infrastructure/google/{google-docs,google-sheets,google-slides}.adapter.spec.ts
> frames: —

- [x] 7.1 TDD: `GoogleDocsAdapter.replaceAll` — один `documents.batchUpdate` с `replaceAllText` на каждую замену, возвращает сумму `occurrencesChanged`; `readText` — экспорт `text/markdown` через Drive с `offset`/`limit` и `nextOffset`. Тесты: spec/infrastructure/google/google-docs.adapter.spec.ts. Реализация: infrastructure/google/google-docs.adapter.ts. Готово, когда тесты green
- [x] 7.2 TDD: `GoogleSheetsAdapter.apply` переводит операции в один `spreadsheets.batchUpdate` (формат, условное форматирование, листы, закрепление, ширина, `addChart`) и `values.batchUpdate` (значения `RAW`, формулы `USER_ENTERED`); `readRange` — `FORMATTED_VALUE` с лимитом ответа и `nextRange`; `readAllValues` — все листы. Тесты: spec/infrastructure/google/google-sheets.adapter.spec.ts. Реализация: infrastructure/google/google-sheets.adapter.ts. Готово, когда тесты green
- [x] 7.3 TDD: `GoogleSlidesAdapter.apply` строит `presentations.batchUpdate`: `createSlide` с `predefinedLayout` или `layoutId` макета шаблона и `placeholderIdMappings`, `insertText` в плейсхолдеры, `createShape`/`createImage`/`createSheetsChart` с размерами из `NormalizedSlideBox.toEmu`, `deleteObject`, `updateSlidesPosition`, `replaceAllText`; возвращает `objectId` изменённых слайдов. `read` отдаёт номер, `objectId`, макет, текст, наличие изображений и диаграмм. `thumbnail` — `pages.getThumbnail` (`LARGE`, PNG) через семафор и загрузку `contentUrl`. Тесты: spec/infrastructure/google/google-slides.adapter.spec.ts. Реализация: infrastructure/google/google-slides.adapter.ts. Готово, когда тесты green

## 8. agent-files, инфраструктура: растеризация PDF, оценка моделью, почта сотрудника
> track: backend
> depends: 1, 5
> specs: agent-document-verification → «Визуальная оценка страниц и слайдов»; agent-document-verification → «Недоступность средства проверки»; agent-google-documents → «Доступ сотрудника к Google-файлу»
> arch: Services/PdfJsPageRasterizer; Services/OpenAiDocumentReview; Services/AuthEmployeeEmailAdapter
> files: backend/package.json, backend/package-lock.json, backend/src/modules/agent-files/infrastructure/{pdfjs-page-rasterizer,openai-document-review,auth-employee-email.adapter}.ts, backend/src/modules/agent-files/spec/infrastructure/{pdfjs-page-rasterizer,openai-document-review,auth-employee-email.adapter}.spec.ts
> frames: —

- [x] 8.1 TDD: `PdfJsPageRasterizer` (зависимости `pdfjs-dist` legacy-сборка и `@napi-rs/canvas`) считает страницы, рендерит выбранные страницы в PNG с длинной стороной ≤ `maxSidePx`, отдаёт текст страницы и флаг «почти однотонная». Тесты: spec/infrastructure/pdfjs-page-rasterizer.spec.ts (PDF из 2 страниц, собранный в тесте через `pdfkit`, вторая пустая). Реализация: infrastructure/pdfjs-page-rasterizer.ts. Готово, когда тесты green и `npm run build` проходит
- [x] 8.2 TDD: `OpenAiDocumentReview.review` отправляет изображения пачками до 6 в модель `reviewModel` с промптом чек-листа (обрезка, наложения, контраст и мелкий шрифт, перегруженность, выравнивание, разрыв таблицы, пустые или сломанные диаграммы и изображения), разбирает структурированный ответ (zod) в статус и `DocumentIssue[]` с номерами страниц; невалидный ответ или ошибка модели — `DocumentReviewUnavailableError`; изображения не логируются. Тесты: spec/infrastructure/openai-document-review.spec.ts (фейковая модель). Реализация: infrastructure/openai-document-review.ts. Готово, когда тесты green
- [x] 8.3 TDD: `AuthEmployeeEmailAdapter.findEmail` возвращает почту из `GetEmployeeUseCase`, `null` при отсутствии почты или `EmployeeNotFoundError`. Тесты: spec/infrastructure/auth-employee-email.adapter.spec.ts. Реализация: infrastructure/auth-employee-email.adapter.ts. Готово, когда тесты green

## 9. agent-files, application: создание и правка Google-файлов
> track: backend
> depends: 5
> specs: agent-google-documents → «Создание Google-файлов»; agent-google-documents → «Создание по шаблону»; agent-google-documents → «Правка Google-файлов в рамках чата»; agent-google-documents → «Импорт вложения в Google-формат»; agent-google-documents → «Безопасность содержимого»
> arch: Services/VerificationLedgers; Services/GoogleFilesUseCases; Services/GoogleDocsUseCases; Services/GoogleSheetsUseCases; Services/GoogleSlidesUseCases
> files: backend/src/modules/agent-files/application/google/{verification-ledgers,google-files.use-cases,google-docs.use-cases,google-sheets.use-cases,google-slides.use-cases}.ts, backend/src/modules/agent-files/spec/application/google/**
> frames: —

- [x] 9.1 TDD: `VerificationLedgers.for(ctx)` отдаёт один `VerificationLedger` на запуск и удаляет его в `ctx.onFinish`. `GoogleFilesUseCases`: `list(ctx)` — только файлы `ctx.threadId`; `importAttachment(ctx, fileId)` читает вложение пользователя через `UserFilesPort` (docx/xlsx/pptx; другой тип — ошибка с перечнем) и создаёт Google-файл с `ChatBinding` из `ctx`; `templates(kind?)`; `load(ctx, id)` проверяет привязку (`ForeignRemoteDocumentError`). Тесты: spec/application/google/google-files.use-cases.spec.ts, verification-ledgers.spec.ts. Реализация: application/google/verification-ledgers.ts, google-files.use-cases.ts. Готово, когда тесты green
- [x] 9.2 TDD: `GoogleDocsUseCases.create` — из `DocHtml` (импорт HTML) или из шаблона (копия + `replaceAll`), привязка из `ctx`, пользователь только из `ctx`; `rewrite` сохраняет `fileId`; `replace`, `read`; чужой файл отклоняется. Тесты: spec/application/google/google-docs.use-cases.spec.ts. Реализация: application/google/google-docs.use-cases.ts. Готово, когда тесты green
- [x] 9.3 TDD: `GoogleSheetsUseCases.create` (пустая таблица или шаблон + операции), `apply`, `read`; чужой файл и не-таблица отклоняются. Тесты: spec/application/google/google-sheets.use-cases.spec.ts. Реализация: application/google/google-sheets.use-cases.ts. Готово, когда тесты green
- [x] 9.4 TDD: `GoogleSlidesUseCases.create` по `SlideSpec[]` (шаблон: копия, слайды по макетам шаблона, исходные слайды шаблона удаляются; без шаблона — предопределённые макеты), изображения из рабочей папки загружаются временными файлами Drive и удаляются после вставки (и при ошибке); `sheetsChart` допускает только таблицу этого чата; `apply` возвращает номера изменённых слайдов; `read`. Тесты: spec/application/google/google-slides.use-cases.spec.ts. Реализация: application/google/google-slides.use-cases.ts. Готово, когда тесты green

## 10. agent-files, application: проверка и выдача
> track: backend
> depends: 5, 9
> specs: agent-document-verification → «Обязательная проверка перед выдачей»; agent-document-verification → «Визуальная оценка страниц и слайдов»; agent-document-verification → «Лимит объёма визуальной оценки»; agent-document-verification → «Цикл исправлений с лимитом кругов»; agent-document-verification → «Недоступность средства проверки»; agent-google-documents → «Выдача результата»; agent-google-documents → «Доступ сотрудника к Google-файлу»
> arch: Services/VerifyGoogleFileUseCase; Services/DeliverGoogleFileUseCase
> files: backend/src/modules/agent-files/application/google/{verify-google-file.use-case,deliver-google-file.use-case}.ts, backend/src/modules/agent-files/application/publish-file.use-case.ts, backend/src/modules/agent-files/spec/application/google/**, backend/src/modules/agent-files/application/publish-file.use-case.spec.ts
> frames: —

- [x] 10.1 TDD: `VerifyGoogleFileUseCase.execute(ctx, fileId)`: презентация — миниатюры слайдов из `PageSelection` (изменённые слайды берутся из последних операций запуска); документ и таблица — экспорт PDF → `PageRasterizerPort`; изображения сжимаются `ImageResizerPort`; `DeterministicChecks` по всему файлу; `DocumentReviewPort` по выбранным страницам; ошибка рендера или модели даёт `visual_skipped`; результат записывается в ledger с текущей `version`; возвращается текст отчёта. Тесты: spec/application/google/verify-google-file.use-case.spec.ts. Реализация: application/google/verify-google-file.use-case.ts. Готово, когда тесты green
- [x] 10.2 TDD: `DeliverGoogleFileUseCase.execute(ctx, { fileId, formats?, link })`: непроверенная или изменённая версия — `DocumentVerificationRequiredError`; права редактора на почту из `EmployeeEmailPort` (почты нет или отказ Google → `linkUnavailableReason`, ссылка не отдаётся); экспорт в запрошенные форматы (по умолчанию docx/xlsx/pptx) в рабочую папку и `PublishFileUseCase`; `link: false` — без прав и ссылки; результат содержит оставшиеся замечания и пометку «внешний вид не проверен». Тесты: spec/application/google/deliver-google-file.use-case.spec.ts. Реализация: application/google/deliver-google-file.use-case.ts. Готово, когда тесты green
- [x] 10.3 TDD: `PublishFileUseCase` публикует `.pptx` с MIME презентации. Тесты: application/publish-file.use-case.spec.ts. Реализация: application/publish-file.use-case.ts. Готово, когда тесты green

## 11. agent-files и assistant: инструменты, промпты, подключение
> track: backend
> depends: 6, 7, 8, 9, 10
> specs: agent-google-documents → «Работа без Google»; agent-google-documents → «Безопасность содержимого»; agent-google-documents → «Выдача результата»; assistant-agent-profiles → «Состав профиля «приложение»»
> arch: Services/createGoogleFileTools; Services/buildFilesAgentPrompt; Services/FilesAgentCapability; Services/orchestrator-prompt
> files: backend/src/modules/agent-files/interface/agent/{google-file-tools,google-file-tools.spec,files-agent-prompt,files-agent-prompt.spec,files-agent.capability,files-agent.capability.spec}.ts, backend/src/modules/agent-files/agent-files.module.ts, backend/src/modules/agent-files/agent-files.module.spec.ts, backend/src/modules/assistant/infrastructure/orchestrator-prompt.ts, backend/src/modules/assistant/infrastructure/*orchestrator-prompt*.spec.ts
> frames: —

- [x] 11.1 TDD: `createGoogleFileTools(deps, ctx)` регистрирует `gfile_list`, `gfile_import`, `gtemplates_list`, `gdoc_create`, `gdoc_read`, `gdoc_rewrite`, `gdoc_replace`, `gsheet_create`, `gsheet_read`, `gsheet_apply`, `gslides_create`, `gslides_read`, `gslides_apply`, `gfile_verify`, `gfile_deliver` со схемами zod `strictObject` (без `userId`/`threadId` в аргументах); доменные ошибки и ошибки Google возвращаются агенту текстом, запуск продолжается; ответы ограничены `tool-response-budget`. Тесты: interface/agent/google-file-tools.spec.ts. Реализация: interface/agent/google-file-tools.ts. Готово, когда тесты green
- [x] 11.2 TDD: `buildFilesAgentPrompt({ visionEnabled, googleEnabled, templates })` при `googleEnabled` добавляет раздел Google (порядок «создай → `gfile_verify` → исправь → `gfile_deliver`», правила вёрстки из design D13, выбор шаблона по `purpose`, перенос ссылки из результата выдачи без изменений, запрет выдавать доступ кому-либо и удалять файлы диска); без Google — ни слова о Google. `FILES_AGENT_DESCRIPTION` упоминает презентации, PDF и Google-файлы. Тесты: interface/agent/files-agent-prompt.spec.ts. Реализация: interface/agent/files-agent-prompt.ts. Готово, когда тесты green
- [x] 11.3 TDD: `FilesAgentCapability` подключает инструменты Google только при `GoogleSettings.enabled`; `AgentFilesModule` собирает адаптеры Google, растеризатор, модель оценки и импортирует `AuthModule` (для `GetEmployeeUseCase`), не создавая клиентов Google при выключенной интеграции. Тесты: interface/agent/files-agent.capability.spec.ts, agent-files.module.spec.ts. Реализация: interface/agent/files-agent.capability.ts, agent-files.module.ts. Готово, когда тесты green и typecheck проходит
- [x] 11.4 TDD: промпт оркестратора направляет специалисту по файлам просьбы о презентациях, PDF, Google-документах, таблицах и презентациях, не утверждает, что не умеет их готовить, и требует передавать ссылки на Google-файлы из ответа специалиста без изменений. Тесты: существующий spec промпта оркестратора в assistant/infrastructure (дополнить). Реализация: assistant/infrastructure/orchestrator-prompt.ts. Готово, когда тесты green

## 12. ui-kit: прикрепление pptx
> track: ui-kit
> depends: —
> specs: file-storage → «Допустимые типы файлов»
> arch: Features/chat attachments (ui-kit)
> files: ui-kit/src/chat/attachments/use-composer-attachments.ts, ui-kit/src/chat/attachments/use-composer-attachments.test.tsx
> frames: —

- [x] 12.1 TDD: `ACCEPTED_FILE_TYPES` содержит `.pptx`, файл `Отчёт.pptx` принимается в поле ввода чата. Тесты: ui-kit/src/chat/attachments/use-composer-attachments.test.tsx. Реализация: ui-kit/src/chat/attachments/use-composer-attachments.ts. Готово, когда тесты green и typecheck проходит

## 13. Интеграционная проверка и документация
> track: integration
> depends: 1, 11, 12
> specs: agent-google-documents → «Создание Google-файлов»; agent-google-documents → «Выдача результата»; agent-document-verification → «Цикл исправлений с лимитом кругов»; agent-google-documents → «Работа без Google»
> arch: Services/FilesAgentCapability; Services/DeliverGoogleFileUseCase; Services/VerifyGoogleFileUseCase
> files: backend/src/modules/agent-files/spec/e2e/google-documents.e2e.spec.ts, backend/src/modules/agent-files/README.md, backend/CLAUDE.md
> frames: —

- [x] 13.1 TDD: сквозной сценарий на двойниках Google, растеризатора и модели оценки: вложение pptx → `gfile_import` → `gslides_apply` → `gfile_verify` (замечание) → исправление → `gfile_verify` (принято) → `gfile_deliver` → в `ctx.attachments` pptx, в результате ссылка, право выдано на почту сотрудника; выдача без проверки отклонена. Тесты: backend/src/modules/agent-files/spec/e2e/google-documents.e2e.spec.ts. Готово, когда тест green
- [x] 13.2 TDD: при выключенном Google (нет `sharedDriveId`) специалист не получает инструментов `g*`, промпт не упоминает Google, существующий сценарий `agent-files.e2e.spec.ts` проходит без изменений. Тесты: spec/e2e/google-documents.e2e.spec.ts. Готово, когда тесты green
- [x] 13.3 Документация: README `agent-files` — инструменты Google, настройки (`google.*`, `review*`), подготовка общего диска и прав сервисного аккаунта, включение API, ограничения (лимит экспорта 10 МБ, квоты); строка о pptx в разделе публикации; краткий раздел в backend/CLAUDE.md о включении и откате (`sharedDriveId: null`). Без тестов: документация. Готово, когда полный `npm run typecheck`, `npm test`, `npm run lint` в backend и `npm test` в ui-kit зелёные

## 14. Code review
> track: review
> depends: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13

- [ ] 14.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`)
- [ ] 14.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная
