# Architecture: agent-files-sandbox

## Scope
Только backend, модуль `backend/src/modules/agent-files`, и сборка образа (`backend/Dockerfile`, `backend/docker/**`, `backend/.helm/templates/38-app.yaml`). Модули `assistant`, `files` и фронтенды не меняются.

---

## Backend — Domain Model

### Entities
| Name | Status (new/existing) | Aggregate root? | Ключевые поля | Назначение |
|---|---|---|---|---|
| `RunWorkspace` | existing | да | `limits`, учёт файлов `name → size`, `closed` | Учёт лимитов рабочей папки. Добавляется `reconcile(snapshot)`: пересчёт учёта по фактическому содержимому после скрипта |
| `RecalcRegistry` | new | да | `Map<fileName, { contentHash, report }>` | Последний отчёт пересчёта по каждому файлу запуска. Нужен публикации для предупреждения об ошибках и исключения `not_computed` |

### Aggregates
| Aggregate | Root entity | Входит в состав (entities/VO) | Инварианты, которые защищает |
|---|---|---|---|
| Рабочая папка запуска | `RunWorkspace` | `WorkspaceFileName`, `WorkspaceLimits`, `WorkspaceSnapshot` | Число файлов и суммарный размер не больше лимитов; после `reconcile` учёт совпадает с диском; после `close` операции отклоняются |
| Отчёты пересчёта | `RecalcRegistry` | `RecalcReport` | Отчёт относится к конкретному содержимому (хэш); изменённый после пересчёта файл считается непересчитанным |

### Value Objects
| Name | Поля | Почему VO (immutable/self-validating) |
|---|---|---|
| `ScriptRequest` | `language: 'python' \| 'node'`, `source: { code } \| { file: WorkspaceFileName }`, `timeoutSec` | Проверяет язык, взаимоисключение `code`/`file`, длину кода, `timeoutSec ≤ max` |
| `ScriptResult` | `exitCode`, `output`, `truncatedChars`, `timedOut`, `durationMs`, `changes: { created, modified, removed, rejected }` | Обрезка вывода «начало + конец» внутри фабрики; неизменяемый ответ агенту |
| `SandboxLimits` | `timeoutSec`, `memoryMb`, `cpuSec`, `maxFileBytes`, `outputMaxChars` | Положительные значения, `maxFileBytes ≤ лимит папки` |
| `IsolationMode` | `'strict' \| 'soft'` | Закрытый набор значений |
| `WorkspaceSnapshot` | `entries: { name, size, mtimeMs, kind: 'file' \| 'symlink' \| 'dir' \| 'invalid-name' }[]` | Снимок папки до и после; `diff(other)` даёт созданные, изменённые, удалённые и отклонённые |
| `RecalcReport` | `status: 'success' \| 'errors_found'`, `totalFormulas`, `totalErrors`, `errors: Record<ErrorType, { count, locations[], omitted }>`, `notComputed: { cell, reason }[]` | Лимит адресов на тип; `status` выводится из `totalErrors` |
| `PagePreview` | `page`, `description \| null`, `text` | Ответ просмотра одной страницы, без картинки |
| `PreviewReport` | `pageCount`, `pages: PagePreview[]`, `visionAvailable` | Ответ `file_preview` |
| `ConversionTarget` | `'pdf' \| 'docx' \| 'xlsx'` + допустимые пары источник → цель | Отклоняет недопустимые пары (`xlsx → docx`) |
| `OoxmlProblem` | `kind: 'not-zip' \| 'missing-part' \| 'bad-xml' \| 'uncalculated-formulas'`, `detail` | Причина отказа публикации |

### Services
| Service | Слой (application/domain/infrastructure) | Ответственность |
|---|---|---|
| `ScriptRunnerPort` | domain (порт) | Выполнить скрипт в папке запуска с лимитами и вернуть сырой результат процесса |
| `OfficeEnginePort` | domain (порт) | Конвертация, пересчёт и рендер страниц (LibreOffice + poppler) |
| `OoxmlValidatorPort` | domain (порт) | Структурная проверка пакета xlsx/docx и поиск непересчитанных формул |
| `WorkspaceInspectorPort` | domain (порт) | Снимок папки (`snapshot`), удаление отклонённых записей, служебный exec-каталог (`execDir`, `clearExecDir`) |
| `ExecutionSlots` | domain | Семафор на `maxConcurrent` с таймаутом ожидания, общий для скриптов и LibreOffice |
| `RunScriptUseCase` | application | Слот → снимок → запуск → снимок → `reconcile` → откат при превышении лимитов → `ScriptResult` |
| `RecalcXlsxUseCase` | application | Слот → `OfficeEnginePort.recalc` → `RunWorkspace.resize` → запись в `RecalcRegistry` |
| `PreviewFileUseCase` | application | Слот → `render` → `VisionPort.describe` по страницам (если есть) → `PreviewReport` |
| `ConvertFileUseCase` | application | Слот → `convert` → регистрация нового файла в `RunWorkspace` с проверкой лимитов |
| `PublishFileUseCase` | application, existing | Дополняется: `OoxmlValidatorPort.validate`, проверка непересчитанных формул с учётом `RecalcRegistry`, предупреждение об ошибках формул |
| `ProcessScriptRunner` | infrastructure | `spawn` интерпретатора: strict через `bwrap`, soft через `prlimit` + `nice`, чистый env, убийство группы процессов по таймауту, захват вывода с ограничением |
| `SandboxProbe` | infrastructure | Проверка при старте: есть ли `bwrap` и работает ли `--unshare-all`, есть ли `soffice`, `pdftoppm`, `python3` → `SandboxCapabilities` |
| `LibreOfficeEngine` | infrastructure | `soffice` с одноразовым профилем из шаблона; пересчёт через конвертацию копии и перенос `<v>` в исходный XML; рендер через `pdftoppm` / `pdftotext` / `pdfinfo` |
| `OoxmlPackageValidator` | infrastructure | На базе `zip-guard.ts` и `ooxml-xml.ts`: обязательные части, разбор XML, ячейки `<f>` без `<v>` |
| `DiskWorkspaceInspector` | infrastructure | Реализация `WorkspaceInspectorPort` поверх `<root>/<uuid>` и `<root>/<uuid>.exec` с проверками `realpath` и `lstat` |
| `files-agent-guide.ts` | interface | Блоки промпта по образцу SKILL.md: подходы, требования, подводные камни openpyxl/docx, цикл проверки |
| `file-tools.ts` | interface, existing | Новые инструменты `run_script`, `xlsx_recalc`, `file_preview`, `file_convert`; регистрация по `SandboxCapabilities` и конфигу |

### Method Signatures (ключевые, по каждому сервису)
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| `ScriptRunnerPort.run` | `{ workspaceId, execDir, request: ScriptRequest, limits: SandboxLimits, mode: IsolationMode }` | `Promise<{ exitCode, stdoutStderr, truncatedChars, timedOut, durationMs }>` | Запуск процесса, без учёта лимитов папки |
| `OfficeEnginePort.convert` | `workspaceId, source: WorkspaceFileName, target: ConversionTarget, outName: WorkspaceFileName` | `Promise<void>` | Результат пишется в папку под `outName` |
| `OfficeEnginePort.recalc` | `workspaceId, file: WorkspaceFileName` | `Promise<RecalcReport>` | Значения формул записываются в файл на месте |
| `OfficeEnginePort.render` | `workspaceId, file: WorkspaceFileName, pages: { from, to }` | `Promise<{ pageCount, pages: { page, png: Buffer, text }[] }>` | PNG только в памяти, в папку не пишутся |
| `OoxmlValidatorPort.validate` | `data: Buffer, kind: 'xlsx' \| 'docx', ignoreCells?: string[]` | `OoxmlProblem[]` | Пустой массив — пакет корректен |
| `WorkspaceInspectorPort.snapshot` | `workspaceId` | `Promise<WorkspaceSnapshot>` | Включая симлинки, каталоги и недопустимые имена |
| `WorkspaceInspectorPort.removeEntries` | `workspaceId, names: string[]` | `Promise<void>` | Удаляет без перехода по ссылкам |
| `WorkspaceInspectorPort.execDir` / `clearExecDir` | `workspaceId` | `Promise<string>` / `Promise<void>` | Служебный `HOME`/`TMPDIR` скрипта и LibreOffice |
| `RunWorkspace.reconcile` | `before: WorkspaceSnapshot, after: WorkspaceSnapshot` | `{ changes, overLimit: LimitViolation \| null }` | Обновляет учёт; при превышении возвращает нарушение, откат делает use case |
| `ExecutionSlots.acquire` | `waitMs` | `Promise<Release>`, иначе `ExecutionBusyError` | Общий семафор |
| `RunScriptUseCase.execute` | `ctx: AgentRunContext, request: ScriptRequest` | `Promise<ScriptResult>` | Ошибки домена → текст для агента |
| `RecalcXlsxUseCase.execute` | `ctx, file: WorkspaceFileName` | `Promise<RecalcReport>` | |
| `PreviewFileUseCase.execute` | `ctx, file, pages?: number[], question?: string` | `Promise<PreviewReport>` | Не больше `previewMaxPages` страниц |
| `ConvertFileUseCase.execute` | `ctx, file, target: ConversionTarget` | `Promise<{ name: string, sizeBytes }>` | Имя результата через `RunWorkspace.freeName` |
| `PublishFileUseCase.execute` | existing + — | existing + `warnings: string[]` | Новые отказы `OoxmlProblem` и `uncalculated-formulas` |
| `SandboxProbe.detect` | — | `Promise<SandboxCapabilities { strictAvailable, officeAvailable, pythonAvailable, nodeAvailable }>` | Один раз при старте модуля, результат в лог |
| `buildFilesAgentPrompt` | `{ visionEnabled, sandboxEnabled, officeEnabled }` | `string` | Существует, расширяется флагами |

---

## Frontend — UI Model

Изменений нет: файлы приходят в чат существующим событием `CUSTOM file-attached` и отображаются текущими компонентами вложений.

### Pages
| Page | Route | Структура (ui / +model / +mediator) | Назначение |
|---|---|---|---|
| — | — | — | — |

### Features (переиспользуемые модули с бизнес-логикой)
| Feature | Статус (new/existing) | Публичный API (index.ts) | model/ (хуки, api.ts) | Назначение |
|---|---|---|---|---|
| — | — | — | — | — |

### UI-компоненты (page-local и shared)
| Component | Расположение (features/<f>/ui · components/ui · pages) | Props (основные) | Назначение |
|---|---|---|---|
| — | — | — | — |

### Hooks (model)
| Hook | Расположение | Тип (state-хук / query options factory) | Возвращает |
|---|---|---|---|
| — | — | — | — |

### Паттерны, которые нужно учесть при проектировании
Не применимо: фронтенд не меняется.

---

## Diagrams

### 1. Domain Entity Interaction
`RunWorkspace` (корень) содержит учёт `WorkspaceFileName → size` и принимает `WorkspaceSnapshot` до и после скрипта в `reconcile`. `RecalcRegistry` хранит `RecalcReport` по имени файла и хэшу содержимого. `PublishFileUseCase` читает оба агрегата. `ScriptRequest`, `ScriptResult` и `SandboxLimits` — вход и выход `RunScriptUseCase`.
Miro link: `не создана`

### 2. External Modules Interaction
Направление вызовов синхронное, внутри одного запуска агента:
- `assistant` вызывает `FilesAgentCapability` через `AgentCapability`;
- инструменты вызывают use case'ы;
- use case'ы вызывают порты:
  - `ScriptRunnerPort` → процессы `bwrap` → `python3` / `node`;
  - `OfficeEnginePort` → `soffice` / `pdftoppm` / `pdftotext` / `pdfinfo`;
  - `VisionPort` → OpenRouter (мультимодальная модель);
  - `UserFilesPort` → модуль `files` (только при публикации).

Сеть из скриптов не идёт. Внешний вызов один — к vision-модели, и он идёт из процесса backend, не из скрипта.
Miro link: `не создана`

### 3. Layer Interaction — от Controller до Response
Путь `run_script`:
1. Инструмент (zod) строит `ScriptRequest`.
2. `RunScriptUseCase`:
   - `ExecutionSlots.acquire`;
   - `WorkspaceInspectorPort.snapshot` (до);
   - `ScriptRunnerPort.run`;
   - `snapshot` (после);
   - `RunWorkspace.reconcile`;
   - если `overLimit`, то `removeEntries` для созданных и изменённых и ошибка с лимитом;
   - `removeEntries` для отклонённых (симлинки, каталоги, плохие имена);
   - `clearExecDir`;
   - `release` в `finally`.
3. `ScriptResult` → текст для агента.

Ошибки `ExecutionBusyError`, `ScriptTimeoutError` и `WorkspaceLimitError` превращаются в текст и не прерывают запуск.

Путь `publish_file` для xlsx: чтение файла → `OoxmlValidatorPort.validate(ignoreCells = notComputed из RecalcRegistry)` → при проблемах отказ с текстом → иначе существующая публикация + `warnings` из `RecalcRegistry`.
Miro link: `не создана`

---

## Confirmation Checklist
- [x] Названия entity/aggregate/VO согласованы
- [x] Названия и сигнатуры ключевых методов сервисов согласованы
- [x] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы — фронтенд не меняется
- [x] Диаграммы взаимодействия отражают ожидаемую реализацию (описаны текстом, Miro не создавался)
- [x] Пользователь подтвердил переход к tasks.md
