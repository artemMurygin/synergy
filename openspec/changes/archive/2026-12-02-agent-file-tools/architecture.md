# Architecture: agent-file-tools

## Scope
Бэкенд: новый модуль `agent-files` (возможность агента «специалист по файлам» с рабочей папкой запуска, инструментами просмотра изображений, xlsx, docx и публикации файла), точечные правки `shared/agent-capability`, `assistant` и конфигурации. Фронтенд не меняется: файлы в ответе агента и карточки вложений уже поддержаны.

Пути ниже даны от `backend/src/modules/agent-files/` (в таблицах — сокращённо `agent-files/`).

---

## Backend — Domain Model

### Entities
| Name | Status | Aggregate root? | Ключевые поля | Назначение |
|---|---|---|---|---|
| `RunWorkspace` | new | да | `id`, `rootPath`, `limits`, список `WorkspaceFileEntry` (имя, размер) | Рабочая папка одного запуска: допускает запись файла, пока укладывается в лимиты; хранит учёт файлов и признак закрытия |
| `WorkspaceFileEntry` | new | нет | `name: WorkspaceFileName`, `sizeBytes` | Файл рабочей папки (запись учёта) |
| `PublishedFileRegistry` | new | нет | карта `name + contentHash → fileId` | Идемпотентность публикации в рамках запуска |
| `AttachmentRef` | existing | нет | `fileId`, `name`, `mediaType`, `kind`, `sizeBytes` | Ссылка на файл ответа (`shared/agent-capability`) |
| `AgentRunContext` | existing | нет | `userId`, `threadId`, `attachments` (+ новое `onFinish`) | Контекст запуска |

### Aggregates
| Aggregate | Root entity | Входит в состав | Инварианты |
|---|---|---|---|
| `RunWorkspace` | `RunWorkspace` | `WorkspaceFileEntry`, `WorkspaceLimits` | число файлов ≤ лимита; суммарный размер ≤ лимита; имена уникальны; после закрытия запись невозможна |

### Value Objects
| Name | Поля | Почему VO |
|---|---|---|
| `WorkspaceFileName` | `value` | Очищенное имя без путей, `..`, ведущей точки, управляющих символов, ≤ 120 символов; `of(raw)` бросает ошибку на пустом результате; `withSuffix(n)` для коллизий |
| `WorkspaceLimits` | `maxFiles`, `maxBytes` | Проверенные положительные числа |
| `CellValue` (union) | текст / число / дата / логическое / формула | Самопроверяемое значение ячейки; значения с `=`,`+`,`-`,`@` как текст, формула только явная |
| `SheetSpec` | `name`, `header`, `rows`, `columnWidths?`, `freezeHeader` | Описание листа с лимитами (имя ≤ 31, не более N строк и столбцов за вызов) |
| `DocBlock` (union) | заголовок (уровень 1–3), абзац (runs: текст, жирный, курсив), список (маркированный/нумерованный), таблица | Структура docx из ввода агента |
| `ChunkRequest` / `Chunk` | `offset`, `length` / `text`, `nextOffset?` | Чтение по частям с признаком продолжения |
| `ImageDescription` | `text` | Результат просмотра: только текст |

### Services
| Service | Слой | Ответственность |
|---|---|---|
| `WorkspaceFactory` | application | Создаёт `RunWorkspace` запуска лениво, регистрирует очистку в `ctx.onFinish` |
| `ViewImageUseCase` | application | Проверка владельца/статуса/вида, ресайз, вызов vision, текст результата |
| `ImportFileUseCase` | application | Копирует вложение пользователя в рабочую папку |
| `WorkspaceFilesUseCases` | application | `list`, `readText`, `writeText`, `delete`, `rename` |
| `XlsxUseCases` | application | `inspect`, `read`, `create`, `write`, `addSheet`, `removeSheet` |
| `DocxUseCases` | application | `read`, `create` |
| `PublishFileUseCase` | application | Сохранение файла из папки как документа пользователя, добавление в `ctx.attachments` |
| `WorkspaceStoragePort` | domain (порт) | Операции с файлами папки (безопасные путь, запись через временный файл + `rename`) |
| `UserFilesPort` | domain (порт) | Найти свой файл, открыть содержимое, сохранить документ |
| `VisionPort` | domain (порт) | Описать изображение (`image`, `question?`) → текст |
| `ImageResizerPort` | domain (порт) | Привести изображение к лимиту стороны |
| `SpreadsheetPort` | domain (порт) | Чтение/запись xlsx в терминах `CellValue`, `SheetSpec` |
| `WordDocumentPort` | domain (порт) | Чтение docx в `DocBlock[]`, создание docx из `DocBlock[]` |
| `DiskWorkspaceStorage` | infrastructure | Реализация порта на `fs` с проверкой `realpath`/`lstat`; подметание старых каталогов при старте |
| `UserFilesAdapter` | infrastructure | `FindOwnedFilesUseCase`, `OpenFileForProcessingUseCase`, `StoreGeneratedFileUseCase` (модуль `files`) |
| `OpenAiVision` | infrastructure | Vision через `createChatModel` (`VISION_MODEL`) |
| `SharpImageResizer` | infrastructure | Ресайз и перекодирование в JPEG |
| `ExcelJsSpreadsheet` | infrastructure | Реализация на `exceljs` |
| `DocxWordDocument` | infrastructure | Создание на `docx`, чтение разбором XML (`jszip`) |
| `FilesAgentCapability` | interface/agent | `AgentCapability` (`mode: 'fork'`), токен `FILES_AGENT_CAPABILITY` |
| `file-tools.ts`, `files-agent-prompt.ts` | interface/agent | Инструменты (zod-схемы, перевод ошибок в текст) и промпт специалиста |

