# Architecture: office-documents-libreoffice

## Scope

Backend, модуль `agent-files`: удаление Google-слоя; новый специалист по презентациям (сетка, элементы, подгонка текста, тема, чтение и точечная правка pptx); точечная правка docx; проверка xlsx, docx, pptx перед публикацией через LibreOffice и модель оценки. Модуль `assistant` — подключение специалиста в профиль «приложение» и правила оркестратора. `backend/Dockerfile` (LibreOffice и шрифты), `auth` (откат экспорта `GetEmployeeUseCase`). Фронтенд не меняется: прикрепление pptx в ui-kit уже сделано в ветке.

Пути ниже — относительно `backend/src/modules/agent-files/`, если не указано иное.

---

## Backend — Domain Model

### Entities
| Name | Status (new/existing) | Aggregate root? | Ключевые поля | Назначение |
|---|---|---|---|---|
| `VerificationLedger` | existing (ветка), меняется | да | `entries: Map<fileName, VerificationEntry>`, `importedHashes: Map<fileName, ContentHash>`, `maxRounds` | Журнал проверок запуска: шлюз публикации, счётчик кругов, перенос при переименовании; общий для специалистов запуска. `domain/verification/verification-ledger.ts` |
| `VerificationEntry` | existing (ветка), меняется | нет | `fileName`, `verifiedHash`, `rounds`, `lastReport`, `pageTexts` | Запись журнала по файлу рабочей папки. Там же |
| `PresentationPlan` | new | да | `slides: PlannedSlide[]` (≤ 100) | Проверенный план презентации: области элементов на сетке без пересечений, текст подогнан, размеры шрифтов вычислены. `domain/presentation/presentation-plan.ts` |
| `PlannedSlide` | new | нет | `number`, `elements: PlacedElement[]`, `notes?` | Слайд плана. Там же |

### Aggregates
| Aggregate | Root entity | Входит в состав (entities/VO) | Инварианты, которые защищает |
|---|---|---|---|
| Журнал проверок запуска | `VerificationLedger` | `VerificationEntry`, `ContentHash`, `VerificationReport` | Публикуется только проверенный хэш или неизменённое вложение; проверок файла не больше `maxRounds`; после исчерпания правка файла запрещена; переименование переносит запись |
| План презентации | `PresentationPlan` | `PlannedSlide`, `SlideElement`, `GridArea`, `PlacedElement`, `PresentationTheme` | Области внутри сетки 12×6 и не пересекаются; каждый текст помещается в область при размере шрифта из диапазона темы; изображения ссылаются на файлы рабочей папки; цвета и шрифты только из темы |

### Value Objects
| Name | Поля | Почему VO (immutable/self-validating) |
|---|---|---|
| `OfficeFileKind` (new) | `'spreadsheet' \| 'document' \| 'presentation'`, `fromFileName(name)` | Вид файла по расширению; заменяет `GoogleFileKind`. `domain/verification/office-file-kind.ts` |
| `ContentHash` (new) | `value` (SHA-256 hex) | Версия содержимого файла. `domain/verification/content-hash.ts` |
| `GridArea` (new) | `col`, `row`, `colSpan`, `rowSpan` (с 1) | Границы сетки, `intersects`, `toBox(slideGeometry)` в дюймах. `domain/presentation/grid-area.ts` |
| `SlideElement` (new) | объединение: `heading`, `text`, `list` (`ordered`), `table` (`header`, `rows`), `chart` (`type: bar\|line\|pie`, `categories`, `series[]`), `metric` (`value`, `label`), `image` (`fileName`, `caption?`); у каждого `area?: GridArea` | Самопроверка содержимого: лимиты длины, размеры таблицы, ряды диаграммы одной длины, имя файла через `WorkspaceFileName`. `domain/presentation/slide-element.ts` |
| `SlideTemplate` (new) | `'title' \| 'content' \| 'table' \| 'image' \| 'section' \| 'two-columns' \| 'comparison' \| 'metrics' \| 'chart'` и функция областей | Готовые наборы областей для элементов без `area`. `domain/presentation/slide-template.ts` |
| `PresentationTheme` (new) | `fontFace`, цвета `text`, `background`, `accent`, `palette[]`, диапазоны размеров шрифта по видам элементов | Тема из настроек, проверка значений. `domain/presentation/presentation-theme.ts` |
| `PlacedElement` (new) | `element`, `box` (дюймы), `fontSizePt`, `columnWidths?` | Результат раскладки и подгонки. `domain/presentation/presentation-plan.ts` |
| `PresentationText` (new) | `slides: { number, shapes: { id, kind, paragraphs, editable }[], tables, notes, skippedImages }[]`, `nextSlide?` | Чтение pptx с идентификаторами и лимитом объёма. `domain/presentation/presentation-text.ts` |
| `PptxEditOperation` (new) | объединение: `set_shape_text`, `set_table_cell`, `replace_text`, `delete_slide`, `duplicate_slide`, `move_slide` | Проверка аргументов операции правки. `domain/presentation/pptx-edit-operation.ts` |
| `DocxEditOperation` (new) | объединение: `set_paragraph_text`, `set_table_cell`, `replace_text`, `delete_paragraph`, `insert_paragraph_after` | Проверка аргументов операции правки. `domain/docx-edit-operation.ts` |
| `EditOutcome` (new) | `applied`, `replacements`, `warnings[]` (смешанное оформление) | Итог правки для агента. `domain/edit-outcome.ts` |
| `RenderedDocument` (new) | `pdf`, `recalculatedXlsx?` | Результат конвертации; живёт только внутри проверки. `domain/ports/document-renderer.port.ts` |
| `DocReadResult` | existing, меняется | Блоки docx получают идентификаторы абзацев и таблиц и признак `editable`. `domain/ports/word-document.port.ts`, `domain/doc-block.ts` |
| `VerificationReport`, `DocumentIssue`, `PageSelection` | existing (ветка) | `kind` переходит на `OfficeFileKind`; выбор изменённых страниц по тексту |

### Services
| Service | Слой (application/domain/infrastructure) | Ответственность |
|---|---|---|
| `DeterministicChecks` | domain (existing, ветка, меняется) | Ошибки формул по пересчитанной копии, маркеры `{{...}}`, пустые страницы и слайды. `domain/verification/deterministic-checks.ts` |
| `PresentationPlanner` | domain (new) | `SlideElement[]` + шаблон → области сетки, проверка пересечений и границ, подгонка текста через `TextFitter`, итог — `PresentationPlan`. `domain/presentation/presentation-planner.ts` |
| `TextFitter` | domain (new) | Перенос по словам и подбор размера шрифта по ширинам от `TextMeasurePort`, запас 5%; подгонка таблицы целиком. `domain/presentation/text-fitter.ts` |
| `TextMeasurePort` | domain port (new) | `width(text, fontSizePt) → дюймы`. `domain/ports/text-measure.port.ts` |
| `PresentationPort` | domain port (new) | `create(plan, theme, images) → Buffer`, `read(buffer, fromSlide, maxChars) → PresentationText`, `edit(buffer, operations) → { buffer, outcome }`. `domain/ports/presentation.port.ts` |
| `WordDocumentPort` | domain port (existing, меняется) | + `edit(buffer, operations) → { buffer, outcome }`; `read` с идентификаторами. `domain/ports/word-document.port.ts` |
| `DocumentRendererPort` | domain port (new) | `render({ file, fileName, kind, workDir }) → RenderedDocument`; ошибки `RenderUnavailableError`, `RenderTimeoutError`. `domain/ports/document-renderer.port.ts` |
| `PresentationUseCases` | application (new) | `create`, `read`, `edit`: валидация, изображения из рабочей папки, `assertEditable`, запись через порт. `application/presentation.use-cases.ts` |
| `DocxUseCases` | application (existing, меняется) | + `edit` с `assertEditable`. `application/docx.use-cases.ts` |
| `VerifyOfficeFileUseCase` | application (new, замена `VerifyGoogleFileUseCase`) | Хэш, рендер, анализ страниц, детерминированные проверки, выбор страниц, оценка моделью, запись в журнал, текст отчёта. `application/verify-office-file.use-case.ts` |
| `VerificationLedgers` | application (existing, ветка, переносится) | Журнал на запуск (`ctx`). `application/verification-ledgers.ts` |
| `PublishFileUseCase` | application (existing, меняется) | `assertPublishable` для xlsx/docx/pptx. `application/publish-file.use-case.ts` |
| `ImportFileUseCase` | application (existing, меняется) | `recordImport` хэша вложения. `application/import-file.use-case.ts` |
| `WorkspaceFilesUseCases`, `XlsxUseCases` | application (existing, меняются) | `assertEditable` перед записью; `rename`/`delete` ведут журнал |
| `Presentation` (адаптер) | infrastructure (new) | Создание через `pptxgenjs` (тексты, таблицы, `addChart`, изображения base64); чтение и правка через `jszip` + `@xmldom/xmldom`. `infrastructure/presentation/presentation.ts`, `infrastructure/presentation/pptx-reader.ts`, `infrastructure/presentation/pptx-editor.ts` |
| `DocxWordDocument` (адаптер) | infrastructure (existing, меняется) | `read` с идентификаторами; `edit` через `jszip` + `@xmldom/xmldom`. `infrastructure/docx-word-document.ts`, `infrastructure/docx-editor.ts` |
| `OoxmlDom` | infrastructure (new) | Разбор и сериализация частей OOXML (`DOMParser`, `XMLSerializer`, `ParseError` → «файл повреждён»), пространства имён `w`, `a`, `p`, `r`. `infrastructure/ooxml-dom.ts` |
| `TextMeasure` (адаптер) | infrastructure (new) | `@napi-rs/canvas` `measureText` со шрифтом Liberation Sans из `assets/fonts/`. `infrastructure/presentation/text-measure.ts` |
| `DocumentRenderer` (адаптер) | infrastructure (new) | `soffice --headless --convert-to`, профиль из заготовки, семафор, таймаут с `SIGKILL` группы, очистка. `infrastructure/libreoffice/document-renderer.ts`, `infrastructure/libreoffice/registrymodifications.xcu` |
| `RenderSemaphore` | infrastructure (new) | Слоты конвертации с ожиданием до дедлайна. `infrastructure/libreoffice/render-semaphore.ts` |
| `createFileTools` | interface (existing, меняется) | + `docx_edit`, `pptx_read`, `file_verify`; `publish_file` с ошибкой шлюза и замечаниями. `interface/agent/file-tools.ts` |
| `createPresentationTools` | interface (new) | `pptx_create`, `pptx_read`, `pptx_edit`, `file_verify`, `publish_file`, `list_workspace`, `import_file`, `xlsx_read`, `docx_read` (общие фабрики из `file-tools.ts`). `interface/agent/presentation-tools.ts` |
| `PresentationsAgentCapability` | interface (new) | `name='presentations'`, `mode='fork'`, модель `PRESENTATIONS_AGENT_CONFIG.model`. `interface/agent/presentations-agent.capability.ts` |
| `buildPresentationsAgentPrompt` | interface (new) | План слайдов, сетка и шаблоны, правила хорошего слайда, уточнение недостающих данных, точечная правка, порядок проверки и публикации. `interface/agent/presentations-agent-prompt.ts` |
| `buildFilesAgentPrompt` | interface (existing, меняется) | Порядок проверки, `docx_edit`, презентации — не его зона; без Google. `interface/agent/files-agent-prompt.ts` |
| `AgentFilesModule`, `resolveAgentFilesSettings` | module/config (existing, меняются) | Провайдеры портов, экспорт `PRESENTATIONS_AGENT_CAPABILITY`; настройки `render*`, `review*`, `presentationTheme`, модель специалиста; env `LIBREOFFICE_PATH` |
| `PRESENTATIONS_AGENT_CAPABILITY` | shared (new) | Токен. `backend/src/shared/agent-capability/agent-capability-tokens.ts` |
| `AgentProfileFactory`, промпт оркестратора | `assistant` (existing, меняются) | Специалист `presentations` в профиле «приложение», маршрутизация презентаций и правки документов. `backend/src/modules/assistant/infrastructure/agent-profile-factory.ts`, `backend/src/modules/assistant/assistant.module.ts`, `backend/src/modules/assistant/infrastructure/orchestrator-prompt.ts` |

