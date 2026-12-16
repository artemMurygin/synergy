## 1. agent-files: каталог бренда и проверка при старте
> track: backend
> depends: —
> specs: agent-brand-style → «Каталог бренда на сервере»
> arch: Value Objects/BrandCatalog; Services/BrandCatalogReaderPort; Services/FileBrandCatalogReader; Services/BrandStartupCheck
> files: backend/src/modules/agent-files/domain/brand/**; backend/src/modules/agent-files/domain/ports/brand-catalog-reader.port.ts; backend/src/modules/agent-files/infrastructure/brand/file-brand-catalog-reader.ts; backend/src/modules/agent-files/interface/startup/brand-startup-check.ts; backend/src/modules/agent-files/agent-files.config.ts; backend/src/modules/agent-files/agent-files.module.ts; backend/src/modules/agent-files/domain/errors.ts; backend/src/modules/agent-files/spec/domain/brand/**; backend/src/modules/agent-files/spec/infrastructure/brand/**
> frames: —

- [ ] 1.1 TDD: `BrandCatalog.of(root, raw)` проверяет схему `brand.json` (colors, chartSeries, fonts.files, typeScale, layout, assets, masters, tilePalette — см. `backend/brand/brand.json`), переводит пути `assets` в абсолютные от `root`, при нарушении бросает `BrandCatalogInvalidError` с путём поля. Тесты: backend/src/modules/agent-files/spec/domain/brand/brand-catalog.spec.ts. Реализация: domain/brand/brand-catalog.ts, ошибка в domain/errors.ts
- [ ] 1.2 TDD: `FileBrandCatalogReader.read()` читает `<brandRoot>/brand.json`, проверяет наличие каждого файла из `assets` и `fonts.files` (`<brandRoot>/fonts/<file>`), отсутствующий файл → `BrandCatalogInvalidError` с его именем; на реальном `backend/brand` (без шрифтов — тест на шрифты через временную папку) проходит. Тесты: spec/infrastructure/brand/file-brand-catalog-reader.spec.ts. Реализация: domain/ports/brand-catalog-reader.port.ts, infrastructure/brand/file-brand-catalog-reader.ts
- [ ] 1.3 TDD: `brandRoot` в `AGENT_FILES_CONFIG` (по умолчанию `join(process.cwd(), 'brand')`, без env); `BrandStartupCheck.onModuleInit` читает каталог и роняет старт ошибкой с именем файла; каталог регистрируется провайдером модуля (токен в `agent-files.tokens` или существующем месте токенов модуля). Тесты: spec/interface/brand-startup-check.spec.ts. Реализация: interface/startup/brand-startup-check.ts, agent-files.config.ts, agent-files.module.ts

## 2. Модуль `synergy-brand`: значения бренда для скриптов
> track: backend
> depends: —
> specs: agent-script-execution → «Запуск скрипта в рабочей папке»; agent-brand-style → «Фирменный стиль по умолчанию»
> arch: Services/synergy-brand; Method Signatures/brand.fontFace; Method Signatures/brand.hex / brand.argb; Method Signatures/brand.tileColors
> files: backend/brand/lib/synergy-brand/index.js; backend/brand/lib/synergy-brand/package.json; backend/src/modules/agent-files/spec/infrastructure/brand/synergy-brand.spec.ts
> frames: —

- [ ] 2.1 TDD: `require('synergy-brand')` (CommonJS, без зависимостей, читает `../../brand.json` относительно себя) отдаёт замороженные `colors`, `fonts`, `type` (= `typeScale`), `layout`, `chartSeries`, `assets` (абсолютные пути), `hex(token)` → `'ED131C'`, `argb(token)` → `'FFED131C'`, неизвестный токен → ошибка с перечнем; `tileColors(i)` → `{ bg, fg }` hex по `tilePalette` по кругу. Тесты: backend/src/modules/agent-files/spec/infrastructure/brand/synergy-brand.spec.ts (подключение через `createRequire` с путём к `backend/brand/lib`). Реализация: backend/brand/lib/synergy-brand/index.js, package.json (`"main": "index.js"`)
- [ ] 2.2 TDD: `fontFace(role, weight)` → `{ fontFace, bold }` для `display`/`body` и весов 400/500/600/700 по D6 design.md: пока спайк 5.2 не зафиксировал имена — 500→400 и 600→700 через `bold`; таблица соответствия — одна константа в модуле. Тесты: тот же spec. Реализация: index.js

## 3. Модуль `synergy-brand`: фирменные мастер-слайды
> track: backend
> depends: 2
> specs: agent-brand-style → «Фирменные мастер-слайды»
> arch: Services/synergy-brand masters; Method Signatures/brand.setupPresentation; Method Signatures/brand.masters; Method Signatures/brand.masterArea
> files: backend/brand/lib/synergy-brand/masters.js; backend/brand/lib/synergy-brand/index.js; backend/src/modules/agent-files/spec/infrastructure/brand/synergy-brand-masters.spec.ts
> frames: LiCeM; CEuPH; HOL5X; Xzjbj; REmdU; MzLGn; BaZkq; jokWU; XDjjQ; EA51a; p64io; kfc3c; Gxda9

- [ ] 3.1 TDD: `setupPresentation(pres, 'slide' | 'a4')` задаёт layout (16:9 13.333×7.5 in; A4 8.27×11.69 in), тему шрифтов (`headFontFace`/`bodyFontFace`) и регистрирует только мастера своего формата; `addSlide({ masterName })` с мастером чужого формата — ошибка с перечнем доступных; `masters` содержит 13 имён из `brand.json → masters`. Тесты: spec/infrastructure/brand/synergy-brand-masters.spec.ts (настоящий pptxgenjs, сборка в буфер, разбор `ppt/slideLayouts/*.xml` через jszip: число мастеров, имена плейсхолдеров). Реализация: masters.js, index.js
- [ ] 3.2 TDD: мастера 16:9 `TITLE`, `SECTION`, `SECTION_RED`, `CONTENT`, `CONTENT_DARK`, `TWO_COLUMNS` по фреймам `LiCeM`, `CEuPH`, `HOL5X`, `Xzjbj`, `REmdU`, `MzLGn` в `design/design-kit.lib.pen` (читать через `mcp__pencil__execute` + `Get(id, {depth: 3})`; координаты px → in делением на 144, размеры шрифтов px → pt делением на 2): фон, логотип нужной версии (`logo`/`logoWhite`), знак-мотив (`sign`, `signWhite15`, `signWhite06`) с обрезкой краем, маркер, номер слайда, плейсхолдеры `ph:*` с типом, шрифтом, размером и цветом. Тест: у каждого мастера ожидаемые плейсхолдеры и картинки логотипа; рендер не нужен. Реализация: masters.js
- [ ] 3.3 TDD: мастера 16:9 `KEY_NUMBERS`, `KEY_NUMBERS_TILES`, `IMAGE_SPLIT` (плейсхолдер `pic`), `STATEMENT`, `CLOSING` по фреймам `BaZkq`, `jokWU`, `XDjjQ`, `EA51a`, `p64io` и A4 `A4_PAGE`, `A4_COVER` по `kfc3c`, `Gxda9` (px → in делением на 96, px → pt умножением на 0,75); `masterArea(name)` → поле контента `{ x, y, w, h }` в дюймах. Тесты: тот же spec. Реализация: masters.js

## 4. agent-files: доступ скрипта к каталогу бренда
> track: backend
> depends: 1, 2
> specs: agent-script-execution → «Запуск скрипта в рабочей папке»; agent-script-execution → «Ограничения процесса скрипта»
> arch: Services/NodeScriptRunner
> files: backend/src/modules/agent-files/infrastructure/scripts/node-script-runner.ts; backend/src/modules/agent-files/agent-files.module.ts; backend/src/modules/agent-files/spec/infrastructure/scripts/**; backend/src/modules/agent-files/spec/e2e/scripted-documents.e2e.spec.ts
> frames: —

- [ ] 4.1 TDD: `NodeScriptRunner` получает `brandRoot` и добавляет `--allow-fs-read=<brandRoot>` (без права записи) и `NODE_PATH = <librariesDir><path.delimiter><brandRoot>/lib`; модуль передаёт `brandRoot` из конфига. Тесты: spec/infrastructure/scripts/node-script-runner.spec.ts (аргументы процесса через внедрённый `run`). Реализация: node-script-runner.ts, agent-files.module.ts
- [ ] 4.2 TDD: на настоящем процессе Node скрипт делает `require('synergy-brand')`, вставляет `brand.assets.logo` на титульный слайд pptxgenjs, файл создаётся, логотип не попадает в список созданных файлов; попытка `fs.writeFileSync(brand.assets.logo, ...)` даёт ошибку доступа в выводе. Тесты: spec/e2e/scripted-documents.e2e.spec.ts (новые сценарии). Реализация: без нового кода, если 4.1 корректна

## 5. Шрифты бренда: файлы, образ, проверка наличия
> track: backend
> depends: 1
> specs: agent-brand-style → «Фирменные шрифты при отрисовке»
> arch: Value Objects/FontAvailability; Services/InstalledFontsPort; Services/FcListInstalledFonts; Services/VerifyOfficeFileUseCase
> files: backend/brand/fonts/**; backend/werf.yaml; backend/src/modules/agent-files/domain/brand/font-availability.ts; backend/src/modules/agent-files/domain/ports/installed-fonts.port.ts; backend/src/modules/agent-files/infrastructure/brand/fc-list-installed-fonts.ts; backend/src/modules/agent-files/application/verify-office-file.use-case.ts; backend/src/modules/agent-files/interface/startup/brand-startup-check.ts; backend/src/modules/agent-files/spec/**/brand/**; backend/src/modules/agent-files/spec/application/verify-office-file.use-case.spec.ts
> frames: —

- [ ] 5.1 Файлы шрифтов: статические TTF Onest и Raleway (400/500/600/700, имена как в `brand.json → fonts.files`) и `OFL.txt` из официальных репозиториев Google Fonts в `backend/brand/fonts/`; `werf.yaml`: пакет `fontconfig` в `beforeInstall`, в `beforeSetup` — `mkdir -p /usr/share/fonts/synergy && cp /app/brand/fonts/*.ttf /usr/share/fonts/synergy/ && fc-cache -f`. Без тестов: данные и конфигурация сборки; готово, когда `FileBrandCatalogReader` на `backend/brand` проходит без ошибок шрифтов
- [ ] 5.2 Спайк D6: локальный LibreOffice (`LIBREOFFICE_PATH`) с установленными шрифтами из 5.1 рендерит pptx с заголовками Onest 400/500/600/700 через pptxgenjs; зафиксировать, какие имена `fontFace` дают нужное начертание (по шрифтам, встроенным в PDF: `pdfjs` из зависимостей), и обновить таблицу `fontFace` в `synergy-brand` (группа 2). Без тестов на сам спайк: результат — тест в synergy-brand.spec.ts на итоговую таблицу и запись в design.md D6. Если LibreOffice локально нет — оставить свод через `bold` и отметить в итоге
- [ ] 5.3 TDD: `FcListInstalledFonts.check(families)` → `FontAvailability` (`installed`/`missing` со списком/`unknown`, когда команды нет); `BrandStartupCheck` пишет предупреждение в лог при `missing`/`unknown` и не роняет старт. Тесты: spec/infrastructure/brand/fc-list-installed-fonts.spec.ts (внедрённый запуск процесса), spec/interface/brand-startup-check.spec.ts. Реализация: domain/brand/font-availability.ts, domain/ports/installed-fonts.port.ts, infrastructure/brand/fc-list-installed-fonts.ts
- [ ] 5.4 TDD: `VerifyOfficeFileUseCase` добавляет детерминированный дефект «фирменный шрифт <имя> не установлен на сервере, отрисовка неточна», если состояние `missing` и файл использует это семейство (`a:latin@typeface` в pptx, `w:rFonts` в docx, шрифты стилей xlsx); при `unknown` дефекта нет. Тесты: spec/application/verify-office-file.use-case.spec.ts. Реализация: verify-office-file.use-case.ts

## 6. agent-files: экспорт в PDF и публикация PDF
> track: backend
> depends: —
> specs: agent-pdf-export → «Экспорт в PDF»; agent-pdf-export → «Публикация PDF»
> arch: Entities/VerificationLedger; Aggregates/VerificationLedger; Value Objects/PdfProvenance; Services/ExportPdfUseCase; Services/PublishFileUseCase; Method Signatures/ExportPdfUseCase.execute; Method Signatures/VerificationLedger.recordPdfExport; Method Signatures/VerificationLedger.isPublishablePdf
> files: backend/src/modules/agent-files/domain/verification/pdf-provenance.ts; backend/src/modules/agent-files/domain/verification/verification-ledger.ts; backend/src/modules/agent-files/domain/errors.ts; backend/src/modules/agent-files/application/export-pdf.use-case.ts; backend/src/modules/agent-files/application/publish-file.use-case.ts; backend/src/modules/agent-files/interface/agent/file-tools.ts; backend/src/modules/agent-files/interface/agent/presentation-tools.ts; backend/src/modules/agent-files/agent-files.module.ts; backend/src/modules/agent-files/spec/**
> frames: —

- [ ] 6.1 TDD: `PdfProvenance` и `VerificationLedger.recordPdfExport` / `isPublishablePdf(pdfHash, currentSourceHash)`: true, только если экспорт записан, `currentSourceHash` равен `sourceHash` и этот хэш проверен. Тесты: spec/domain/verification/verification-ledger.spec.ts (или существующий spec журнала). Реализация: domain/verification/pdf-provenance.ts, verification-ledger.ts
- [ ] 6.2 TDD: `ExportPdfUseCase.execute({ workspace, ledger, name })`: только docx/pptx (`UnsupportedExportKindError` с перечнем), непроверенный текущий хэш → `PdfExportNotVerifiedError` («файл требует проверки»), `RenderUnavailableError`/`RenderTimeoutError` → `PdfExportUnavailableError` («экспорт в PDF сейчас недоступен»), запись `<имя>.pdf` через рабочую папку (лимиты, замена существующего), запись происхождения; ответ `{ pdfName, sizeBytes }`. Тесты: spec/application/export-pdf.use-case.spec.ts (двойники рендера и папки из spec/support). Реализация: application/export-pdf.use-case.ts, domain/errors.ts
- [ ] 6.3 TDD: `PublishFileUseCase` для `.pdf`: публикует только при `isPublishablePdf`, иначе `PdfProvenanceError` («PDF нужно получить экспортом из проверенного файла»); остальные типы без изменений. Тесты: spec/application/publish-file.use-case.spec.ts. Реализация: publish-file.use-case.ts
- [ ] 6.4 TDD: инструмент `export_pdf(name)` у специалиста по файлам и по презентациям, регистрируется и при `scriptExecution.enabled: false`; ответ — текст с именем и размером или текст ошибки; провайдер use case в модуле. Тесты: spec/interface/agent/file-tools.spec.ts и presentation-tools.spec.ts (или существующие spec инструментов). Реализация: file-tools.ts, presentation-tools.ts, agent-files.module.ts

## 7. Скиллы: фирменный стиль по умолчанию
> track: backend
> depends: 2, 3
> specs: agent-document-skills → «Скиллы специалистов по документам»; agent-brand-style → «Фирменный стиль по умолчанию»; agent-brand-style → «Фирменные мастер-слайды»
> arch: Services/DocumentSkills
> files: backend/src/modules/agent-files/interface/agent/skills/brand/brand-style/**; backend/src/modules/agent-files/interface/agent/skills/presentations/presentation-design/**; backend/src/modules/agent-files/interface/agent/skills/files/**; backend/src/modules/agent-files/interface/agent/skills/scripts/office-scripts/**; backend/src/modules/agent-files/interface/agent/skills/design-rubric.md; backend/src/modules/agent-files/interface/agent/document-skills.ts; backend/src/modules/agent-files/interface/agent/*-prompt.ts; backend/src/modules/agent-files/interface/agent/*.capability.ts; backend/brand/BRANDBOOK.md
> frames: —

- [ ] 7.1 TDD: источник скиллов `/brand` подключается обоим специалистам всегда (и при выключенных скриптах), `brand/brand-style` входит в `requiredSkills`; без него старт падает с именем скилла. Тесты: spec/interface/agent/document-skills.spec.ts (или существующий). Реализация: document-skills.ts, files-agent.capability.ts, presentations-agent.capability.ts
- [ ] 7.2 Скилл `brand/brand-style`: `SKILL.md` = правила из `backend/brand/BRANDBOOK.md` (файл переносится, в `backend/brand` не остаётся) с frontmatter `name`/`description`; `references/synergy-brand.md` — API модуля и примеры для pptxgenjs (мастера, `masterArea`, плашки, знак), docx и exceljs. Без тестов: текст скилла; готово, когда 7.1 зелёная и скилл читается агентом
- [ ] 7.3 Скиллы оформления: `presentation-design` — фирменный стиль по умолчанию, типовые слайды только на мастерах, правила ритма, выбор мастера по смыслу слайда, `palettes.md` — «по просьбе пользователя»; `document-design`, `spreadsheet-design` — фирменный стиль по умолчанию со ссылкой на `brand-style`; `office-scripts` — модуль `synergy-brand`; `design-rubric.md` — критерий `consistency` проверяет фирменные правила и мастера; промпты специалистов — строка «по умолчанию фирменный стиль, приложенный файл не перекрашивай». Без тестов: тексты; готово, когда существующие тесты промптов и скиллов зелёные

## 8. Интеграционная проверка и документация
> track: integration
> depends: 1, 2, 3, 4, 5, 6, 7
> specs: agent-brand-style → «Фирменные мастер-слайды»; agent-pdf-export → «Экспорт в PDF»; agent-pdf-export → «Публикация PDF»
> arch: Services/ExportPdfUseCase; Services/synergy-brand masters
> files: backend/src/modules/agent-files/spec/e2e/**; backend/src/modules/agent-files/README.md; backend/CLAUDE.md; backend/brand/README.md
> frames: —

- [ ] 8.1 TDD: сквозной сценарий на настоящем `NodeScriptRunner` и двойниках рендера и модели оценки: скрипт собирает A4-презентацию на `A4_COVER` → `file_verify` → `export_pdf` → `publish_file` PDF прикладывается к ответу; PDF, записанный скриптом, публикация отклоняет; экспорт изменённого после проверки pptx отклоняется. Тесты: spec/e2e/brand-pdf.e2e.spec.ts
- [ ] 8.2 Документация: `agent-files/README.md` (каталог бренда, `brandRoot`, модуль `synergy-brand`, мастера, `export_pdf`, публикация PDF, шрифты и локальная установка на macOS, откат), `backend/brand/README.md` (состав каталога, как менять бренд и мастера, источник — фрейм `yeLol` в `design/design-kit.lib.pen`), раздел агентов-документов в `backend/CLAUDE.md`. Без тестов: документация. Финально: `npx vitest run src/modules/agent-files` → `npm run typecheck` → `npm run lint`

## 9. Code review
> track: review
> depends: 1, 2, 3, 4, 5, 6, 7, 8

- [ ] 9.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`)
- [ ] 9.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная
