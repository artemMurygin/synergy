## Context

Мотивация — `proposal.md`, требования — `specs/`.

Текущее состояние, которое определяет решение:
- Специалист по файлам — `backend/src/modules/agent-files`, capability `files` (`mode: 'fork'`), агент строится `createAgent` из `langchain` с плоским списком инструментов `interface/agent/file-tools.ts` (zod-схемы, ошибки возвращаются агенту текстом) и промптом `files-agent-prompt.ts`. Рабочая папка запуска, `PublishFileUseCase` (идемпотентная публикация в `ctx.attachments`), `PublishedFileRegistries` (реестр на запуск), `OpenAiVision` + `SharpImageResizer` для `view_image` уже есть.
- `googleapis` уже в зависимостях; сервисный аккаунт задаётся `GOOGLE_SERVICE_ACCOUNT_EMAIL` / `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` (env-схема проверяет, что заданы вместе). Образец адаптера с JWT — `recruiting/infrastructure/google/google-sheets-spreadsheet.ts`.
- Почта сотрудника — `EmployeeView.email` в `auth` (`GetEmployeeUseCase`, пока не экспортируется из `AuthModule`).
- Образ backend — `node:26-alpine`, без LibreOffice/Chromium.
- Клиенты уже рендерят markdown-ссылки ответа (`ui-kit/src/chat/MarkdownText.tsx`, `target="_blank"`; CC открывает внешние ссылки через `shell.openExternal`), файлы ответа приходят как вложения.
- Белый список хранилища и `ACCEPTED_FILE_TYPES` в ui-kit не знают pptx; детектор типов (`file-type`) распознаёт pptx по сигнатуре.

## Goals / Non-Goals

**Goals:**
- Инструменты Google встраиваются в существующего специалиста `files`, а не в нового подагента; без настроек Google специалист ведёт себя как до изменения.
- Агент работает операциями предметного уровня (слайд по макету, диапазон таблицы, HTML документа), а не сырыми `batchUpdate`.
- Проверка — обязательный шлюз выдачи, реализованный в коде, а не только правилом промпта.
- Без новых таблиц БД и без нативных зависимостей, которых нет под alpine.

**Non-Goals:**
- Произвольные `batchUpdate`-запросы от модели, анимации и переходы слайдов, сводные таблицы, комментарии и история версий Google.
- Автоматическая очистка общего диска от старых файлов.
- Отдельный UI для Google-файлов (превью, карточки): ссылка выводится текстом ответа.

## Decisions

### D1. Место кода — модуль `agent-files`, порты по сервисам Google
Новые порты в `agent-files/domain/ports/`: `GoogleDrivePort` (создание, копия, импорт с конвертацией, экспорт, права, `appProperties`, версия файла), `GoogleDocsPort`, `GoogleSheetsPort`, `GoogleSlidesPort`, `PageRasterizerPort` (PDF → PNG), `DocumentReviewPort` (оценка изображений моделью), `EmployeeEmailPort`. Адаптеры — `agent-files/infrastructure/google/*` на `googleapis` с одним JWT-клиентом (scope `drive`, `documents`, `spreadsheets`, `presentations`), все вызовы Drive с `supportsAllDrives: true`.
Альтернативы: отдельный модуль `google-documents` — отвергнут, потому что выдача идёт через рабочую папку и `PublishFileUseCase` специалиста и разделение дало бы циклическую связь; один «толстый» порт на все сервисы — отвергнут ради тестируемости use case'ов на двойниках.

### D2. Привязка файла к чату — `appProperties` в Drive, без таблицы
При создании, копировании и импорте файлу пишутся `appProperties`: `synergyThreadId`, `synergyUserId`, `synergyKind`. Правка и выдача проверяют, что `synergyThreadId` совпадает с `ctx.threadId`, иначе — ошибка «файл создан не в этом чате». Список файлов чата — запрос Drive `appProperties has { key='synergyThreadId' and value='…' }` на общем диске.
Альтернатива: таблица `agent_google_files` с миграцией — отвергнута: дублирует то, что Drive хранит сам, и требует согласования при удалении файла руками. `appProperties` видит и меняет только наше приложение (OAuth-клиент сервисного аккаунта).