### Method Signatures (ключевые, по каждому сервису)
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| `VerificationLedger.recordCheck` | `{ fileName, hash, report, pageTexts }` | `void` | Новая проверка; `VerificationRoundsExhaustedError` сверх лимита |
| `VerificationLedger.recordImport` | `{ fileName, hash }` | `void` | Хэш вложения, скопированного без изменений |
| `VerificationLedger.assertPublishable` | `{ fileName, hash }` | `VerificationReport \| null` | Отчёт или `null` для неизменённого вложения; `DocumentVerificationRequiredError` |
| `VerificationLedger.assertEditable` | `fileName` | `void` | Запрет правки после исчерпания кругов |
| `VerificationLedger.rename` / `forget` / `previousPageTexts` | `from, to` / `fileName` / `fileName` | `void` / `void` / `string[] \| null` | Ведение журнала |
| `PresentationPlanner.plan` | `{ slides: { template?, elements: SlideElement[], notes? }[], theme, imageSizes: Map<string, { widthPx, heightPx }> }` | `PresentationPlan` | Раскладка и подгонка; `PresentationLayoutError` с номерами слайда и элемента |
| `TextFitter.fit` | `{ paragraphs: string[], box, range: { minPt, maxPt } }` | `{ fontSizePt } \| { overflow: true }` | Подбор размера шрифта |
| `TextFitter.fitTable` | `{ header, rows, box, range }` | `{ fontSizePt, columnWidths } \| { overflow: true }` | Подгонка таблицы целиком |
| `PresentationUseCases.create` | `ctx, { name, slides }` | `Promise<{ name, slides, sizeBytes }>` | Сборка pptx в рабочей папке |
| `PresentationUseCases.read` | `ctx, { name, fromSlide? }` | `Promise<PresentationText>` | Текст с идентификаторами |
| `PresentationUseCases.edit` | `ctx, { name, operations: PptxEditOperation[] }` | `Promise<EditOutcome>` | Атомарная правка на месте |
| `DocxUseCases.edit` | `ctx, { name, operations: DocxEditOperation[] }` | `Promise<EditOutcome>` | Атомарная правка на месте |
| `VerifyOfficeFileUseCase.execute` | `ctx, fileName` | `Promise<string>` | Текст отчёта для агента |
| `DocumentRendererPort.render` | `{ file, fileName, kind, workDir }` | `Promise<RenderedDocument>` | PDF и для xlsx пересчитанная копия |
| `PresentationPort.create` | `{ plan, theme, images: Map<string, { mediaType, data }> }` | `Promise<Buffer>` | pptx 16:9 |
| `PresentationPort.read` | `{ file, fromSlide, maxChars }` | `Promise<PresentationText>` | Разбор XML слайдов |
| `PresentationPort.edit` / `WordDocumentPort.edit` | `{ file, operations }` | `Promise<{ file: Buffer, outcome: EditOutcome }>` | Правка OOXML; `EditOperationError` с номером операции |
| `TextMeasurePort.width` | `text, fontSizePt` | `number` (дюймы) | Ширина строки шрифтом темы |
| `RenderSemaphore.acquire` | `deadlineAt` | `Promise<() => void>` | Слот или `RenderTimeoutError` |
| `DeterministicChecks.run` | `{ kind, pages: PageAnalysis[], cells? }` | `DocumentIssue[]` | Дефекты по всему файлу |

---

## Frontend — UI Model

Изменений нет. Прикрепление pptx в `ui-kit` (`use-composer-attachments.ts`) сделано веткой и остаётся; файлы ответа показываются существующим компонентом вложений.

### Паттерны, которые нужно учесть при проектировании
Не применимо: фронтенд не меняется.

---

## Diagrams

Miro в этой сессии не авторизован, диаграммы не созданы; согласовано без них по текстовым описаниям.

### 1. Domain Entity Interaction
`VerificationLedger` 1→* `VerificationEntry` → `ContentHash`, `VerificationReport` → `DocumentIssue`*. `PresentationPlan` 1→* `PlannedSlide` 1→* `PlacedElement` → `SlideElement` + `GridArea`; `PresentationPlanner` строит план по `SlideTemplate`, `PresentationTheme` и `TextFitter` (→ `TextMeasurePort`).
Miro link: `не создана`

### 2. External Modules Interaction
`assistant` (оркестратор) → `FilesAgentCapability` и `PresentationsAgentCapability` (оба `fork`, общий `AgentRunContext`: рабочая папка и журнал проверок) → `files` (`UserFilesPort`: открыть вложение, сохранить документ) синхронно; `DocumentRenderer` → процесс `soffice` (дочерний, синхронно с таймаутом); `DocumentReview` и модели специалистов → OpenRouter (HTTP).
Miro link: `не создана`

### 3. Layer Interaction — от Controller до Response
`pptx_create` (interface) → `PresentationUseCases.create` → `WorkspaceStoragePort` (изображения) → `PresentationPlanner.plan` (domain, `TextFitter` → `TextMeasurePort`) → `PresentationPort.create` → запись в рабочую папку. `file_verify` → `VerifyOfficeFileUseCase` → `DocumentRendererPort` → `PageRasterizerPort.analyze` → `DeterministicChecks` → `PageSelection` → `PageRasterizerPort.render` → `ImageResizerPort` → `DocumentReviewPort` → `VerificationLedger.recordCheck` → текст отчёта. `publish_file` → `PublishFileUseCase` → `VerificationLedger.assertPublishable` → `UserFilesPort.saveDocument` → `ctx.attachments`. Ошибки раскладки и правки — текстом агенту; ошибки рендера и модели — статус «визуальная оценка не выполнена».
Miro link: `не создана`

---

## Confirmation Checklist
- [x] Названия entity/aggregate/VO согласованы
- [x] Названия и сигнатуры ключевых методов сервисов согласованы
- [x] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы
- [x] Диаграммы взаимодействия отражают ожидаемую реализацию
- [x] Пользователь подтвердил переход к tasks.md