### Method Signatures (ключевые)
| Service.Method | Params | Returns | Описание |
|---|---|---|---|
| `RunWorkspace.reserve` | `name: WorkspaceFileName`, `sizeBytes: number` | `void` / `WorkspaceLimitError` | Проверяет лимиты перед записью |
| `RunWorkspace.close` | — | `void` | Закрывает папку, дальнейшие записи запрещены |
| `WorkspaceFileName.of` | `raw: string` | `WorkspaceFileName` | Очистка и проверка имени |
| `WorkspaceFactory.forRun` | `ctx: AgentRunContext` | `RunWorkspace` | Одна папка на запуск, очистка в `ctx.onFinish` |
| `ViewImageUseCase.execute` | `{ ctx, fileId, question? }` | `ImageDescription` | Просмотр изображения |
| `ImportFileUseCase.execute` | `{ ctx, fileId }` | `WorkspaceFileEntry` | Копирование вложения |
| `XlsxUseCases.read` | `{ ctx, name, sheet, range? }` | `{ rows, nextRange? }` | Чтение диапазона с лимитом ответа |
| `XlsxUseCases.create` | `{ ctx, name, sheets: SheetSpec[] }` | `WorkspaceFileEntry` | Создание xlsx |
| `DocxUseCases.create` | `{ ctx, name, blocks: DocBlock[] }` | `WorkspaceFileEntry` | Создание docx |
| `PublishFileUseCase.execute` | `{ ctx, name }` | `AttachmentRef` | Публикация файла в ответ |
| `AgentRunContext.onFinish` | `fn: () => Promise<void> \| void` | `void` | Реестр завершающих действий запуска (shared) |
| `AgentRunContext.finish` | — | `Promise<void>` | Выполняет все действия, не прерываясь на ошибках одного (вызывает `agent-runner` в `finally`) |

---

## Frontend — UI Model

Не затрагивается: клиентов нет в этом change. Файлы в ответе агента показываются существующими карточками вложений (`FileCard`) по событию `file-attached`.

### Pages
| Page | Route | Структура | Назначение |
|---|---|---|---|
| — | — | — | — |

### Features / UI-компоненты / Hooks
Нет изменений.

### Паттерны фронта
Не применимо.

---

## Файлы и расположение

| Что | Где |
|---|---|
| Домен | `agent-files/domain/` (`run-workspace.ts`, `workspace-file-name.ts`, `workspace-limits.ts`, `cell-value.ts`, `sheet-spec.ts`, `doc-block.ts`, `errors.ts`, `ports/*.ts`) |
| Приложение | `agent-files/application/` (use case'ы выше) |
| Инфраструктура | `agent-files/infrastructure/` (`disk-workspace-storage.ts`, `user-files.adapter.ts`, `openai-vision.ts`, `sharp-image-resizer.ts`, `exceljs-spreadsheet.ts`, `docx-word-document.ts`) |
| Интерфейс агента | `agent-files/interface/agent/` (`files-agent.capability.ts`, `file-tools.ts`, `files-agent-prompt.ts`) |
| Модуль и конфиг | `agent-files/agent-files.module.ts`, `agent-files.config.ts`, `README.md` |
| Shared | `backend/src/shared/agent-capability/agent-capability-tokens.ts` (+ `FILES_AGENT_CAPABILITY`), `agent-run-context.ts` (+ `onFinish`/`finish`) |
| Assistant | `modules/assistant/infrastructure/agent-profile-factory.ts`, `orchestrator-prompt.ts`, `agent-runner.ts`, `assistant.module.ts`, `README.md` |
| Конфиг | `backend/src/shared/config/env.schema.ts`, `backend/.env.example` |

Направление зависимостей: `agent-files` импортирует только `files` (use case'ы, экспортируемые `FilesModule`) и `shared`; `assistant` получает возможность по токену. Правка `FilesModule` не требуется (нужные use case'ы уже экспортируются).

---

## Diagrams
Диаграммы создаются в Miro (требование схемы). Доска и ссылки **ещё не созданы**: Miro-интеграция плагина не авторизована, будут созданы после подтверждения состава (при необходимости — через `claude.ai Miro`).

### 1. Domain Entity Interaction
Состав: `RunWorkspace` → `WorkspaceFileEntry` (`WorkspaceFileName`), `WorkspaceLimits`; `PublishedFileRegistry`; `AgentRunContext` → `RunAttachments` → `AttachmentRef`.
Miro link: `<не создана>`

### 2. External Modules Interaction
`assistant` (оркестратор) → `FilesAgentCapability` (подагент, fork) → use case'ы `agent-files` → порты → `files` (`FindOwnedFiles`, `OpenFileForProcessing`, `StoreGeneratedFile`, синхронно) и vision-модель (OpenAI-совместимый API/OpenRouter, синхронно). События `file.uploaded` модуль `files` публикует сам.
Miro link: `<не создана>`

### 3. Layer Interaction — от запроса до ответа
Пользователь → `POST /agent` → `AgentRunner` (создаёт `ctx`) → оркестратор → специалист по файлам → инструмент (zod) → use case → порт → адаптер (диск / `files` / vision) → результат инструмента (текст или `AttachmentRef` в `ctx.attachments`) → событие `file-attached` → `finally`: `ctx.finish()` удаляет папку.
Miro link: `<не создана>`

---

## Confirmation Checklist
- [x] Названия entity/aggregate/VO согласованы
- [x] Названия и сигнатуры ключевых методов сервисов согласованы
- [x] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы (фронта в change нет)
- [ ] Диаграммы взаимодействия отражают ожидаемую реализацию (Miro-диаграммы не созданы)
- [x] Пользователь подтвердил переход к tasks.md (запуск реализации)