### D3. Google Docs — импорт HTML через Drive, точечные правки через Docs API
- Создание без шаблона: агент передаёт HTML (заголовки, абзацы, списки, таблицы, `<b>/<i>`, ссылки, изображения по URL нельзя — только из рабочей папки как data URI) → Drive `files.create` с `mimeType: application/vnd.google-apps.document` и `media` `text/html`. Google сам превращает HTML в документ.
- Полная переработка: тот же HTML → Drive `files.update` с `media` в существующий файл; `fileId` и ссылка сохраняются.
- Точечные правки и шаблоны: Docs `batchUpdate` с `replaceAllText` (маркеры `{{key}}` шаблона, замена фраз).
- Чтение: Drive `files.export` в `text/markdown` (с ограничением длины ответа, как у `docx_read`).
Альтернатива: построение документа через Docs API `insertText`/`updateParagraphStyle` по индексам — отвергнута: индексы сдвигаются после каждой вставки, модель регулярно ошибается, а количество запросов бьёт по квоте.

### D4. Google Sheets — типизированные операции над диапазонами
Доменные операции (`SpreadsheetOperation`, VO с валидацией): запись значений и формул в диапазон A1 (значения — `RAW`, формулы — только через явное поле `formula`, как в существующем `xlsx_write`), формат диапазона (шрифт, заливка, числовой формат, границы, ширина столбцов, закрепление строк), условное форматирование, добавление/удаление/переименование листа, диаграмма (тип, диапазоны данных, заголовок, позиция). Адаптер переводит пачку операций в один `spreadsheets.batchUpdate`. Чтение — `values.get` с `FORMATTED_VALUE` и лимитом ответа.

### D5. Google Slides — макеты и нормализованная сетка
- Слайд описывается макетом и содержимым плейсхолдеров: `{ layout, title?, subtitle?, body? (абзацы/маркеры), notes?, image?, chart? }`. С шаблоном макеты берутся из мастер-слайдов копии шаблона (по имени макета); без шаблона — предопределённые макеты Google (`TITLE`, `TITLE_AND_BODY`, `SECTION_HEADER`, `TITLE_AND_TWO_COLUMNS`, `BIG_NUMBER`, `TITLE_ONLY`, `BLANK`).
- Свободные элементы (текстовый блок, изображение, диаграмма) позиционируются в нормализованных координатах `0..1` от размера слайда (VO `NormalizedSlideBox`), адаптер переводит их в EMU. Модель не оперирует EMU.
- Диаграмма на слайде — только связанная с Google-таблицей этого же чата (`createSheetsChart`), чтобы данные жили в таблице.
- Изображения — из рабочей папки: загружаются во временный файл Drive, вставляются по его ссылке, временный файл удаляется после вставки.
- Правка: замена содержимого слайда по номеру, вставка, удаление, перестановка слайдов.
Альтернатива: HTML → pptx (html2pptx) — требует Chromium, отвергнута; генерация pptx через PptxGenJS с последующим импортом — лишний шаг и потеря макетов шаблона.

### D6. Изображения страниц: Slides — thumbnail, Docs/Sheets — PDF → PNG без нативного рендера
- Slides: `presentations.pages.getThumbnail` (`LARGE`, PNG) по каждому выбранному слайду, параллельность ограничена (4).
- Docs: Drive `files.export` в PDF. Sheets: экспорт PDF через `https://docs.google.com/spreadsheets/d/{id}/export?format=pdf&gid=…&fitw=true&gridlines=false` с токеном того же JWT — Drive API не даёт параметров печати листа.
- Растеризация PDF: `pdfjs-dist` (legacy-сборка для Node) + `@napi-rs/canvas` (есть готовая сборка linux-x64-musl) в адаптере `PdfJsPageRasterizer`. Далее существующий `SharpImageResizer` (JPEG, длинная сторона по настройке).
Альтернативы: `mupdf` (WASM) — лицензия AGPL, отвергнута; LibreOffice/poppler в образе — +сотни МБ и не нужны, раз рендерит Google; Slides тоже через PDF — хуже качество, чем нативные миниатюры.

