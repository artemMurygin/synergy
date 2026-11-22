Пути: `M/` = `backend/src/modules/price-policy-rag/`. Решения — `openspec/changes/programs-catalog-load/design.md` (D1–D14). Колонки и правила 1–12 — `openspec/changes/programs-catalog-core/field-mapping.md`. Колонки таблиц — `programs-catalog-core/design.md` D5, шаблон `summary` — там же, D9/D10. Схему БД не менять: сущности и поля утверждены.

## 1. backend, домен: контракты загрузчика, порты и фикстуры
> track: backend
> depends: —
> specs: programs-catalog-load → «Разбор строк по ID поля»; programs-catalog-load → «Валидация перед записью»
> arch: Entities/CatalogPlan; Entities/SourceRecord; Value Objects/SourceCell; Value Objects/SourceGrid; Value Objects/CatalogWarning; Value Objects/CatalogValidationError; Services/CatalogDictionaryCodes; Services/CatalogSourcePort; Services/CatalogStorePort; Services/EmbeddingClientPort
> files: M/domain/catalog-source.ts; M/domain/catalog-plan.ts; M/domain/errors.ts; M/domain/catalog-dictionary-codes.ts; M/domain/catalog-dictionary-codes.spec.ts; M/domain/ports/*.port.ts; M/application/test-doubles.ts; M/application/fixtures/*.grid.json

- [ ] 1.1 Типы и порты, без тестов: только объявления типов и абстрактных классов-портов. Сигнатуры — architecture.md, «Method Signatures».
  - `M/domain/catalog-source.ts`: `SourceCell { value: string; links: readonly { text: string; url: string }[] }`, `SourceGrid`, `SourceRecord`.
  - `M/domain/catalog-plan.ts`: строки 10 таблиц с полями из `programs-catalog-core` design.md D5; ссылки на справочники — по `code`, UUID — строкой. Плюс `CatalogPlan`, `CatalogWarning` (виды — architecture.md, Value Objects), `TableCounts` по `CATALOG_TABLES` (design.md D9).
  - `M/domain/errors.ts`: `MissingColumnsError`, `CatalogValidationFailedError` (несёт отчёт), `CatalogNotEmptyError` (несёт `TableCounts`), `EmbeddingDimensionMismatchError(model, length)`, `EmbeddingRequestError(status, retryable)`.
  - `M/domain/ports/catalog-source.port.ts`, `catalog-store.port.ts`, `embedding-client.port.ts`: имена с суффиксом `Port`, абстрактные классы как `TransactionRunnerPort`.
  - Готово, когда `npm run typecheck` и `npm run lint` в `backend/` проходят.
- [ ] 1.2 TDD: `CATALOG_DICTIONARY_CODES` — коды справочников точно как в seed `backend/db/migrations/048_catalog_dictionaries.sql`: 6 уровней, 4 базы, 24 формы, 10 видов. Тест читает SQL-файл `048` и сверяет множества кодов с константой: расхождение seed и кода ловится тестом. Тесты: `M/domain/catalog-dictionary-codes.spec.ts`. Реализация: `M/domain/catalog-dictionary-codes.ts`. Готово, когда тест green и typecheck проходит.
- [ ] 1.3 Фикстуры из реальных строк, без тестов: данные.
  - Источник — снимок `/Users/artemmurygin/.bb/thread-storage/schema-b-viz/build/grids.json`. Ключи — имена листов, значения — массив строк из `{ value, hyperlink? }`.
  - Разовым скриптом в `$TMPDIR` (не коммитить) собрать `M/application/fixtures/programs.grid.json` и `courses.grid.json` в формате `SourceGrid`: `hyperlink` → `links: [{ text: value, url: hyperlink }]`, иначе `links: []`. Первые 5 строк шапки — целиком.
  - Строки данных — по критериям design.md D14, 40–60 на лист:
    - программы: цены «10 000 $», семестровая цена `offer.hybrid.vo.price`, код направления-дата `20YY-MM-DD`, код «5.2.6», код «13.03.02/ 38.03.01», ПРГ-0563…0566 (без уровня), 2 программы без `org.name`, `tf`, `distance` с `offer.distance.job_guarantee_surcharge`, флаг «11 кл», вариант без флага, но с ценой; проекты «Квалификация» — по факультету, без факультета, с несовпавшим факультетом, «Python для начинающих»;
    - курсы: «200к», «1 000 000 руб. (год)», «130.000», «15 000-60 000», тройная форма «Семейная…», `МВА`, строки с `offer.basic|optima|premium`, `product.tariff`; 2–3 группы реестра (`service.batch = 1b-10-short-courses`) целиком по 5+ строк с разными формой (`ДО` и «ДО: самостоятельное изучение») и направлением; 2 строки «Вокал» (`1b-06-basta`).
  - `M/application/fixtures/qualification.grid.json` — 8 выдуманных строк по структуре листа «МБ квалификация» (design.md D4, заголовок «Демо-доступ\nhttps://do.synergy.ru »). Факультеты и названия — как в программах-фикстурах, чтобы проверить все исходы D7. В «Демо-доступ» — «Логин: demo@example.com\nПароль: fake-password». В «Презентация», «Учебный план», «Бриф» — `links` с выдуманными URL `https://drive.google.com/file/d/test-*`. Реальных логинов и паролей в репозитории быть не должно.
  - Готово, когда файлы — валидный JSON и в отчёте перечислено, какие ПРГ-/КРС- ID взяты и под какое правило.
- [ ] 1.4 Test doubles портов, без тестов: используются тестами групп 9 и 10. `M/application/test-doubles.ts`:
  - `InMemoryCatalogSource` — гриды из фикстур;
  - `InMemoryCatalogStore` — хранит план, умеет `CatalogNotEmptyError`, эмбеддинги в памяти;
  - `FakeEmbeddingClient` — детерминированные векторы длины 1536 и сценарий ошибок по номеру вызова.

  Готово, когда typecheck и lint проходят.

## 2. backend, домен: нормализаторы значений
> track: backend
> depends: 1
> specs: programs-catalog-load → «Нормализация значений»
> arch: Services/normalization (функции); Value Objects/ParsedPrice
> files: M/domain/normalization/**

- [ ] 2.1 TDD: пусто и цены (design.md D5, N1, N2, N2a).
  - `normalizeEmpty`: `''`, `-`, `—`, `–`, пробелы и NBSP → null.
  - `parsePrice`:
    - `«159 500»` → 159500;
    - NBSP и `U+202F` между разрядами;
    - `«200к»` → 200000;
    - `«1 000 000 руб. (год)»` → 1000000 с note «год»;
    - `«130.000»` → 130000;
    - `«82 404,50»` → 82404.5;
    - `«р.»`, `«₽»`, `«руб.»` отрезаются;
    - unparsed: `«15 000-60 000»`, `«10 000 $»`, `«7 сем - 90 000\n8-й сем - 540 000»`.

  Тесты: `M/domain/normalization/price.spec.ts`. Реализация: `price.ts`, `empty-value.ts`. Готово, когда тесты green и typecheck проходит.
- [ ] 2.2 TDD: код направления (N3, N3a, N3b): `2002-03-09` → `09.03.02`; `38.03.01` и `5.2.6` — как есть без предупреждения; `13.03.02/ 38.03.01` — как есть с предупреждением `direction_code`; пусто → null. Тесты: `M/domain/normalization/direction-code.spec.ts`. Реализация: `direction-code.ts`. Готово, когда тесты green и typecheck проходит.
- [ ] 2.3 TDD: справочные значения (N4–N8).
  - `mapProgramLevel`: 6 кодов как есть, иное → unknown.
  - `mapCourseKind`: `МВА` (кириллица) → `MBA`, 10 кодов `course_kinds`, иное → unknown.
  - `mapCourseFormat`: все 19 строк таблицы «Формы обучения курсов» `field-mapping.md` → коды; тройная строка → 3 кода; описание длиннее названия формы (Live-формат, «Формат обучения ДО:\n…») → note; иное → unknown.
  - `isOfferFlagSet`: любой непустой (`Да`, `да`, `11 кл`).
  - `parseStateSupport`: `+` → true.

  Тесты: `M/domain/normalization/dictionary-values.spec.ts`. Реализация: `dictionary-values.ts`. Готово, когда тесты green и typecheck проходит.
- [ ] 2.4 TDD: материалы и `notes` (правило 9, правило 10, design.md D3).
  - `formatMaterialLinks(cell, label)`:
    - одна ссылка с подписью `#`, «Скачать УП» или подписью, равной `label`, → только URL;
    - несколько ссылок → «подпись: URL» через `\n`;
    - без ссылок → текст;
    - «Нет ссылки в реестре» без ссылки → null.
  - `buildNotes(entries)` → строки «подпись: значение» в порядке входа, пустые пропускаются, все пустые → null.

  Тесты: `M/domain/normalization/material-links.spec.ts`, `notes.spec.ts`. Реализация: `material-links.ts`, `notes.ts`. Готово, когда тесты green и typecheck проходит.

## 3. backend, application: разбор листов
> track: backend
> depends: 1
> specs: programs-catalog-load → «Разбор строк по ID поля»; programs-catalog-load → «Источники данных»
> arch: Services/parseSheet / parseQualificationSheet; Services/OrganisationRegistry, IdGenerator; Entities/SourceRecord
> files: M/application/parse-sheet.ts; M/application/parse-sheet.spec.ts; M/application/sheet-specs.ts; M/application/organisation-registry.ts; M/application/organisation-registry.spec.ts; M/application/id-generator.ts

- [ ] 3.1 TDD: `parseSheet(grid, spec)` для листов сводной (design.md D4).
  - ID поля — из строки 5, подпись — из строки 4, данные — с 6-й строки. `sourceId` — `program.id` / `product.id`.
  - Строки с пустым ID пропускаются и считаются.
  - Перестановка колонок в фикстуре не меняет результат.
  - Нет обязательного ID → `MissingColumnsError` с листом и списком ID. Обязательные ID — переносимые из маппинга плюс `service.batch` у курсов.
  - Неизвестные ID → `unknownColumns`.

  `sheet-specs.ts` — имена листов, ID книг, списки обязательных ID. Тесты: `M/application/parse-sheet.spec.ts` на `programs.grid.json` / `courses.grid.json`. Реализация: `parse-sheet.ts`, `sheet-specs.ts`. Готово, когда тесты green и typecheck проходит.
- [ ] 3.2 TDD: `parseQualificationSheet(grid)`.
  - Заголовки первой строки сравниваются нормализованно, текст после перевода строки отбрасывается. «Речевой модуль вход» и «Речевой модуль (вход)» — одна колонка.
  - Пустые строки пропускаются.
  - Колонка «Демо-доступ» не попадает в записи: тест ищет «Логин» и «fake-password» в сериализованном результате и не находит.
  - Нет колонки «Название» → `MissingColumnsError`.

  Тесты: тот же spec, фикстура `qualification.grid.json`. Реализация: `parse-sheet.ts`. Готово, когда тесты green и typecheck проходит.
- [ ] 3.3 TDD: общие помощники маппинга для групп 4 и 5, которые идут параллельно и не должны их дублировать.
  - `IdGenerator` (`() => string`, по умолчанию `randomUUID`; в тестах — счётчик) — `M/application/id-generator.ts`.
  - `OrganisationRegistry` — `M/application/organisation-registry.ts`:
    - `idOf(name)` создаёт или возвращает организацию по точному имени после обрезки (правило 8, N10); пустое имя → null;
    - `setNotes(name, text)` — первый текст, разный повторный → предупреждение `org_about`;
    - `rows()` — `OrganisationRow[]` в порядке появления.

  Тесты: `M/application/organisation-registry.spec.ts` (одно имя из двух листов — одна организация; разные «О вузе» → предупреждение). Готово, когда тесты green и typecheck проходит.

## 4. backend, application: маппинг программ и проектов «Квалификация»
> track: backend
> depends: 2, 3
> specs: programs-catalog-load → «Нормализация значений»; programs-catalog-load → «Варианты и цены программ»; programs-catalog-load → «Связь программы с проектом «Квалификация»»
> arch: Services/mapPrograms; Services/mapQualificationProjects / linkQualificationProject
> files: M/application/map-programs.ts; M/application/map-programs.spec.ts; M/application/map-qualification-projects.ts; M/application/map-qualification-projects.spec.ts

- [ ] 4.1 TDD: `mapQualificationProjects` — 11 полей `qualification_project`: цена по `parsePrice`, материалы по `formatMaterialLinks` из `links`, без «Демо-доступ». `linkQualificationProject(program, projects)` — правило design.md D7:
  - название нормализовано по правилу 4;
  - факультет программы — до « м. » / « г. », точное равенство после нормализации;
  - единственный проект с названием — связь без проверки факультета;
  - иначе null и предупреждение `qualification_link` с причиной «нет факультета», «факультет не совпал» или «нет проекта».

  Вхождение подстроки запрещено: тест «Факультет Бизнеса» против «ФАКУЛЬТЕТ МЕЖДУНАРОДНОГО БИЗНЕСА м. …» → нет связи. UUID — через `IdGenerator` из группы 3. Тесты: `M/application/map-qualification-projects.spec.ts`. Реализация: `map-qualification-projects.ts`. Готово, когда тесты green и typecheck проходит.
- [ ] 4.2 TDD: программы, организации, `program_info`.
  - Поля `programs` по таблице «Программа и организация» маппинга. `direction_code` — по N3, `has_government_support` — по N6, `program_level_code` — по N4 (неизвестный → null, исходник в `notes` и предупреждение).
  - `notes` — 7 колонок маппинга с подписями строки 4.
  - Организации — `org.name` через `OrganisationRegistry` (группа 3). `content.org_about` → `registry.setNotes`.
  - `program_info`: 15 разделов; одинаковые наборы — одна запись; все разделы пусты → `program_info_id` null.
  - Программа без специальности и направления → предупреждение `untitled_program`.

  Тесты: `M/application/map-programs.spec.ts` на `programs.grid.json`. Реализация: `map-programs.ts`. Готово, когда тесты green и typecheck проходит.
- [ ] 4.3 TDD: варианты и цены программ (правило 3, таблица «Варианты обучения и цены» маппинга).
  - Пара «форма × база» из ID колонки → вариант, если непуст флаг пары или заполнены её цена, срок или примечание. Флаг формы без базы вариант не создаёт.
  - `tf` — без базы. `hybrid`/`vo` — текст цены в `notes` «цена: …».
  - 4 вида цен → `offer_prices` (`first_year`/`next_years` × `standard`/`job_guarantee`). Unparsed-цена → `notes` «цена: …» и предупреждение `price`.
  - `duration_with_po` и `note` → `notes` варианта. `offer.distance.job_guarantee_surcharge` → `notes` всех вариантов `distance` программы.
  - Порядок вариантов — порядок колонок листа.

  Тесты: `M/application/map-programs.spec.ts` (сценарии spec «Вариант по данным без флага», «Форма без базы», «Цена в долларах»). Реализация: `map-programs.ts`. Готово, когда тесты green и typecheck проходит.

## 5. backend, application: склейка и маппинг курсов
> track: backend
> depends: 2, 3
> specs: programs-catalog-load → «Склейка курсов реестра короткосрочных курсов»; programs-catalog-load → «Нормализация значений»
> arch: Services/mapCourses / glueShortCourses
> files: M/application/glue-short-courses.ts; M/application/glue-short-courses.spec.ts; M/application/map-courses.ts; M/application/map-courses.spec.ts

- [ ] 5.1 TDD: `glueShortCourses(records)` — design.md D6.
  - Склеиваются только строки с `service.batch = 1b-10-short-courses`.
  - Ключ — нормализованное название (правило 4), подгруппы — по (число `product.price`, нормализованный `product.duration`). Больше одной подгруппы → `conflicts`.
  - Строки вне реестра — по одной. Группы вне реестра с одинаковыми названием, ценой и сроком → `possibleDuplicates` без склейки (фикстура «Вокал»).

  Тесты: `M/application/glue-short-courses.spec.ts`. Реализация: `glue-short-courses.ts`. Готово, когда тесты green и typecheck проходит.
- [ ] 5.2 TDD: курсы, `course_info`, `notes`.
  - Поля `courses` по маппингу. `course_kind_code` — по N7. Организация — `product.holder` через тот же экземпляр `OrganisationRegistry` (группа 3), что и у программ: `mapCourses` принимает реестр параметром.
  - Слияние склеенной группы (D6): разные непустые значения однострочных полей — через `; `, разделов `course_info` — через пустую строку, без повторов, в порядке строк. Вид — первое непустое, расхождение → предупреждение.
  - `course_info.about` = `product.description` + `content.about` + `content.accent` через пустую строку; `advantages` = `content.advantages` + `product.material.utp`. Остальные — по маппингу.
  - `notes` курса — 22 колонки списка «В `courses.notes`».

  Тесты: `M/application/map-courses.spec.ts`. Реализация: `map-courses.ts`. Готово, когда тесты green и typecheck проходит.
- [ ] 5.3 TDD: варианты и цены курсов.
  - `default` — если заполнена любая из 3 цен строки, или (нет тарифов и заполнены срок, часы или форма).
  - Тарифы `basic`/`optima`/`premium` — если заполнены `price_base` или `hours`. Форма и срок — из строки.
  - Форма по N8: тройная → 3 варианта; note формы → `notes` варианта. У склеенной группы каждая разная форма — свой `default`; пустая форма не даёт варианта, если есть заполненная.
  - `product.tariff` → `notes` варианта `default`.
  - Цены `full`/`installment`/`lump_sum` по N2/N2a; unparsed → `notes` и предупреждение.

  Тесты: `M/application/map-courses.spec.ts`. Реализация: `map-courses.ts`. Готово, когда тесты green и typecheck проходит.

## 6. backend, application: план, валидация, поисковые документы, отчёт
> track: backend
> depends: 4, 5
> specs: programs-catalog-load → «Валидация перед записью»; programs-catalog-load → «Поисковые документы»; programs-catalog-load → «Отчёт загрузки»
> arch: Services/validateCatalogPlan; Services/buildSearchDocuments; Services/buildLoadReport; Entities/SearchDocumentDraft; Entities/LoadReport; Entities/CatalogPlan
> files: M/application/build-catalog-plan.ts; M/application/validate-catalog-plan.ts; M/application/validate-catalog-plan.spec.ts; M/domain/search-document.ts; M/domain/search-document.spec.ts; M/application/build-load-report.ts; M/application/build-load-report.spec.ts; M/domain/load-report.ts

- [ ] 6.1 TDD: `buildCatalogPlan(parsed, ids)` создаёт один `OrganisationRegistry`, вызывает маппинг проектов, программ и курсов (группы 4, 5) и собирает `CatalogPlan`. `validateCatalogPlan(plan)` — таблица design.md D8: блокирующие ошибки (пустые обязательные поля, суммы вне `[0; 9 999 999 999.99]`, часы не целое > 0, дубли по 6 уникальностям, код вне `CATALOG_DICTIONARY_CODES`, пустой `summary`) с ID строк источника; предупреждения собираются из частей плана. Тесты: `M/application/validate-catalog-plan.spec.ts` (сценарий spec «Дубль варианта» и по одному на каждый вид ошибки). Реализация: `build-catalog-plan.ts`, `validate-catalog-plan.ts`. Готово, когда тесты green и typecheck проходит.
- [ ] 6.2 TDD: `buildSearchDocuments(plan)` и `contentHashOf(summary)` по шаблону `programs-catalog-core` design.md D9 и уточнениям design.md D10:
  - пустые строки опускаются;
  - порядок вариантов, формат сумм, тарифы по-русски, заголовки разделов;
  - `notes` не входят;
  - хеш — SHA-256 hex от текста с `\n` и без хвостовых пробелов.

  Тесты: точный `summary` одной программы и одного курса из фикстур (эталон в тесте); один план → одинаковые документы дважды; строка из `notes` отсутствует; `contentHashOf('a \r\nb')` = `contentHashOf('a\nb')`. Тесты: `M/domain/search-document.spec.ts`. Реализация: `M/domain/search-document.ts`. Готово, когда тесты green и typecheck проходит.
- [ ] 6.3 TDD: `buildLoadReport` — состав spec «Отчёт загрузки»:
  - счётчики по `CATALOG_TABLES`: план, а в реальном прогоне ещё и записано;
  - сверка: строк программ ↔ программ в плане; строк курсов → курсов после склейки и число групп;
  - нераспознанные значения по видам: значение, число, до 10 `sourceId`;
  - конфликты склейки, возможные дубли, ошибки, итог эмбеддингов;
  - `formatReportSummary(report)` — текст для консоли (таблица и топ-10 по видам).

  Тест: в отчёте на фикстуре `qualification.grid.json` нет «Логин» и «fake-password». Тесты: `M/application/build-load-report.spec.ts`. Реализация: `build-load-report.ts`, `M/domain/load-report.ts`. Готово, когда тесты green и typecheck проходит.

## 7. backend, persistence: Slonik-хранилище каталога
> track: backend
> depends: 1
> specs: programs-catalog-load → «Запись только в пустые таблицы»; programs-catalog-load → «Перезаливка `--replace`»; programs-catalog-embeddings → «Переиспользование эмбеддингов при перезаливке»; programs-catalog-embeddings → «Расчёт только недостающих эмбеддингов»
> arch: Services/CatalogStore; Services/CatalogStorePort
> files: M/infrastructure/persistence/catalog-store.ts; M/infrastructure/persistence/catalog-store.spec.ts

- [ ] 7.1 TDD (реальная БД): `CatalogStore.writePlan(plan, { replace: false, embeddingModel })` (design.md D9):
  - одна `pool.transaction`, `pg_advisory_xact_lock(hashtext('catalog-load'))`;
  - проверка пустоты 11 таблиц → `CatalogNotEmptyError` с числами;
  - коды справочников → id из БД; код, которого нет в БД, → ошибка;
  - вставки `sql.unnest` пачками до 1000 в порядке FK.

  Тесты — своя база через `PROGRAMS_ETL_TEST_ADMIN_URL` и `migrate()`, `describe.skipIf`, шаблон `backend/src/database/postgres/catalog-search-documents-migration.spec.ts`. План — маленький, собран в тесте вручную. Сценарии:
  - пустая БД → все таблицы заполнены, справочники не изменились (`count(*)` до и после);
  - вторая запись → `CatalogNotEmptyError`, данные прежние;
  - ошибка посреди записи (план с ценой, нарушающей CHECK) → ни одна таблица не изменилась.

  Тесты: `M/infrastructure/persistence/catalog-store.spec.ts`. Реализация: `catalog-store.ts`. Готово, когда тесты green на `PROGRAMS_ETL_TEST_ADMIN_URL=postgresql://audit:audit@127.0.0.1:5433/postgres` и typecheck проходит.
- [ ] 7.2 TDD (реальная БД): `replace: true` — в той же транзакции:
  - прочитать `content_hash, embedding_model, embedding` непустых эмбеддингов;
  - `TRUNCATE` 11 таблиц одним оператором без `CASCADE`;
  - записать план;
  - перенести эмбеддинг документам с тем же `content_hash` и `embedding_model = embeddingModel`.

  Тесты:
  - после `--replace` в таблицах только новый план;
  - документ с прежним хешем получил прежний вектор, с новым хешем — `embedding IS NULL`;
  - эмбеддинг другой модели не перенесён;
  - справочники не изменились;
  - результат `reusedEmbeddings` верен.

  Тесты: тот же spec. Реализация: `catalog-store.ts`. Готово, когда тесты green и typecheck проходит.
- [ ] 7.3 TDD (реальная БД):
  - `findDocumentsWithoutEmbedding(model)` → `embedding IS NULL OR embedding_model IS DISTINCT FROM $model`, сортировка `(owner_type, owner_id)`;
  - `saveEmbeddings(model, items)` → `UPDATE … SET embedding, embedding_model, updated_at = now() WHERE owner_type, owner_id AND content_hash = $hash` одной транзакцией на вызов, возвращает число обновлённых. Документ со сменившимся хешем не обновляется;
  - `countCatalogRows()`.

  Тесты: тот же spec. Реализация: `catalog-store.ts`. Готово, когда тесты green и typecheck проходит.

## 8. backend, infrastructure: клиент эмбеддингов OpenRouter и env
> track: backend
> depends: 1
> specs: programs-catalog-embeddings → «Модель и размерность эмбеддингов»; programs-catalog-embeddings → «Батчи, повторы и частичный сбой»; programs-catalog-embeddings → «Тесты без реальных вызовов»
> arch: Services/EmbeddingClient; Services/EmbeddingClientPort
> files: M/infrastructure/openrouter/embedding-client.ts; M/infrastructure/openrouter/embedding-client.spec.ts; backend/src/shared/config/env.schema.ts; backend/.env.example

- [ ] 8.1 TDD: `EmbeddingClient implements EmbeddingClientPort` (design.md D11). Конструктор: `{ baseUrl, apiKey, model, fetchImpl, sleep, random }` — `sleep` и `random` подменяются в тестах. Тесты на мок `fetch`, реальных вызовов нет:
  - `POST {baseUrl}/embeddings`, заголовок `Authorization: Bearer`, тело `{ model, input, dimensions: 1536, encoding_format: 'float' }`;
  - ответ проверяется Zod, векторы упорядочены по `index`, `totalTokens` = `usage.total_tokens`;
  - вектор длины 1024 → `EmbeddingDimensionMismatchError` с моделью и длиной;
  - 429 с `Retry-After: 2`, затем 200 → успех, пауза ≥ 2000 мс;
  - 503 ×5 → ошибка после 5 попыток, паузы 1/2/4/8 с ±20%;
  - 402 и 401 → ошибка без повтора;
  - таймаут 60 с через `AbortSignal` → повтор;
  - ключ не попадает в текст ошибок.

  Тесты: `M/infrastructure/openrouter/embedding-client.spec.ts`. Реализация: `embedding-client.ts`. Готово, когда тесты green и typecheck проходит.
- [ ] 8.2 TDD: env. В `backend/src/shared/config/env.schema.ts` добавить `CATALOG_EMBEDDING_MODEL: z.string().min(1).default('qwen/qwen3-embedding-8b')` (design.md D12, D13). В `backend/.env.example` — строку с комментарием «модель эмбеддингов каталога через OpenRouter (OPENROUTER_API_KEY), выбор — design.md programs-catalog-load D13». Тест: `validateEnv` без переменной даёт значение по умолчанию, с переменной — её. Тест — в существующем spec схемы env, если он есть (найти `env.schema*.spec.ts` в `backend/src/shared/config/`), иначе `env.schema.catalog.spec.ts` рядом. Готово, когда тесты green, typecheck и lint проходят.

## 9. backend, application: use cases загрузки и эмбеддингов
> track: backend
> depends: 6
> specs: programs-catalog-load → «Пробный прогон `--dry-run`»; programs-catalog-load → «Запись только в пустые таблицы»; programs-catalog-load → «Отчёт загрузки»; programs-catalog-embeddings → «Расчёт только недостающих эмбеддингов»; programs-catalog-embeddings → «Батчи, повторы и частичный сбой»; programs-catalog-embeddings → «Досчёт `--embeddings-only`»
> arch: Services/LoadCatalogUseCase; Services/ComputeEmbeddingsUseCase
> files: M/application/use-cases/load-catalog.use-case.ts; M/application/use-cases/load-catalog.use-case.spec.ts; M/application/use-cases/compute-embeddings.use-case.ts; M/application/use-cases/compute-embeddings.use-case.spec.ts

- [ ] 9.1 TDD: `LoadCatalogUseCase.execute({ mode, skipEmbeddings })` — пайплайн design.md D2 на doubles из `test-doubles.ts`:
  - `dry-run` → отчёт с планом, `writePlan` не вызван;
  - есть блокирующие ошибки → `CatalogValidationFailedError` с отчётом, `writePlan` не вызван;
  - `load` → `writePlan(replace: false)`, в отчёте `written`;
  - `CatalogNotEmptyError` из хранилища пробрасывается;
  - `replace` → `writePlan(replace: true)`, `reusedEmbeddings` в отчёте.

  Эмбеддинги use case загрузки не считает: это делает CLI отдельным use case. Тесты: `M/application/use-cases/load-catalog.use-case.spec.ts`. Реализация: `load-catalog.use-case.ts`. Готово, когда тесты green и typecheck проходит.
- [ ] 9.2 TDD: `ComputeEmbeddingsUseCase.execute({ model })` (design.md D11):
  - документы без эмбеддинга текущей модели — батчами по 32;
  - `summary` > 24 000 символов — пропуск с ошибкой в итоге;
  - запись батча сразу после ответа;
  - ошибка батча → остановка, итог `{ computed, remaining, totalTokens, error }`, ранее записанные остаются;
  - нет документов → 0 вызовов клиента.

  Тесты на `InMemoryCatalogStore` + `FakeEmbeddingClient`: 70 документов → 3 вызова (32/32/6); сбой на 2-м вызове → `computed` 32, `remaining` 38; повторный запуск досчитывает остаток. Тесты: `M/application/use-cases/compute-embeddings.use-case.spec.ts`. Реализация: `compute-embeddings.use-case.ts`. Готово, когда тесты green и typecheck проходит.

## 10. backend, scripts: чтение Google со ссылками, адаптер источника, CLI `catalog:load`
> track: backend
> depends: 7, 8, 9
> specs: programs-catalog-load → «Запуск загрузчика из командной строки»; programs-catalog-load → «Источники данных»; programs-catalog-load → «Отчёт загрузки»; programs-catalog-embeddings → «Модель и размерность эмбеддингов»; programs-catalog-embeddings → «Досчёт `--embeddings-only`»
> arch: Services/GoogleSheetsGateway.readGrid (existing); Services/SheetCatalogSource; Services/catalog-load CLI
> files: backend/scripts/programs-unified/google-sheets-gateway.ts; backend/scripts/programs-unified/google-sheets-gateway.spec.ts; backend/scripts/programs-unified/sheet-merge.ts; backend/scripts/catalog-load/**; backend/package.json; backend/.gitignore

- [ ] 10.1 TDD: `GoogleSheetsGateway.readGrid` — в `fields` добавить `textFormatRuns(startIndex,format/link/uri)` и `chipRuns(startIndex,chip/richLinkProperties/uri)`. Ячейка `SheetGrid` (тип в `sheet-merge.ts`) получает необязательное `links?: { text: string; url: string }[]`: фрагмент от `startIndex` до следующего run, только runs с URL. `value` и `hyperlink` не меняются. Тесты в `google-sheets-gateway.spec.ts` на подменённом `fetch`:
  - chip без `hyperlink` → `links` с URL;
  - два link-run в «Презентация\nУчебный план» → две ссылки с подписями;
  - запрос содержит новые `fields`.

  Затем прогнать все `backend/scripts/programs-unified/*.spec.ts` — должны остаться green. Готово, когда тесты green.
- [ ] 10.2 TDD: `SheetCatalogSource implements CatalogSourcePort` (`backend/scripts/catalog-load/sheet-catalog-source.ts`):
  - читает «Программы (новая шапка)» и «Курсы и ДПО (новая шапка)» книги `1uHnEo8FusfoCwIveHuWWb1SmYrv00---xwj_2vkhE9Q` и «МБ квалификация» книги `1FxBtRN2BJZ9ZJI9Z2o9rstFtM2mAxs6XcZejdZ-1gnQ` (имена и ID — из `M/application/sheet-specs.ts`);
  - переводит ячейки в `SourceCell`: `links` из gateway, иначе из `hyperlink`;
  - для «МБ квалификация» вырезает колонку «Демо-доступ» по заголовку до возврата.

  Тесты на подменённом `GridReader`: «Демо-доступ» отсутствует в результате, ссылки перенесены. Тесты: `backend/scripts/catalog-load/sheet-catalog-source.spec.ts`. Готово, когда тесты green.
- [ ] 10.3 TDD: CLI (design.md D12). `args.ts`: `parseCatalogLoadArgs(argv)` — 4 флага; неизвестный флаг и `--embeddings-only` вместе с `--dry-run`/`--replace`/`--skip-embeddings` → ошибка со списком допустимых. `cli.ts`: `runCatalogLoad(argv, deps)` возвращает код выхода:
  - 0 — успех;
  - 1 — валидация, источник, БД, эмбеддинги, нет `OPENROUTER_API_KEY` при нужных эмбеддингах (данные уже записаны, сообщение про `--embeddings-only`);
  - 2 — `CatalogNotEmptyError` с подсказкой `--replace`.

  Ещё `runCatalogLoad`:
  - пишет отчёт в `backend/src/modules/price-policy-rag/data/catalog-load/<ISO>-<режим>.json` и сводку в консоль;
  - для `--dry-run` не создаёт пул БД и клиент OpenRouter.

  `main()`: `process.loadEnvFile(backend/.env)`, `validateEnv(process.env)`, `serviceAccountTokenProvider(env.GOOGLE_SERVICE_ACCOUNT_KEY_FILE, BACKEND_DIR)`, `createPool(env.POSTGRES_URL)`, `EmbeddingClient` с `OPENROUTER_BASE_URL`/`OPENROUTER_API_KEY`/`CATALOG_EMBEDDING_MODEL`.

  В `backend/package.json`: `"catalog:load": "node --use-env-proxy --import tsx scripts/catalog-load/cli.ts"`. В `backend/.gitignore`: `src/modules/price-policy-rag/data/catalog-load/`.

  Тесты `backend/scripts/catalog-load/cli.spec.ts` на подменённых deps (doubles из `M/application/test-doubles.ts`): все коды выхода, `--dry-run` без БД, отчёт записан во временный каталог. Готово, когда тесты green и `git check-ignore backend/src/modules/price-policy-rag/data/catalog-load/x.json` срабатывает.

## 11. Интеграционная проверка и документация
> track: integration
> depends: 10
> specs: programs-catalog-load → «Запись только в пустые таблицы»; programs-catalog-load → «Перезаливка `--replace`»; programs-catalog-load → «Поисковые документы»; programs-catalog-embeddings → «Переиспользование эмбеддингов при перезаливке»
> arch: Services/LoadCatalogUseCase; Services/ComputeEmbeddingsUseCase; Services/CatalogStore
> files: M/load-catalog.integration.spec.ts; backend/CLAUDE.md

- [ ] 11.1 TDD: сквозной тест `M/load-catalog.integration.spec.ts` на реальной ParadeDB (`PROGRAMS_ETL_TEST_ADMIN_URL`, своя база, `migrate()`, `describe.skipIf`): фикстуры через `InMemoryCatalogSource` → `LoadCatalogUseCase` → `CatalogStore` → `ComputeEmbeddingsUseCase` с `FakeEmbeddingClient`. Проверки:
  - число строк по таблицам равно счётчикам отчёта;
  - у всех `search_documents` есть эмбеддинг и модель;
  - BM25-поиск `summary ||| '<слово из названия курса>'` находит курс;
  - второй `load` → `CatalogNotEmptyError`;
  - `replace` того же источника → `summary`/`content_hash` совпадают с первым прогоном, `FakeEmbeddingClient` не вызван ни разу (всё переиспользовано);
  - справочники не изменились.

  Готово, когда тест green на `PROGRAMS_ETL_TEST_ADMIN_URL=postgresql://audit:audit@127.0.0.1:5433/postgres`.
- [ ] 11.2 Документация, без тестов. В `backend/CLAUDE.md`, в раздел «Каталог программ (`price-policy-rag`)», добавить подраздел «Загрузчик»:
  - команда и 4 флага, коды выхода;
  - где отчёт;
  - `CATALOG_EMBEDDING_MODEL`;
  - порядок первого запуска (`--dry-run` → выбор модели → запись или `--skip-embeddings` + `--embeddings-only`);
  - что справочники не трогаются;
  - ссылка на `openspec/changes/programs-catalog-load/design.md`.

  Строку «Код приложения не создаётся…» заменить актуальной. Готово, когда в файле нет ссылок на несуществующие пути.

## 12. Ручной прогон `--dry-run` на реальной таблице
> track: integration
> depends: 11
> specs: programs-catalog-load → «Пробный прогон `--dry-run`»; programs-catalog-load → «Отчёт загрузки»; programs-catalog-load → «Источники данных»
> arch: Services/catalog-load CLI
> files: —

- [ ] 12.1 Прогон, без тестов: проверка на реальных данных. В `backend/` выполнить `npm run catalog:load -- --dry-run`.
  - Нужна сеть к `oauth2.googleapis.com` и `sheets.googleapis.com` (сервисный аккаунт `backend/google-sheets-secret.json` через `GOOGLE_SERVICE_ACCOUNT_KEY_FILE`). БД и OpenRouter не нужны.
  - **Запрещено**: запуск без `--dry-run`, `--replace`, `--embeddings-only` и любые вызовы OpenRouter. Реальную запись и платные эмбеддинги запускает пользователь сам.
  - В notes группы:
    - код выхода;
    - путь к JSON-отчёту;
    - таблица «таблица: план»;
    - сверка: программ 581 ожидаемо, курсов около 460, групп склейки около 130;
    - топ нераспознанных значений по видам;
    - связи с проектом «Квалификация»: сколько найдено, сколько нет по причинам;
    - конфликты склейки и возможные дубли;
    - сколько ячеек материалов осталось без ссылки после D3.
  - Сравнить с ожиданиями design.md D5. Каждое расхождение больше 5% или новый вид нераспознанных значений — отдельный пункт `questions`. Код загрузчика ради подгонки чисел не менять.
  - Готово, когда отчёт приложен к итогу группы, а в нём нет строк «Логин»/«Пароль» (`grep -c` по JSON-отчёту = 0).

## 13. Code review
> track: review
> depends: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12

- [ ] 13.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`)
- [ ] 13.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная
