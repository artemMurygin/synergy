# Architecture: agent-files-brand-style

## Scope
Только backend: модуль `agent-files` (каталог бренда, права скрипта, скилл фирменного стиля, экспорт в PDF и его публикация), каталог `backend/brand/` и сборка образа `backend/werf.yaml`. Клиенты (Control Center, Manager Helper) не меняются: PDF приходит обычной карточкой файла ответа.

---

## Backend — Domain Model

### Entities
| Name | Status (new/existing) | Aggregate root? | Ключевые поля | Назначение |
|---|---|---|---|---|
| `VerificationLedger` | existing (расширяется) | да (на запуск) | проверки по хэшу содержимого; **new:** `pdfExports: Map<pdfHash, PdfProvenance>` | журнал проверок и происхождения PDF в рамках запуска; файл `domain/verification/verification-ledger.ts` |

### Aggregates
| Aggregate | Root entity | Входит в состав (entities/VO) | Инварианты, которые защищает |
|---|---|---|---|
| `VerificationLedger` | `VerificationLedger` | `PdfProvenance`, `ContentHash` | PDF публикуется, только если его хэш записан экспортом, а исходник с хэшем `sourceHash` проверен и не изменён |

### Value Objects
| Name | Поля | Почему VO (immutable/self-validating) |
|---|---|---|
| `BrandCatalog` (new) | `root`, `colors`, `chartSeries`, `fonts { display, body, files }`, `typeScale`, `layout`, `assets` (абсолютные пути) | неизменяемое описание бренда; схема `brand.json` проверяется при создании; `domain/brand/brand-catalog.ts` |
| `PdfProvenance` (new) | `pdfName`, `pdfHash`, `sourceName`, `sourceHash` | связь PDF с проверенным исходником, без идентичности; `domain/verification/pdf-provenance.ts` |
| `FontAvailability` (new) | `state: 'installed' \| 'missing' \| 'unknown'`, `missingFamilies: string[]` | результат проверки шрифтов на старте; `domain/brand/font-availability.ts` |
| `ContentHash` | existing | — |
| `OfficeFileKind` | existing | экспорт поддерживает `docx`, `pptx` |

### Services
| Service | Слой (application/domain/infrastructure) | Ответственность |
|---|---|---|
| `BrandCatalogReaderPort` (new) | domain (порт), `domain/ports/brand-catalog-reader.port.ts` | прочитать и проверить каталог бренда |
| `FileBrandCatalogReader` (new) | infrastructure, `infrastructure/brand/file-brand-catalog-reader.ts` | читает `brand.json`, проверяет наличие файлов ассетов и шрифтов, ошибка `BrandCatalogInvalidError` с именем файла |
| `InstalledFontsPort` (new) | domain (порт), `domain/ports/installed-fonts.port.ts` | какие семейства шрифтов доступны средству отрисовки |
| `FcListInstalledFonts` (new) | infrastructure, `infrastructure/brand/fc-list-installed-fonts.ts` | `fc-list : family`; нет команды — `unknown` |
| `BrandStartupCheck` (new) | interface (startup), `interface/startup/brand-startup-check.ts` | на `onModuleInit`: каталог (падение старта при ошибке), шрифты (лог-предупреждение) |
| `ExportPdfUseCase` (new) | application, `application/export-pdf.use-case.ts` | проверенный docx/pptx → PDF в рабочей папке, запись происхождения |
| `PublishFileUseCase` | application, existing | **new:** ветка `.pdf` — публикация только по происхождению |
| `VerifyOfficeFileUseCase` | application, existing | **new:** дефект «фирменный шрифт не установлен», если файл использует отсутствующее семейство бренда |
| `NodeScriptRunner` | infrastructure, existing | **new:** `--allow-fs-read=<brandRoot>`, `NODE_PATH` с `<brandRoot>/lib` |
| `DocumentRendererPort` / `DocumentRenderer` | existing | переиспользуется экспортом без изменений |
| `DocumentSkills` | interface, existing | **new:** источник `/brand`, обязательный скилл `brand/brand-style` |
| `synergy-brand` (new) | модуль скриптов, `backend/brand/lib/synergy-brand/index.js` | значения бренда и пути ассетов для скриптов, только чтение |
| `synergy-brand` masters (new) | модуль скриптов, `backend/brand/lib/synergy-brand/masters.js` | фирменные мастер-слайды pptxgenjs для 16:9 и A4 (D9) |

### Method Signatures (ключевые, по каждому сервису)
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| `BrandCatalog.of` | `root: string, raw: unknown` | `BrandCatalog` | валидирует схему, превращает пути ассетов в абсолютные; `BrandCatalogInvalidError` |
| `BrandCatalogReaderPort.read` | — | `Promise<BrandCatalog>` | чтение и проверка наличия файлов |
| `InstalledFontsPort.check` | `families: string[]` | `Promise<FontAvailability>` | доступность семейств бренда |
| `ExportPdfUseCase.execute` | `{ workspace: RunWorkspace, ledger: VerificationLedger, name: string }` | `Promise<{ pdfName: string, sizeBytes: number }>` | ошибки: `UnsupportedExportKindError`, `PdfExportNotVerifiedError`, `PdfExportUnavailableError`, ошибки лимитов папки |
| `VerificationLedger.recordPdfExport` | `provenance: PdfProvenance` | `void` | запись происхождения |
| `VerificationLedger.isPublishablePdf` | `pdfHash: ContentHash, currentSourceHash: ContentHash \| null` | `boolean` | экспорт записан, исходник не изменён и проверен |
| `PublishFileUseCase.execute` | existing | existing | для `.pdf` — `PdfProvenanceError` («PDF нужно получить экспортом из проверенного файла») |
| `NodeScriptRunner.run` | existing | existing | новые флаги процесса |
| `brand.fontFace` (`synergy-brand`) | `role: 'display' \| 'body', weight: 400 \| 500 \| 600 \| 700` | `{ fontFace: string, bold: boolean }` | имя начертания для pptxgenjs/docx (D6) |
| `brand.hex` / `brand.argb` | `token: string` | `string` | цвет без `#` / ARGB для exceljs |
| `brand.setupPresentation` | `pres: PptxGenJS, format: 'slide' \| 'a4'` | `void` | layout, тема шрифтов, регистрация мастеров формата |
| `brand.masters` | — | `{ TITLE, SECTION, SECTION_RED, CONTENT, CONTENT_DARK, TWO_COLUMNS, KEY_NUMBERS, KEY_NUMBERS_TILES, IMAGE_SPLIT, STATEMENT, CLOSING, A4_COVER, A4_PAGE }` | имена мастеров для `addSlide({ masterName })` |
| `brand.tileColors` | `index: number` | `{ bg: string, fg: string }` | цвета плашки по порядку `tilePalette` |
| `brand.masterArea` | `name: string` | `{ x, y, w, h }` (дюймы) | поле контента мастера для элементов поверх плейсхолдеров |

Инструмент агента: `export_pdf(name)` в `interface/agent/file-tools.ts` (специалист по файлам) и `interface/agent/presentation-tools.ts` (специалист по презентациям), ответ — текст с именем и размером PDF или текст ошибки.

---

## Frontend — UI Model

Изменений клиентов нет: опубликованный PDF приходит существующей карточкой файла ответа в Control Center и Manager Helper.

Макеты: фрейм «Мастер-слайды» в `design/design-kit.lib.pen` (13 мастеров на токенах UI Kit) — источник координат для `masters.js`, оформляется в ui-design.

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

Miro в сессии не авторизован, поэтому диаграммы на доске не созданы. Ссылки добавятся после авторизации Miro (`/mcp` в интерактивной сессии).

### 1. Domain Entity Interaction
`BrandCatalog` (значения бренда) ← читает `FileBrandCatalogReader`; `VerificationLedger` владеет проверками (`ContentHash`) и `PdfProvenance` (pdfHash → sourceName + sourceHash).
Miro link: `не создана — Miro не авторизован`

### 2. External Modules Interaction
`assistant` → специалисты `files` / `presentations` → `run_script` (процесс Node: читает папку запуска, `node_modules`, `brandRoot`) → `file_verify` → `export_pdf` → LibreOffice (`soffice --convert-to pdf`, шрифты из fontconfig) → `publish_file` → модуль `files` (хранилище S3) → карточка файла в ответе.
Miro link: `не создана — Miro не авторизован`

### 3. Layer Interaction — от Controller до Response
Инструмент `export_pdf` (interface/agent) → `ExportPdfUseCase` (application): `RunWorkspace.read` → `VerificationLedger` проверен? (нет → «файл требует проверки») → `DocumentRendererPort.render` (недоступен/таймаут → «экспорт в PDF сейчас недоступен») → `RunWorkspace.write` (лимиты) → `ledger.recordPdfExport` → текст агенту. `publish_file` → `PublishFileUseCase` → `ledger.isPublishablePdf` → `UserFilesPort.store` → `ctx.attachments`.
Miro link: `не создана — Miro не авторизован`

---

## Confirmation Checklist
- [x] Названия entity/aggregate/VO согласованы
- [x] Названия и сигнатуры ключевых методов сервисов согласованы
- [x] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы — фронтенд не меняется
- [x] Диаграммы взаимодействия отражают ожидаемую реализацию (пока текстом, Miro не авторизован; согласовано 16.12.2026)
- [x] Пользователь подтвердил переход к tasks.md