### D7. Проверка: детерминированная часть + оценка моделью
- Детерминированные проверки (домен `verification/`): ошибки формул (сканирование значений всех листов по списку кодов ошибок), незаполненные маркеры `\{\{[^}]+\}\}` (текст документа/слайдов/таблицы), пустые слайды (нет текста, изображений и диаграмм), пустые страницы PDF (нет текста на странице и изображение почти однотонное — `sharp.stats`).
- Оценка моделью: `DocumentReviewPort` по образцу `OpenAiVision` — модель `reviewModel` из настроек (по умолчанию `anthropic/claude-sonnet-5.5` через OpenRouter: Haiku пропускает мелкие наложения), изображения пачками до 6 на вызов, ответ — структурированный JSON (zod): `{ status: 'accepted' | 'issues', issues: [{ page, kind, description }] }`. Чек-лист — в промпте адаптера.
- Выбор страниц при превышении `reviewMaxPages`: первые страницы, последняя, изменённые с прошлой проверки (для Slides — по `objectId` изменённых слайдов из журнала операций запуска; для Docs/Sheets — все страницы считаются изменёнными, берутся первые и последняя).
- Изображения существуют только в памяти вызова инструмента; агенту возвращается текстовый отчёт.

### D8. Шлюз выдачи — `VerificationLedger` на запуск
Агрегат `VerificationLedger` (домен, по одному на запуск, реестр как `PublishedFileRegistries`): по `fileId` хранит версию Drive (`version`), на которой прошла проверка, число использованных кругов и оставшиеся замечания. Правила:
- выдача разрешена, если текущая `version` файла равна проверенной; иначе — `DocumentVerificationRequiredError`;
- круг = одна проверка; после `reviewMaxRounds` проверок выдача разрешена и с замечаниями (они попадают в результат инструмента выдачи), новые проверки этого файла в запуске отклоняются;
- «визуальная оценка не выполнена» (ошибка рендера или модели) засчитывается как проверка с пометкой.
Версия файла в Drive растёт при любом изменении, в том числе ручном, поэтому сравнение по `version` надёжнее, чем учёт собственных операций.

### D9. Выдача — один инструмент
`gfile_deliver(fileId, formats?, link?)`: проверка шлюза → права сотруднику (`permissions.create`, `role: writer`, `type: user`, `sendNotificationEmail: false`), почта через `EmployeeEmailPort` (адаптер над `GetEmployeeUseCase`, который начинает экспортироваться из `AuthModule`) → экспорт в рабочую папку (Docs → docx/pdf, Sheets → xlsx, Slides → pptx/pdf) → `PublishFileUseCase` → результат с `webViewLink`, именами опубликованных файлов, оставшимися замечаниями и пометкой «внешний вид не проверен», если так. Ссылку в ответ агент переносит из результата, промпт оркестратора требует не менять её.
Права выдаются один раз; повторная выдача существующего права — не ошибка.

### D10. Набор инструментов специалиста
Регистрируются только при `GoogleSettings.enabled`:
`gfile_list` (файлы этого чата), `gfile_import(fileId)` (вложение → Google), `gdoc_create(title, html?, templateKey?, replacements?)`, `gdoc_read`, `gdoc_rewrite(fileId, html)`, `gdoc_replace(fileId, replacements)`, `gsheet_create(title, templateKey?, operations)`, `gsheet_read(fileId, range)`, `gsheet_apply(fileId, operations)`, `gslides_create(title, templateKey?, slides)`, `gslides_read(fileId)`, `gslides_apply(fileId, operations)`, `gfile_verify(fileId)`, `gfile_deliver(...)`, `gtemplates_list`. Схемы — zod `strictObject`, ограничение числа операций/слайдов на вызов. Ошибки Google маппятся в доменные (`RemoteQuotaExceededError`, `RemoteServiceUnavailableError`, `RemoteAccessDeniedError`, `ForeignRemoteDocumentError`) и возвращаются текстом.

