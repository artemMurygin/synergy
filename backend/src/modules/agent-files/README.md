# agent-files: специалисты по файлам и презентациям

Два подагента для профиля «приложение» (оба `mode: 'fork'`):

- `FilesAgentCapability` (токен `FILES_AGENT_CAPABILITY`): смотрит изображения-вложения, читает и правит xlsx и docx, создаёт таблицу или документ скриптом (`run_script`), читает pptx, проверяет и публикует файл в ответ;
- `PresentationsAgentCapability` (токен `PRESENTATIONS_AGENT_CAPABILITY`, модель `PRESENTATIONS_AGENT_CONFIG.model`): собирает презентации скриптом и правит pptx. Оркестратор направляет к нему презентации и правку pptx, чтение и правку xlsx/docx оставляет специалисту по файлам. Рабочая папка и журнал проверок общие через `AgentRunContext`: файл одного специалиста доступен другому.

Telegram-профиль не меняется. Решения — `openspec/changes/agent-file-tools/design.md`, `openspec/changes/office-documents-libreoffice/design.md` и `openspec/changes/office-documents-scripted-design/design.md`.

Модуль зависит только от `files` (use case'ы `FindOwnedFilesUseCase`, `OpenFileForProcessingUseCase`, `StoreGeneratedFileUseCase` через порт `UserFilesPort`) и `shared`. Пользователь берётся только из `AgentRunContext`, не из аргументов инструментов.

## Инструменты

Все инструменты строгие (zod); ошибка возвращается агенту текстом, запуск продолжается.

| Инструмент                                                                | Назначение                                                                                                                                               |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `view_image(fileId, question?)`                                           | Текст описания изображения от vision-модели; картинка в сообщения агента и чекпойнты не попадает. Регистрируется только при заданном `visionModel`       |
| `import_file(fileId)`                                                     | Копия вложения (document, image; recording отклоняется) в рабочую папку                                                                                  |
| `list_workspace`, `read_text`, `write_text`, `delete_file`, `rename_file` | Файлы рабочей папки; бинарные файлы `read_text` отклоняет, ответ ограничен, есть `nextOffset`                                                            |
| `xlsx_inspect`, `xlsx_read`                                               | Таблицы (только чтение); `xlsx_read` возвращает `{rows, nextRange?}` с лимитом ответа                                                                    |
| `docx_read`                                                               | Чтение (абзацы, заголовки, таблицы с номерами и признаком `editable`; рисунки только отмечаются)                                                         |
| `docx_edit(name, operations)`                                             | Точечная правка docx на месте с сохранением стилей, нумерации и колонтитулов                                                                             |
| `pptx_read(name, fromSlide?)`                                             | Слайды, фигуры `{id, kind, paragraphs, editable}`, таблицы, заметки; `nextSlide` при усечении                                                            |
| `pptx_edit(name, operations)`                                             | Точечная правка pptx на месте (специалист по презентациям)                                                                                               |
| `run_script(code \| fileName, timeoutSec?)`                               | Запуск JavaScript (Node.js) в рабочей папке: так создаются xlsx, docx, pptx. Регистрируется только при `scriptExecution.enabled`                         |
| `file_verify(name)`                                                       | Проверка xlsx/docx/pptx: структура OOXML, детерминированные проверки, визуальная оценка и оценка оформления; возвращает текст отчёта                     |
| `publish_file(name)`                                                      | Шлюз публикации: сохраняет файл как документ пользователя, добавляет `AttachmentRef` в `ctx.attachments`; клиент получает событие `CUSTOM file-attached` |
| `export_pdf(name)`                                                        | Экспорт проверенного docx/pptx в PDF (LibreOffice); у специалистов `files` и `presentations`, регистрируется независимо от `scriptExecution.enabled` |

Публикация: допустимые типы xlsx, xls, csv, docx, doc, pdf, pptx, txt; файл не пустой и в пределах лимита `files`; иначе ошибка с перечнем типов. Изображения публиковать нельзя. Идемпотентна в запуске: имя + хэш содержимого дают прежний `fileId`, изменённый файл — новый.

### Правка docx и pptx на месте

Операции применяются к XML в памяти (`jszip` + `@xmldom/xmldom`), файл пишется один раз: пачка атомарна, при ошибке (`EditOperationError` с номером операции и причиной) файл не меняется. Остальные части архива (стили, нумерация, колонтитулы, темы, мастера) не трогаются; исходное вложение в хранилище не меняется.

- `docx_edit`: `set_paragraph_text`, `set_table_cell`, `replace_text`, `delete_paragraph`, `insert_paragraph_after`. Абзацы нумеруются по порядку `w:p` верхнего уровня, таблицы по `w:tbl`, ячейки с учётом `gridSpan`. Новый текст пишется в первый `w:r`, его `rPr` сохраняется; смешанное оформление даёт предупреждение.
- `pptx_edit`: `set_shape_text`, `set_table_cell`, `replace_text`, `delete_slide`, `duplicate_slide`, `move_slide`. Слайды в порядке `p:sldIdLst`, фигура по `id`; замена сохраняет `a:bodyPr`, `a:pPr` и `a:rPr` первого фрагмента. Дублирование заметки не копирует.

### Создание документов: `run_script`

Создание xlsx, docx и pptx выполняется скриптом JavaScript, который пишет агент: код (`code`) или файл из папки (`fileName`, `.js/.cjs/.mjs`) ровно одно из двух, `timeoutSec` не больше `timeoutMaxSec`. Библиотеки: `exceljs`, `docx`, `pptxgenjs`, `jszip` (подключаются через `require`, подробности в скилле `office-scripts`).

- Процесс: `process.execPath --permission --allow-fs-read=<папка запуска> --allow-fs-read=<node_modules backend> --allow-fs-write=<папка запуска> --allow-net --max-old-space-size=<memoryMb>` (`--allow-net` только на Node 25+: более старый Node флаг не знает и сеть не ограничивает), `cwd` = рабочая папка, окружение только `NODE_PATH`, `detached`. Сеть скрипту доступна (решение владельца продукта). Без `--allow-child-process`, `--allow-worker`, `--allow-addons`: дочерние процессы, воркеры и аддоны недоступны; запись вне папки запуска запрещена. Таймаут (60 с, максимум 180 с) завершает группу процессов `SIGKILL`. Текст скрипта — временный `.cjs` в папке запуска, удаляется после запуска; код и вывод в лог не пишутся.
- Сверка папки: снимки до и после (lstat, хэш содержимого) дают `created`, `modified`, `deleted`, `rejected`. Каталоги, ссылки и прочее, кроме обычных файлов, отклоняются и удаляются. При превышении лимитов папки (`workspaceMaxFiles`, `workspaceMaxMb`) созданные файлы удаляются, изменённые восстанавливаются из копий (`rolledBack`). Изменённый файл с исчерпанным лимитом кругов проверки восстанавливается, агент получает ошибку. Переименования не отслеживаются. Слоты запусков отдельные от рендера (`maxConcurrent`, ожидание `queueWaitSec`); нет слота — «все слоты заняты, повторите позже».
- Ответ агенту: `exitCode`, `timedOut`, `durationMs`, `truncated`, списки изменений и вывод (голова и хвост до `outputMaxChars`). Ненулевой код выхода — результат, а не ошибка.
- Выключатель: `scriptExecution.enabled` в `AGENT_FILES_CONFIG` (профили `development` и `production`, по умолчанию `true`). При `false` нет инструмента `run_script`, нет источника скиллов `/scripts`, промпты сообщают «создание документов сейчас недоступно»; чтение, `docx_edit`, `pptx_edit`, `file_verify` и `publish_file` работают всегда.
- Принятый риск прода: модель разрешений Node ограничивает файловую систему, но не является песочницей уровня контейнера (общее ядро и процесс backend, нет лимита CPU, нет сетевой изоляции на уровне ОС). Риск принят в change `office-documents-scripted-design` (D3); при инциденте достаточно выставить `scriptExecution.enabled: false` и перевыкатить backend. Python и bubblewrap не используются.

Удалены: `pptx_create`, `xlsx_create`, `xlsx_write`, `xlsx_sheet_add`, `xlsx_sheet_remove`, `docx_create`, а с ними раскладка на сетке, подгонка текста, шрифты и тема презентаций (`presentationTheme`). Остаются чтение (`*_read`, `xlsx_inspect`), точечная правка `docx_edit`/`pptx_edit`, `file_verify` и `publish_file`.

### Скиллы

Правила оформления и работа с библиотеками живут только в скиллах, промпты короткие («прочитай скилл вида документа»). Агент читает их через `read_file` в read-only файловой системе (`createReadOnlySkillsMiddleware` из `shared/agent-skills`; запись — «скиллы доступны только для чтения»).

| Папка (`interface/agent/skills/`) | Источник                           | Скилл                                   |
| --------------------------------- | ---------------------------------- | --------------------------------------- |
| `files/`                          | специалист по файлам               | `spreadsheet-design`, `document-design` |
| `presentations/`                  | специалист по презентациям         | `presentation-design`                   |
| `scripts/`                        | оба, только при включённом запуске | `office-scripts`                        |

- Каждый скилл: `SKILL.md` (frontmatter `name`, `description`) и `references/*.md` (палитры, типографика, раскладки, справочники библиотек). `design-rubric.md` в корне — не скилл, а критерии оценки оформления.
- Обязательные скиллы перечислены в `DocumentSkills.requiredSkills(isScriptEnabled)`; при старте `assertSkillsPresent` проверяет их, при отсутствии backend не стартует (`InternalError` со списком недостающих). `DocumentSkills.sourcesFor(specialist, isScriptEnabled)` даёт источники: `['/files', '/scripts']`, `['/presentations', '/scripts']`, без `/scripts` при выключенном запуске.
- Как добавить справочник: положить `references/<имя>.md` в папку скилла и сослаться на него из `SKILL.md`. Новый скилл: папка `<источник>/<имя>/SKILL.md`; если он обязателен — добавить путь в `SPECIALIST_REQUIRED`. Ассеты (`*.md`) копирует `nest-cli.json`.

### Оценка оформления

Визуальная оценка выбранных страниц — один вызов модели (`reviewModel`), который возвращает дефекты и оценки шести критериев от 1 до 5: `hierarchy`, `readability`, `spacing`, `consistency`, `expressiveness`, `fitness` (иерархия, читаемость, воздух, единообразие, выразительность, уместность) и рекомендации. Критерии с примерами оценок 1/3/5 для каждого вида документа — `interface/agent/skills/design-rubric.md`; файл читается при старте и передаётся модели, а скиллы оформления ссылаются на него. Итоговая оценка — минимум по критериям, порог — `reviewDesignMinScore` (4 по умолчанию).

Статусы отчёта: есть дефекты — «есть замечания»; дефектов нет, итог ниже порога — «есть замечания по оформлению» (с оценками и рекомендациями); иначе «принято». После лимита кругов файл публикуется с оставшимися рекомендациями. Невалидный ответ модели — `DocumentReviewUnavailableError` («визуальная оценка не выполнена»).

### Проверка структуры OOXML

`OoxmlPackageValidator` запускается в `file_verify` до рендера: архив в пределах лимитов (`zip-guard`), обязательные части (`[Content_Types].xml`, `_rels/.rels`, главная часть вида файла), разбор всех XML и внутренние связи `.rels` (цель должна существовать). Каждая причина — дефект «файл повреждён: <причина>»; при дефектах структуры рендер не выполняется. XSD-валидации нет.

### Непредвиденные ошибки проверки

«Визуальная оценка не выполнена» возвращается только для `RenderUnavailableError`, `RenderTimeoutError` и `DocumentReviewUnavailableError`. Любая другая ошибка (в том числе программная) логируется (`err`, `fileName`), агенту уходит общий текст «проверка не выполнена из-за внутренней ошибки» (`VerificationInternalError`), журнал проверок не пишется, публикация остаётся отклонённой.

### Проверка через LibreOffice

`file_verify` и `publish_file` образуют обязательный цикл: непроверенный сгенерированный или изменённый xlsx/docx/pptx публикация отклоняет («файл требует проверки» / «файл изменён и требует проверки»); неизменённое вложение (`import_file`) публикуется без проверки.

- Рендер: `DocumentRendererPort`, адаптер запускает `soffice --headless --convert-to pdf` дочерним процессом в `renderWorkDir`. Для xlsx делается вторая конвертация в xlsx: ошибки формул (`#REF! #DIV/0! #VALUE! #NAME? #N/A #NUM!`) ищутся по пересчитанной копии с указанием листа и ячейки.
- Профиль: на каждую конвертацию свой `-env:UserInstallation=file://<workDir>/.lo-profile-<uuid>`, копия заготовки `registrymodifications.xcu`; профиль удаляется после конвертации.
- Макросы: в заготовке уровень безопасности «очень высокий» (макросы не выполняются), пересчёт формул OOXML при загрузке «всегда».
- Семафор и таймаут: не более `renderMaxConcurrent` (2) конвертаций одновременно; ожидание слота входит в `renderTimeoutMs` (60000); процесс запускается `detached`, по таймауту группе процессов уходит `SIGKILL`.
- Отчёт: детерминированные проверки идут по всему файлу (ошибки формул, пустые страницы и слайды, маркеры `{{...}}`); визуальную оценку модели (`reviewModel`) получают не более `reviewMaxPages` (12) страниц: первые, последняя и изменённые с прошлой проверки; картинки сжимаются до `reviewImageMaxSidePx` (1600). Отчёт называет оценённые номера и общее число.
- Версия файла: SHA-256 содержимого; `VerificationLedger` по имени файла хранит проверенный хэш и число кругов. После `reviewMaxRounds` (3) правка запрещена (`assertEditable`), публикация разрешена с последним отчётом (`remainingIssues`). Исключение — повреждённый файл (дефект «файл повреждён» в последней проверке): он не публикуется, но правка и проверка разрешены сверх лимита, пока проверка не перестанет находить повреждение; признак сохраняется при `delete_file` и переносится `rename_file`. `rename_file` переносит запись, `delete_file` удаляет.
- Недоступный `soffice` (`RenderUnavailableError`), таймаут (`RenderTimeoutError`) или недоступная модель: отчёт «визуальная оценка не выполнена», публикация разрешена с пометкой «внешний вид не проверен», детерминированные проверки остаются в силе. Старт backend без LibreOffice не падает.

Настройки (`AGENT_FILES_CONFIG.base`): `renderMaxConcurrent`, `renderTimeoutMs`, `reviewModel`, `reviewMaxPages`, `reviewMaxRounds`, `reviewImageMaxSidePx`, `reviewDesignMinScore`, `designRubricPath`, `presentationReadMaxChars`, `scriptExecution` (`enabled`, `timeoutSec`, `timeoutMaxSec`, `memoryMb`, `outputMaxChars`, `maxConcurrent`, `queueWaitSec`). Env: `LIBREOFFICE_PATH` (необязателен, по умолчанию `soffice` из PATH).

### Установка LibreOffice

- Стенды (werf): пакеты ставит `backend/werf.yaml` (`shell.beforeInstall`: `ffmpeg`, `tini`, `libreoffice-writer`, `libreoffice-calc`, `libreoffice-impress` без Base, Draw, Java и шрифты `font-dejavu`, `font-noto`, `font-carlito`, `font-liberation`); `backend/Dockerfile` для стендов не используется. Процесс работает под `node`, не под root.
- macOS: `brew install --cask libreoffice`, затем в `.env` `LIBREOFFICE_PATH=/Applications/LibreOffice.app/Contents/MacOS/soffice` (либо ссылка `soffice` в PATH). Без LibreOffice проверка вернёт «визуальная оценка не выполнена».

## Фирменный стиль и экспорт в PDF

Change `agent-files-brand-style`. Решения — `openspec/changes/agent-files-brand-style/design.md`.

### Каталог бренда

- Каталог `backend/brand/` (состав и правила изменения — `brand/README.md`): `brand.json` (цвета, серии графиков, шрифты, шкала типографики, раскладка), `assets/` (логотипы, знак), `fonts/` (Onest и Raleway, TTF, лицензия OFL), `lib/synergy-brand/` (модуль для скриптов).
- Корень каталога — `brandRoot` в `AGENT_FILES_CONFIG` (по умолчанию `join(process.cwd(), 'brand')`, в образе `/app/brand`), env не добавлялся. Каталог читает `FileBrandCatalogReader`, значения кэшируются.
- При старте `BrandStartupCheck` проверяет `brand.json` по Zod-схеме и наличие файлов `assets` и `fonts.files`: ошибка валит старт и называет файл. Шрифты проверяет `FcListInstalledFonts` (`fc-list : family`): `missing` — предупреждение в лог, `unknown` (нет `fc-list`, например macOS) — без реакции.
- Процесс скрипта получает `--allow-fs-read=<brandRoot>` (запись не добавляется) и `NODE_PATH = <librariesDir><delimiter><brandRoot>/lib`: скрипт читает бренд, но не меняет его.

### Модуль `synergy-brand` и мастера

- В скрипте: `const brand = require('synergy-brand')`. Модуль на CommonJS без зависимостей, значения заморожены: `colors`, `fonts`, `type`, `assets`, `layout`, `hex(token)`, `argb(token)`, `fontFace(role, weight)`, `tileColors(index)`, `masterArea(name)`, `logoAspect`, `setupPresentation(pres, format)`, `masters`.
- `setupPresentation(pres, 'slide' | 'a4')` задаёт размер листа, шрифты темы и регистрирует мастера своего формата. Слайды 16:9: `TITLE`, `SECTION`, `SECTION_RED`, `CONTENT`, `CONTENT_DARK`, `TWO_COLUMNS`, `KEY_NUMBERS`, `KEY_NUMBERS_TILES`, `IMAGE_SPLIT`, `STATEMENT`, `CLOSING`; A4: `A4_COVER`, `A4_PAGE`. Мастер чужого формата — ошибка с перечнем доступных.
- Плейсхолдеры: `title`, `subtitle`, `body`, `left`, `right`, `numbers`, `pic` (у `IMAGE_SPLIT`). Фон, логотип, номер и декор лежат в мастере, остальное агент кладёт поверх в `masterArea(name)` (дюймы).
- Правила стиля агенту даёт обязательный скилл `brand/brand-style` (источник `/brand`, подключён обоим специалистам всегда) и `references/synergy-brand.md`. Скиллы `presentation-design`, `document-design`, `spreadsheet-design` по умолчанию ведут фирменный стиль; нейтральные палитры — по просьбе пользователя. Приложенные пользователем файлы не перекрашиваются.

### Шрифты

- Onest (заголовки) и Raleway (текст), начертания 400/500/600/700 берутся через имя семейства (`fontFace('display', 600)`).
- В образе (`backend/werf.yaml`): fontconfig ставится в `beforeInstall`, в `beforeSetup` шрифты копируются из `/app/brand/fonts` в `/usr/share/fonts/synergy` и выполняется `fc-cache -f`.
- Локально на macOS: открыть TTF из `brand/fonts` в «Шрифтной книге» (Install Font) или скопировать в `~/Library/Fonts`. Без шрифтов LibreOffice подставит другой, отрисовка станет неточной. На macOS `fc-list` обычно нет, поэтому состояние `unknown`: дефект в `file_verify` не появляется.
- Если шрифт на сервере не установлен (`missing`), `file_verify` добавляет дефект «фирменный шрифт <имя> не установлен на сервере, отрисовка неточна» (по `a:latin@typeface` и `w:rFonts`).

### Экспорт в PDF и публикация

- `export_pdf(name)` принимает только docx и pptx (иначе `UnsupportedExportKindError` с перечнем типов) и только файл, проверенный на текущем хэше (иначе «файл требует проверки»). Рендер идёт через `DocumentRendererPort` с общими слотами и таймаутом; недоступность или таймаут — «экспорт в PDF сейчас недоступен». PDF записывается в рабочую папку как `<имя>.pdf` с учётом лимитов, происхождение (`PdfProvenance`: хэши PDF и исходника) пишется в общий журнал запуска. xlsx в PDF не экспортируется.
- `publish_file` для `.pdf` публикует файл, только если его хэш есть в журнале происхождения, текущий хэш исходника равен `sourceHash` и исходник проверен. PDF, записанный скриптом или изменённый, отклоняется: «PDF нужно получить экспортом из проверенного файла». Журнал живёт в памяти запуска, не в БД.

### Откат

- Стиль отдельно от PDF: вернуть нейтральный стиль можно, убрав раздел «Стиль по умолчанию — фирменный» из скиллов оформления (и `brand/brand-style` из `requiredSkills`).
- PDF: убрать `export_pdf` из `file-tools.ts` и `presentation-tools.ts`; ветка `.pdf` в `publish_file` без журнала происхождения вернёт прежнее поведение.

## Рабочая папка и лимиты

Реальный каталог `AGENT_WORKSPACE_ROOT/<uuid>`, создаётся лениво при первом обращении, плоская структура. Лимиты считаются по фактическим файлам при каждой записи, частичных файлов не остаётся.

Настройки — в `agent-files.config.ts` (`AGENT_FILES_CONFIG`, без профильных различий); переменные `VISION_*` и `AGENT_WORKSPACE_MAX_*` в env игнорируются. В env остаётся только путь развёртывания `AGENT_WORKSPACE_ROOT`.

| Параметр                   | По умолчанию                              | Смысл                                                                                                                           |
| -------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `visionModel`              | `anthropic/claude-haiku-5.5` (OpenRouter) | Мультимодальная модель; `null` — `view_image` не регистрируется и не упоминается в промптах                                     |
| `visionMaxSidePx`          | 2000                                      | Длинная сторона изображения перед отправкой модели (sharp, JPEG, без метаданных)                                                |
| `workspaceMaxMb`           | 100                                       | Суммарный размер файлов папки одного запуска                                                                                    |
| `workspaceMaxFiles`        | 20                                        | Число файлов в папке одного запуска                                                                                             |
| env `AGENT_WORKSPACE_ROOT` | `<os.tmpdir()>/synergy-agent-workspaces`  | Корень рабочих папок запусков (отдельный каталог; при старте удаляются только каталоги запусков старше суток с маркером модуля) |

Оценка места на диске: `workspaceMaxMb` × число одновременных запусков со специалистом (при значениях по умолчанию 10 запусков — до 1 ГБ). Папки создаются лениво, поэтому реальное потребление обычно намного ниже.

## Очистка

Папка удаляется в `finally` запуска: `AgentRunner` вызывает `ctx.finish()`, он выполняет действия, зарегистрированные через `ctx.onFinish` (ошибка одного не прерывает остальные). Страховка: при старте модуль удаляет каталоги старше суток (после падения процесса).

## Безопасность

- Имя файла очищается (`WorkspaceFileName.of`): без разделителей путей, `..`, ведущей точки, управляющих символов и нулей, длина не больше 120; вложенных папок нет.
- Перед любым доступом `realpath` должен оставаться внутри каталога запуска, `lstat` не должен показывать симлинк; запись через временный файл и `rename`. Нарушение — «путь вне рабочей папки».
- Содержимое файлов недоверенно: промпт специалиста требует считать прочитанное данными, а не инструкциями. Единственный инструмент с исполнением кода — `run_script` (модель разрешений Node, см. выше); shell у агента нет.
- Значения ячеек xlsx, начинающиеся с `=`, `+`, `-`, `@`, в скриптах нужно писать текстом; формулу — только осознанно (правило в скилле `spreadsheet-design`).
- Чужой и несуществующий файл неотличимы («файл не найден»); удалённый по сроку — «срок хранения истёк».

## Ограничения

- Существующий xlsx правится только скриптом (`run_script`), точечной правки нет; `xlsx_read` читает значения, не оформление. Нативные диаграммы Excel не создаются.
- Правка OOXML: абзацы и фигуры с полями, ревизиями, `w:sdt`, SmartArt помечаются `editable: false` и не правятся; при замене текста внутри абзаца со смешанным оформлением оно сводится к оформлению первого фрагмента (предупреждение в `warnings`). Рисунки при чтении только отмечаются. Дублирование слайда не копирует заметки.
- Отрисовка: внешний вид оценивает LibreOffice, он не совпадает с Word и PowerPoint пиксель в пиксель; шрифты Arial/Calibri заменяются метрически совместимыми Liberation/Carlito. Модель оценки может ошибаться, поэтому число кругов ограничено, а замечания после лимита уходят пользователю.
- Не поддерживаются: Python, pdf/doc/xls как документы для чтения, OCR, анимации и переходы pptx.
- `sharp` и `@napi-rs/canvas` — нативные зависимости; в Docker-образе должны ставиться платформенные сборки linux.

## Тесты

- `agent-files.e2e.spec.ts`: сквозной сценарий на двойниках `files` и vision (вложение xlsx → `import_file` → `xlsx_read` → `publish_file` → `ctx.attachments` и событие, папка удалена).
- `spec/e2e/scripted-documents.e2e.spec.ts`: настоящий `NodeScriptRunner` на диске и двойники рендера и модели (презентация: `run_script`, отказ публикации, оценка оформления, доработка, публикация; xlsx; откат по лимиту папки; «файл повреждён»; программная ошибка модели; `scriptExecution.enabled: false`). Нужен Node с флагом `--permission`.
- `spec/e2e/brand-pdf.e2e.spec.ts`: настоящий `NodeScriptRunner` и двойники рендера и модели оценки (презентация A4 на `A4_COVER` → `file_verify` → `export_pdf` → публикация PDF; PDF, записанный скриптом, отклоняется; экспорт изменённого после проверки pptx отклоняется).
- `spec/e2e/office-documents.e2e.spec.ts`: специалист по файлам с настоящими адаптерами docx/xlsx и двойниками рендера и модели оценки (ошибка формулы, правка вложения docx, недоступный рендер, вложение без правок, исчерпание кругов).
- `spec/e2e/presentations.e2e.spec.ts`: специалист по презентациям с настоящим адаптером `Presentation` (правка вложения pptx, замечание по слайду, публикация, общая рабочая папка двух специалистов).
- Адаптер LibreOffice тестируется отдельно в `spec/infrastructure/libreoffice`.