### D11. Настройки
В `agent-files.config.ts` (`defineModuleConfig`, профили `development`/`production`): `google.sharedDriveId` (null — Google выключен), `google.folderId?` (папка внутри диска), `google.templates: [{ key, kind, fileId, title, purpose }]`, `reviewModel`, `reviewMaxPages` (12), `reviewMaxRounds` (3), `reviewImageMaxSidePx` (1600), `googleMaxRetries` (3). В env новых переменных нет: учётные данные — существующие `GOOGLE_SERVICE_ACCOUNT_*`. Google включён, только если заданы и учётные данные, и `sharedDriveId`.

### D12. Повторы и квоты
Обёртка адаптеров: повтор с экспоненциальной задержкой и джиттером на 429, 500, 502, 503, 504 (до `googleMaxRetries`), затем доменная ошибка. Семафор на процесс для миниатюр и экспортов (4), чтобы параллельные запуски не исчерпывали квоту дорогих чтений.

### D13. Промпты
- Промпт специалиста: раздел Google добавляется только при включённом Google — порядок «создай → проверь (`gfile_verify`) → исправь → выдай (`gfile_deliver`)», правила вёрстки (не больше 6 пунктов на слайд, заголовок до 60 символов, один акцент на слайд, таблицы в документе до 7 столбцов), выбор шаблона по `purpose`, запрет менять доступы.
- `FILES_AGENT_DESCRIPTION` и правило маршрутизации оркестратора дополняются презентациями, PDF и Google-файлами; оркестратор передаёт ссылку из ответа специалиста без изменений.

### D14. pptx как допустимый тип
`files`: `ALLOWED_MEDIA_TYPES` + `application/vnd.openxmlformats-officedocument.presentationml.presentation` (вид `document`), детектор отдаёт MIME от `file-type`. `agent-files`: MIME pptx в карте публикации. `ui-kit`: `.pptx` в `ACCEPTED_FILE_TYPES`.

## Risks / Trade-offs

- [Доступ к Google из РФ и санкционные ограничения] → Google выключается настройкой (`sharedDriveId: null`), специалист возвращается к xlsx/docx; файлы всегда дублируются экспортом во вложение.
- [Лимит Drive export 10 МБ] → при ошибке экспорта специалист сообщает, что файл доступен только по ссылке; для презентаций — рекомендация в промпте сжимать изображения перед вставкой.
- [Квоты Docs/Sheets/Slides API на запись и дорогие чтения миниатюр] → пачки операций в одном `batchUpdate`, семафор, лимит страниц оценки и кругов.
- [Стоимость и время оценки моделью] → пачки по 6 изображений, `reviewMaxPages`, `reviewMaxRounds`; модель — настройка.
- [Неточность HTML-импорта Docs (стили, сложные таблицы)] → шаблоны с маркерами для фирменных документов, точечные правки `replaceAllText`, визуальная проверка ловит поломки.
- [`@napi-rs/canvas` — нативный модуль] → готовые сборки под linux-x64-musl; тест растеризации на фикстуре PDF в CI; при недоступности растеризатора проверка возвращает «визуальная оценка не выполнена», выдача не блокируется.
- [Рост общего диска] → вне scope; владелец диска чистит вручную, файлы помечены `appProperties` и находятся запросом.
- [Сотрудник без Google-аккаунта на рабочей почте] → право выдаётся, но открыть ссылку он не сможет; экспорт во вложении остаётся основным результатом.

## Migration Plan

1. Администратор Google Workspace: создаёт общий диск (отдельный для dev и prod), добавляет сервисный аккаунт с ролью «Менеджер контента», включает Drive, Docs, Sheets, Slides API в проекте сервисного аккаунта; при желании кладёт шаблоны на этот диск.
2. В `agent-files.config.ts` прописываются `sharedDriveId` и шаблоны по профилям.
3. Деплой backend и клиентов (pptx в composer) без миграций БД.
Откат: `sharedDriveId: null` — инструменты Google не регистрируются, поведение как до изменения; pptx в белом списке можно оставить.

## Open Questions

- Идентификаторы общих дисков dev/prod и состав шаблонов — заполняются в конфиге при развёртывании, на код не влияют.
