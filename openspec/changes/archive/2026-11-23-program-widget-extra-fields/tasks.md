## 1. backend: поля первичного подбора в карточке `search_catalog`
> track: backend
> depends: —
> specs: programs-catalog-search → «Карточка в выдаче»
> arch: Value Objects/CardData; Value Objects/RawProgramCardDetails; Value Objects/ProgramCardDetails; Value Objects/CatalogCard; Services/buildProgramCardDetails; Services/CatalogSearchQuery; Services/VARIANTS_CTE, matchedCte; Services/SearchCatalogUseCase; Services/PRICE_POLICY_RAG_CONFIG, CATALOG_AGENT_CONFIG
> files: backend/src/modules/price-policy-rag/domain/search/program-card-details.ts; backend/src/modules/price-policy-rag/domain/search/program-card-details.spec.ts; backend/src/modules/price-policy-rag/domain/search/catalog-card.ts; backend/src/modules/price-policy-rag/infrastructure/persistence/catalog-search-sql.ts; backend/src/modules/price-policy-rag/infrastructure/persistence/catalog-search-query.ts; backend/src/modules/price-policy-rag/infrastructure/persistence/catalog-search-query.spec.ts; backend/src/modules/price-policy-rag/infrastructure/persistence/catalog-search.fixtures.ts; backend/src/modules/price-policy-rag/application/use-cases/search-catalog.use-case.ts; backend/src/modules/price-policy-rag/application/use-cases/search-catalog.use-case.spec.ts; backend/src/modules/price-policy-rag/price-policy-rag.config.ts
> frames: —

Карточка курса не меняется. Новые поля лежат в необязательном объекте `details` карточки программы (design D1). Ключи ответа в snake_case: `level`, `government_support`, `direction`, `direction_code`, `specialization`, `profile`, `qualification_diploma`, `notes`, `durations`, `admission_bases`, `offer_notes`.

- [x] 1.1 TDD: `buildProgramCardDetails(raw, { notesMaxChars })` очищает значения. Пробелы по краям обрезаются. `null`, пустые и пробельные строки удаляются, как и пустые элементы списков и пустые списки. `government_support` остаётся только при `true`. `notes` и каждый элемент `offer_notes` усекаются до `notesMaxChars` с «…». Если ничего не осталось, возвращается `undefined`. Добавить `cardNotesMaxChars: 200` в `PRICE_POLICY_RAG_CONFIG`. Тесты: backend/src/modules/price-policy-rag/domain/search/program-card-details.spec.ts. Реализация: domain/search/program-card-details.ts, price-policy-rag.config.ts. Готово, когда тесты green и typecheck проходит
- [x] 1.2 TDD: SQL карточки отдаёт сырые поля программы и агрегаты подходящих вариантов. Поля программы: `pl.name`, `has_government_support`, `direction`, `direction_code`, `specialization`, `profile`, `qualification_diploma`, `programs.notes`. В `VARIANTS_CTE` добавить колонки `duration`, `base_name`, `offer_notes` (у курса `NULL`). В `matchedCte` добавить `array_agg(DISTINCT nullif(btrim(...), ''))` по ним. Сроки, базы и примечания строятся только по вариантам, прошедшим фильтры формы, базы и цены, как и цена. Сценарии: два варианта с разными сроками и одной базой; фильтр «очно» исключает заочный вариант; пробельная специализация. `loadCards` заполняет `CardData.details` (raw) только у программ. Тесты: backend/src/modules/price-policy-rag/infrastructure/persistence/catalog-search-query.spec.ts (+ фикстуры catalog-search.fixtures.ts). Реализация: catalog-search-sql.ts, catalog-search-query.ts, domain/search/catalog-card.ts. Готово, когда тесты green и typecheck проходит
- [x] 1.3 TDD: `SearchCatalogUseCase.buildCards` кладёт `details` через `buildProgramCardDetails` только в карточки программ. У курса поля `details` нет. Цена — диапазон: два варианта 180 000 и 240 000 дают «180 000–240 000 ₽ в год, первый год», равные цены дают одну сумму. Внутренний `id` и текст документа в карточку не попадают. Тесты: backend/src/modules/price-policy-rag/application/use-cases/search-catalog.use-case.spec.ts. Реализация: search-catalog.use-case.ts. Готово, когда тесты green и typecheck проходит
- [x] 1.4 TDD: форма ответа инструмента. 10 карточек программ с полными `details` (примечания на пределе длины) и фасетами укладываются в `maxToolResponseChars = 12 000` без усечения. При превышении карточки отбрасываются с конца с пометкой. Тесты: backend/src/modules/price-policy-rag/interface/agent/catalog-tool-budget.spec.ts (или catalog-tools.spec.ts, где уже проверяется `search_catalog`). Реализация: только при необходимости. Готово, когда тесты green, `npm run typecheck` и `npm run lint` проходят

## 2. backend: `get_details` — «все разделы», новые поля и разделы, без пустых значений
> track: backend
> depends: —
> specs: programs-catalog-details → «Вход инструмента деталей»; programs-catalog-details → «Состав разделов»; programs-catalog-details → «Пустые разделы и неизвестные id»
> arch: Value Objects/DetailsFields; Value Objects/CatalogDetailsRecord; Services/compactSection; Services/resolveDetailsSections; Services/CatalogDetailsQuery; Services/GetCatalogDetailsUseCase; Services/catalog-tool-schemas.ts; Services/catalog-tools.ts / catalog-tool-budget.ts; Services/PRICE_POLICY_RAG_CONFIG, CATALOG_AGENT_CONFIG
> files: backend/src/modules/price-policy-rag/domain/details/details-sections.ts; backend/src/modules/price-policy-rag/domain/details/details-sections.spec.ts; backend/src/modules/price-policy-rag/domain/details/compact-section.ts; backend/src/modules/price-policy-rag/domain/details/compact-section.spec.ts; backend/src/modules/price-policy-rag/domain/errors.ts; backend/src/modules/price-policy-rag/infrastructure/persistence/catalog-details-query.ts; backend/src/modules/price-policy-rag/infrastructure/persistence/catalog-details-query.spec.ts; backend/src/modules/price-policy-rag/application/use-cases/get-catalog-details.use-case.ts; backend/src/modules/price-policy-rag/application/use-cases/get-catalog-details.use-case.spec.ts; backend/src/modules/price-policy-rag/interface/agent/catalog-tool-schemas.ts; backend/src/modules/price-policy-rag/interface/agent/catalog-tools.ts; backend/src/modules/price-policy-rag/interface/agent/catalog-tools.spec.ts; backend/src/modules/price-policy-rag/price-policy-rag.config.ts
> frames: —

- [x] 2.1 TDD: `PROGRAM_DETAILS_SECTIONS` дополнены `goals`, `teaching_career`, `academic_degree`, `freshman_kit`. `resolveDetailsSections(entity, fields, idsCount)`: `'all'` раскрывается в `sectionsOf(entity)` с `omitEmpty = true`; `'all'` при `idsCount > 1` бросает новую `DetailsAllMultipleIdsError` (domain/errors.ts) с понятным текстом; раздел чужой сущности по-прежнему даёт `InvalidDetailsSectionError` с перечнем. Тесты: backend/src/modules/price-policy-rag/domain/details/details-sections.spec.ts. Реализация: details-sections.ts, errors.ts. Готово, когда тесты green и typecheck проходит
- [x] 2.2 TDD: `compactSection(value)` рекурсивно удаляет из объектов и списков поля с `null`, пустыми и пробельными строками. Для полностью пустого раздела возвращает `undefined`. `0` и `false` не трогает: ложный признак остаётся данными. Тесты: backend/src/modules/price-policy-rag/domain/details/compact-section.spec.ts. Реализация: compact-section.ts. Готово, когда тесты green и typecheck проходит
- [x] 2.3 TDD: `CatalogDetailsQuery.loadSections` отдаёт новые поля. В `overview` программы: `direction`, `profile`, `specialization`, `notes`, `organisation_notes`. В `overview` курса: `notes`, `organisation_notes`. Добавлены тексты `program_info` (`goals`, `teaching_career`, `academic_degree`, `freshman_kit`) в `PROGRAM_TEXT_COLUMNS`. `qualification` дополнен полями `faculty`, `intro_speech`, `notes`, `curriculum`, `presentation`. Тесты: backend/src/modules/price-policy-rag/infrastructure/persistence/catalog-details-query.spec.ts. Реализация: catalog-details-query.ts. Готово, когда тесты green и typecheck проходит
- [x] 2.4 TDD: схема входа `fields: 'all' | enum[] (1..10)`. `GetCatalogDetailsUseCase` применяет `resolveDetailsSections` и `compactSection`. В режиме `'all'` разделы без данных опускаются, при запросе раздела по имени остаётся «нет данных». `not_found` и порядок `ids` не меняются. Для `'all'` бюджет ответа `maxDetailsAllResponseChars = 20 000` (config), `overview` и `prices` не усекаются, длинные тексты усекаются с пометкой. Ошибка `'all'` с двумя id возвращается агенту текстом. Тесты: backend/src/modules/price-policy-rag/application/use-cases/get-catalog-details.use-case.spec.ts; backend/src/modules/price-policy-rag/interface/agent/catalog-tools.spec.ts. Реализация: get-catalog-details.use-case.ts, catalog-tool-schemas.ts, catalog-tools.ts, price-policy-rag.config.ts. Готово, когда тесты green, `npm run typecheck` и `npm run lint` проходят

## 3. backend: специалист по каталогу — служебные разделы данных
> track: backend
> depends: 1, 2
> specs: programs-catalog-agent → «Контракт ответа агента»
> arch: Services/CATALOG_AGENT_SYSTEM_PROMPT; Services/PRICE_POLICY_RAG_CONFIG, CATALOG_AGENT_CONFIG
> files: backend/src/modules/price-policy-rag/interface/agent/catalog-agent-prompt.ts; backend/src/modules/price-policy-rag/interface/agent/catalog-agent-prompt.spec.ts; backend/src/modules/price-policy-rag/price-policy-rag.config.ts
> frames: —

Формат служебных разделов — design D3.

- [x] 3.1 TDD: системный промпт специалиста описывает раздел «Данные списка:». Он выдаётся, только если поручение просит список структурно. В нём по одной JSON-строке `{"id","title","group","values"}` на программу или курс. `group` у программы — `details.level`, если он есть, у курса — «Курсы». Ключи `values` у программы: `organisation`, `government_support`, `direction`, `direction_code`, `specialization`, `profile`, `qualification_diploma`, `notes`, `durations`, `formats`, `admission_bases`, `offer_notes`, `price` (уровня в `values` нет). У курса: `organisation`, `course_info`, `formats`, `price`. Значения переносятся из карточки без изменений, отсутствующих полей нет, прочерков и «нет данных» нет. Тесты: backend/src/modules/price-policy-rag/interface/agent/catalog-agent-prompt.spec.ts (наличие раздела, ключей, правила `group`, запрета на прочерки). Реализация: catalog-agent-prompt.ts. Готово, когда тесты green и typecheck проходит
- [x] 3.2 TDD: промпт велит на «все сведения» об одной программе или курсе вызывать `get_details` с `fields: "all"` и выдавать раздел «Данные карточки:» одной JSON-строкой в форме props `ProgramCard`: `title`, `subtitle` с id, `fields`, `sections` с `fields` и/или `text`. Только заполненные разделы, без пересказа. «Записи:» сохраняются. Тесты: catalog-agent-prompt.spec.ts. Реализация: catalog-agent-prompt.ts. Готово, когда тесты green и typecheck проходит
- [x] 3.3 `CATALOG_AGENT_CONFIG.timeoutMs` поднят с 25 000 до 45 000 (design D10), без тестов: значение конфигурации. Готово, когда `npm run typecheck` и `npx vitest run src/modules/price-policy-rag` green

## 4. ui-kit: модель данных блоков, каталог и сообщение «Подробнее»
> track: ui-kit
> depends: —
> specs: chat-program-widgets → «Список программ»; chat-program-widgets → «Отдельный список на каждый уровень образования»; chat-program-widgets → «Малая карточка программы»; chat-program-widgets → «Карточка программы»; chat-program-widgets → «Кнопка «Подробнее»»
> arch: Hooks (model)/isEmptyCell; Hooks (model)/visibleColumns; Hooks (model)/groupRows; Hooks (model)/filledFields; Hooks (model)/toProgramListData / toProgramCardData; Hooks (model)/formatCell; Hooks (model)/detailsMessage
> files: ui-kit/src/chat/spec/program-data.ts; ui-kit/src/chat/spec/program-data.test.ts; ui-kit/src/chat/spec/cell-format.ts; ui-kit/src/chat/spec/cell-format.test.ts; ui-kit/src/chat/spec/catalog.ts; ui-kit/src/chat/spec/catalog.test.ts; ui-kit/src/chat/spec/DetailsButton.tsx; ui-kit/src/chat/spec/DetailsButton.test.tsx
> frames: —

Схема каталога только расширяется, старые сохранённые props должны оставаться валидными (design, Risks).

- [x] 4.1 TDD: `Cell = string | number | boolean | null`, у `CellFormat` новое значение `'flag'`. В `toColumn` и `toField` строки «да»/«нет» под `flag` приводятся к `true`/`false`. `isEmptyCell` считает пустыми: `undefined`, `null`, пустую или пробельную строку, строку из одного прочерка (`—`, `–`, `-`), `false`. `formatCell(true, 'flag')` даёт подпись-фолбэк, пустое даёт «—». Тесты: ui-kit/src/chat/spec/cell-format.test.ts; ui-kit/src/chat/spec/program-data.test.ts. Реализация: cell-format.ts, program-data.ts. Готово, когда тесты green и typecheck проходит
- [x] 4.2 TDD: `toProgramListData` берёт `row.group` (непустая строка). `groupRows(rows)` — группы в порядке первой записи, строки внутри группы в порядке списка, строки без группы в последней группе без названия. `visibleColumns(columns, rows)` — колонки, у которых хотя бы одна строка непустая. `filledFields(columns, row)` — непустые значения строки в порядке колонок, без ограничения числа. Тесты: ui-kit/src/chat/spec/program-data.test.ts (сценарии спеки: «Бакалавриат и магистратура» вперемешку, «Порядок групп», «Колонки по группе»). Реализация: program-data.ts. Готово, когда тесты green и typecheck проходит
- [x] 4.3 TDD: `toProgramCardData` поддерживает `sections[].text`. Поля с пустым значением отбрасываются. Секции без полей и без текста отбрасываются. Заглушка остаётся только для полей, непригодных по форме (а не просто пустых). Тесты: program-data.test.ts. Реализация: program-data.ts. Готово, когда тесты green и typecheck проходит
- [x] 4.4 TDD: каталог описывает `rows[].group` (строка), `CELL` с `boolean`, формат `flag` у колонок и полей, `sections[].text`. Старые props без новых полей проходят валидацию, неверные типы отклоняются. Тесты: ui-kit/src/chat/spec/catalog.test.ts. Реализация: catalog.ts (только схема; правила инструкции — группа 9). Готово, когда тесты green и typecheck проходит
- [x] 4.5 TDD: `detailsMessage(title, id)` даёт «Расскажи подробнее о курсе «…» (КРС-…)» для id с префиксом `КРС-`, иначе «…о программе…». Доступное имя кнопки «Подробнее о курсе «…»» / «…о программе «…»». Тесты: ui-kit/src/chat/spec/DetailsButton.test.tsx. Реализация: DetailsButton.tsx. Готово, когда тесты green, typecheck и `npm run lint` проходят

## 5. ui-kit: `ClampText`, `useOverflow`, `FlagChip`
> track: ui-kit
> depends: —
> specs: chat-program-widgets → «Малая карточка программы»; chat-program-widgets → «Карточка программы»; chat-program-widgets → «Таблица на широком экране»
> arch: UI-компоненты/ClampText; UI-компоненты/FlagChip; Hooks/useOverflow
> files: ui-kit/src/chat/spec/ClampText.tsx; ui-kit/src/chat/spec/ClampText.test.tsx; ui-kit/src/chat/spec/use-overflow.ts; ui-kit/src/chat/spec/use-overflow.test.tsx; ui-kit/src/chat/spec/FlagChip.tsx; ui-kit/src/chat/spec/FlagChip.test.tsx
> frames: zSA9B; o7TCb; nOsPl

Мастера в `design/design-kit.lib.pen` → «Чат · мастера» `YzTQt`, ряд `tnn8Q`: `Clamp Text` `zSA9B` (состояния `fits`, `collapsed`, `expanded`), `Flag Chip` `o7TCb`. Только токены UI Kit.

- [x] 5.1 TDD: `useOverflow` возвращает `{ ref, overflowing }`. `overflowing` — `scrollHeight > clientHeight`, пересчитывается через `ResizeObserver` и при смене текста, подписка снимается при размонтировании. Тесты: ui-kit/src/chat/spec/use-overflow.test.tsx (мок `ResizeObserver` и размеров). Реализация: use-overflow.ts. Готово, когда тесты green и typecheck проходит
- [x] 5.2 TDD: `ClampText({ text, lines: 2 | 4 })` обрезает текст до `lines` строк. Кнопка «ещё» есть только при переполнении. Нажатие раскрывает текст полностью и меняет кнопку на «свернуть». Кнопка — `button` с `aria-expanded`, работает с клавиатуры, цвет `accent-blue`. Тесты: ui-kit/src/chat/spec/ClampText.test.tsx. Реализация: ClampText.tsx. Вёрстка по мастеру `zSA9B` и экрану `nOsPl`, сверка с макетом в этой же задаче
- [x] 5.3 TDD: `FlagChip({ label })` показывает чип с иконкой lucide `badge-check` и подписью, без «да»; фон `success-soft`, текст `ink-80`. Тесты: ui-kit/src/chat/spec/FlagChip.test.tsx. Реализация: FlagChip.tsx. Вёрстка по мастеру `o7TCb`, сверка с макетом в этой же задаче

## 6. ui-kit: группы уровней и таблица
> track: ui-kit
> depends: 4, 5
> specs: chat-program-widgets → «Отдельный список на каждый уровень образования»; chat-program-widgets → «Таблица на широком экране»; chat-program-widgets → «Список программ»; chat-program-widgets → «Ограничение видимых строк и спойлер таблицы»
> arch: UI-компоненты/ProgramList; UI-компоненты/ProgramGroup; UI-компоненты/ProgramTable
> files: ui-kit/src/chat/spec/ProgramList.tsx; ui-kit/src/chat/spec/ProgramList.test.tsx; ui-kit/src/chat/spec/ProgramGroup.tsx; ui-kit/src/chat/spec/ProgramGroup.test.tsx; ui-kit/src/chat/spec/ProgramTable.tsx; ui-kit/src/chat/spec/ProgramTable.test.tsx
> frames: rBzjo; spHAS; CF9CB; aJPch

Заголовок группы — мастер `Program Group` `aJPch`: «<группа> · N», слот под таблицу или карусель.

- [x] 6.1 TDD: `ProgramList` делит строки через `groupRows` и рендерит `ProgramGroup` на каждую группу. Раскладка выбирается по режиму, как сейчас. Если группа одна, её заголовка нет. Группа — `role="group"` с `aria-label` по названию. «Нет данных» сохраняется для пустого списка. Тесты: ui-kit/src/chat/spec/ProgramList.test.tsx; ui-kit/src/chat/spec/ProgramGroup.test.tsx (сценарии «Бакалавриат и магистратура», «Группы в таблице», «Программы и курсы», «Порядок групп», одна группа без заголовка). Реализация: ProgramList.tsx, ProgramGroup.tsx. Вёрстка по фреймам `rBzjo`, `spHAS`, `CF9CB`, сверка с макетом в этой же задаче
- [x] 6.2 TDD: `ProgramTable` показывает только `visibleColumns` своей группы. Пустая ячейка видимой колонки даёт прочерк, `flag` — `FlagChip`, текстовые значения — `ClampText lines={2}`. Спойлер `visibleRows` работает в каждой таблице отдельно. Тесты: ui-kit/src/chat/spec/ProgramTable.test.tsx (сценарии «Колонка без значений», «Длинное примечание в ячейке», «Признак»). Реализация: ProgramTable.tsx. Вёрстка по фрейму `rBzjo`, сверка с макетом в этой же задаче
- [x] 6.3 TDD: колонка «Программа» (название и id) закреплена слева при горизонтальной прокрутке: `sticky left-0`, фон `surface`, разделитель по макету. Таблица прокручивается внутри блока, ширина чата не меняется. Тесты: ProgramTable.test.tsx (у первой колонки и её заголовка класс закрепления, у блока прокрутки `overflow-x-auto`). Реализация: ProgramTable.tsx. Вёрстка по фрейму `rBzjo` (группа «Магистратура» прокручена вправо), сверка с макетом в этой же задаче

## 7. ui-kit: карусель и мини-карточка v2
> track: ui-kit
> depends: 4, 5
> specs: chat-program-widgets → «Малая карточка программы»; chat-program-widgets → «Карусель на узком экране»; chat-program-widgets → «Отдельный список на каждый уровень образования»; chat-program-widgets → «Доступность»
> arch: UI-компоненты/ProgramCarousel / ProgramMiniCard
> files: ui-kit/src/chat/spec/ProgramCarousel.tsx; ui-kit/src/chat/spec/ProgramCarousel.test.tsx
> frames: UH1vs; hZQNC; nOsPl; xYCGk; CF9CB; VQcNd

Мини-карточка по мастеру `Program Mini Card v2` `VQcNd`: ширина 280, высота по содержимому, подпись поля 96 px, значение через `ClampText` в 2 строки, господдержка одним `FlagChip` без подписи, «Подробнее» прижата к низу.

- [x] 7.1 TDD: мини-карточка показывает `filledFields` строки (все непустые значения в порядке колонок, без лимита). Пустых подписей и прочерков нет. `flag` выводится `FlagChip` без «да». Длинное значение показывается через `ClampText lines={2}`. `MINI_CARD_FIELDS` удалён. Тесты: ui-kit/src/chat/spec/ProgramCarousel.test.tsx (сценарии «Поля малой карточки» с 6 полями, «Меньше трёх колонок», «Пустое поле не показывается», «Господдержка на карточке», «Двенадцать полей», «Длинное примечание на карточке»). Реализация: ProgramCarousel.tsx. Вёрстка по мастеру `VQcNd` и фреймам `UH1vs`, `nOsPl`, сверка с макетом в этой же задаче
- [x] 7.2 TDD: карточки ленты одной высоты: лента `items-stretch`, у карточки нет фиксированной высоты, «Подробнее» с `mt-auto`. У каждой группы своя карусель со своим `useCarouselScroll`, счётчиком «N из M» и именем «<группа>». Пролистывание одной карусели не двигает другую. Тесты: ProgramCarousel.test.tsx; ProgramList.test.tsx (сценарий «Положение карусели в группе»). Реализация: ProgramCarousel.tsx. Вёрстка по фреймам `hZQNC`, `CF9CB`, `xYCGk`, сверка с макетом в этой же задаче

## 8. ui-kit: полная карточка «Подробнее»
> track: ui-kit
> depends: 4, 5
> specs: chat-program-widgets → «Карточка программы»
> arch: UI-компоненты/ProgramCard
> files: ui-kit/src/chat/spec/ProgramCard.tsx; ui-kit/src/chat/spec/ProgramCard.test.tsx
> frames: B2bSaJ; JTIB2; GAcju; O9jnuT

Секция по мастеру `Program Card Section` `O9jnuT`: заголовок, затем поля, затем связный текст в 4 строки.

- [x] 8.1 TDD: `ProgramCard` рендерит секции с `fields` и/или `text` в порядке агента. Текст секции выводится через `ClampText lines={4}`, значения полей не сокращаются. `flag` в полях выводится `FlagChip`. Пустые поля и пустые секции не показываются. Карточка курса (подзаголовок `КРС-…`) рендерится тем же компонентом. Тесты: ui-kit/src/chat/spec/ProgramCard.test.tsx (сценарии «Все сведения», «Пустая секция», «Длинный текст секции», «Карточка курса»). Реализация: ProgramCard.tsx. Вёрстка по фреймам `B2bSaJ` (Desktop), `JTIB2` (Mobile, текст раскрыт), `GAcju` (курс), сверка с макетом в этой же задаче

## 9. ui-kit: инструкция блоков — сокращение и правила
> track: ui-kit
> depends: 4
> specs: chat-answer-widgets → «Обязательный блок для программ»
> arch: Hooks (model)/trimGenericPrompt
> files: ui-kit/src/chat/spec/catalog.ts; ui-kit/src/chat/spec/catalog.test.ts; ui-kit/src/chat/spec/widgets-prompt.fixture.txt; ui-kit/src/chat/spec/widgets-prompt.contract.test.ts
> frames: —

- [x] 9.1 TDD: `trimGenericPrompt(text)` вырезает разделы `## Actions`, `## Expressions`, `## Visibility and repetition` и упоминания `state`, `repeat`, `on`, `watch`, `visible` в описании протокола. Если какого-то из заголовков нет в исходном тексте, бросает ошибку, чтобы обновление `generative-frame` не прошло молча. `buildSpecWidgetsPrompt()` применяет его. Тесты: ui-kit/src/chat/spec/catalog.test.ts (в результате нет `$state`, `$calc`, `repeat`; разделы Components, Rules, Example на месте). Реализация: catalog.ts. Готово, когда тесты green и typecheck проходит
- [x] 9.2 TDD: `SPEC_RULES` дополнены правилами:
  - при двух и более программах или курсах блок `ProgramList` обязателен;
  - у каждой строки есть `group` (уровень программы или «Курсы»);
  - колонки и поля строятся только из заполненных значений, пустые не пишутся;
  - признак передаётся форматом `flag` со значением `true`;
  - `ProgramCard` — все сведения из «Данных карточки», секции с `text`;
  - «Подробнее» о курсе тоже отвечается `ProgramCard`.

  Убрано правило про «основные поля (organization, form, duration, start)». Пример обновлён: строки с `group`. Эталон `widgets-prompt.fixture.txt` перегенерирован через `UPDATE_CONTRACT=1 npx vitest run src/chat/spec/widgets-prompt.contract.test.ts`. Тесты: catalog.test.ts, widgets-prompt.contract.test.ts. Реализация: catalog.ts, widgets-prompt.fixture.txt. Готово, когда тесты green, typecheck и `npm run lint` проходят

## 10. backend: оркестратор — словарь колонок, обязательный блок, константа инструкции
> track: backend
> depends: 3, 9
> specs: chat-answer-widgets → «Обязательный блок для программ»; programs-catalog-agent → «Контракт ответа агента»
> arch: Services/PROGRAM_LIST_RULES, PROGRAM_LIST_COLUMNS; Services/SPEC_WIDGETS_PROMPT; Method Signatures/buildOrchestratorPrompt
> files: backend/src/modules/assistant/infrastructure/orchestrator-prompt.ts; backend/src/modules/assistant/infrastructure/orchestrator-prompt.spec.ts; backend/src/modules/assistant/infrastructure/spec-widgets-prompt.ts; backend/src/modules/assistant/infrastructure/spec-widgets-prompt.contract.spec.ts
> frames: —

- [x] 10.1 TDD: `PROGRAM_LIST_COLUMNS` — словарь «ключ → подпись и формат» в порядке design D3: Организация, Господдержка (`flag`), Направление, Код направления, Специализация, Профиль, Квалификация, Примечания, Срок, Форма, База поступления, Примечания варианта, Вид и часы, Стоимость. «Уровня» нет. `PROGRAM_LIST_RULES` при включённом флаге требуют:
  - просить специалиста вернуть список структурно;
  - при двух и более записях отвечать блоком `ProgramList`;
  - переносить строки «Данных списка» в `rows` дословно, с `group`;
  - брать колонки из словаря только для встретившихся ключей;
  - на «Подробнее» о программе или курсе просить все сведения и отвечать `ProgramCard` из «Данных карточки»;
  - служебные разделы пользователю не показывать.

  Правило обязательности стоит первым пунктом. Тесты: backend/src/modules/assistant/infrastructure/orchestrator-prompt.spec.ts (наличие правил и всех ключей словаря; при выключенном флаге промпт байт-в-байт прежний). Реализация: orchestrator-prompt.ts. Готово, когда тесты green и typecheck проходит
- [x] 10.2 Константа `SPEC_WIDGETS_PROMPT` обновлена до нового эталона `ui-kit/src/chat/spec/widgets-prompt.fixture.txt` (шапка «Generated from ui-kit/src/chat/spec/catalog.ts» сохраняется), без тестов: сверяется контрактным тестом. Готово, когда `npx vitest run src/modules/assistant/infrastructure/spec-widgets-prompt.contract.spec.ts src/modules/assistant/infrastructure/orchestrator-prompt.spec.ts` green, `npm run typecheck` и `npm run lint` проходят

## 11. Интеграционная проверка и документация
> track: integration
> depends: 1, 2, 3, 6, 7, 8, 9, 10, 12
> specs: chat-answer-widgets → «Обязательный блок для программ»; chat-program-widgets → «Отдельный список на каждый уровень образования»; chat-program-widgets → «Малая карточка программы»; chat-program-widgets → «Карточка программы»; programs-catalog-search → «Карточка в выдаче»; programs-catalog-details → «Вход инструмента деталей»
> arch: Services/SPEC_WIDGETS_PROMPT; UI-компоненты/ProgramList; UI-компоненты/ProgramCard
> files: ui-kit/CLAUDE.md; backend/.env.example
> frames: UH1vs; nOsPl; rBzjo; B2bSaJ; GAcju

- [x] 11.1 Контракт и документация, без тестов: оба контрактных теста инструкции (ui-kit и backend) green. В `ui-kit/CLAUDE.md` раздел про блоки `spec` дополнен: группы `group`, формат `flag`, `sections[].text`, `ClampText`, сокращение инструкции `trimGenericPrompt`. В `backend/.env.example` у `CHAT_SPEC_WIDGETS` отмечено, что нужен перезапуск. Готово, когда контрактные тесты green и разделы на месте
- [ ] 11.2 Сквозная проверка на реальной модели по правилу frontend-ui-verification. Backend с `CHAT_SPEC_WIDGETS=true` (перезапуск обязателен), пользователь user10.
  - **Manager Helper**: сборка `npx vite build`, MCP `extension`, окно 400 × 800. Запрос подбора с программами разных уровней и курсами даёт отдельные карусели по группам. На карточках только заполненные поля, господдержка показана меткой, «ещё» раскрывает текст. «Подробнее» у программы и у курса приводит к полной `ProgramCard`, ссылки в ней (учебный план, презентация) открываются вне чата: в MH в новой вкладке, в CC во внешнем браузере.
  - **Control Center** (`electron-stagewright`): тот же ответ показан таблицами по группам, пустые колонки скрыты, колонка «Программа» закреплена при прокрутке.

  Скриншоты сверить с фреймами `UH1vs`, `nOsPl`, `rBzjo`, `B2bSaJ`, `GAcju`. Значения в блоке сверить с ответом инструментов (лог вызовов). Консоль без ошибок React. Если модель ответила без блока, усилить правило по design D9 и повторить. Если блока всё равно нет, зафиксировать это в отчёте как непройденную проверку, а не считать задачу выполненной. Готово, когда отчёт содержит скриншоты и итог по каждому сценарию

## 12. ui-kit: кликабельные ссылки в карточке «Подробнее»
> track: ui-kit
> depends: —
> specs: chat-program-widgets → «Карточка программы»; chat-answer-widgets → «Безопасное отображение»
> arch: UI-компоненты/LinkifiedText; UI-компоненты/ClampText; UI-компоненты/ProgramCard; Hooks (model)/splitLinks
> files: ui-kit/src/chat/spec/links.ts; ui-kit/src/chat/spec/links.test.ts; ui-kit/src/chat/spec/LinkifiedText.tsx; ui-kit/src/chat/spec/LinkifiedText.test.tsx; ui-kit/src/chat/spec/ClampText.tsx; ui-kit/src/chat/spec/ClampText.test.tsx; ui-kit/src/chat/spec/ProgramCard.tsx; ui-kit/src/chat/spec/ProgramCard.test.tsx; ui-kit/src/chat/spec/catalog.ts; ui-kit/src/chat/spec/widgets-prompt.fixture.txt; backend/src/modules/assistant/infrastructure/spec-widgets-prompt.ts
> frames: B2bSaJ; JTIB2

Решение — design D12. Ссылки только в `ProgramCard`, в мини-карточке и таблице их нет.

- [x] 12.1 TDD: `splitLinks(text)` делит текст на части `{ kind: 'text' | 'link', value, href?, label? }` по `https?://[^\s<>"«»]+`. Хвостовая пунктуация `.,;:)»` уходит в текст. `label` — адрес без протокола, длиннее 40 символов сокращается с «…». `javascript:`, `data:`, `ftp:` и адреса без схемы остаются текстом. Пример: «Предпринимательство: https://drive.google.com/drive/folders/18cG…?ths=true» даёт текст «Предпринимательство: » и одну ссылку. Тесты: ui-kit/src/chat/spec/links.test.ts. Реализация: links.ts. Готово, когда тесты green и typecheck проходит
- [x] 12.2 TDD: `LinkifiedText({ text })` рендерит части `splitLinks`. Ссылка — `<a href target="_blank" rel="noopener noreferrer" title={href}>` с подписью `label`, классы `text-info underline break-all`. HTML в тексте показывается как текст. `ClampText` получает `linkify?: boolean` и рендерит внутри обрезки `LinkifiedText`. Тесты: ui-kit/src/chat/spec/LinkifiedText.test.tsx; ui-kit/src/chat/spec/ClampText.test.tsx. Реализация: LinkifiedText.tsx, ClampText.tsx. Вёрстка по фрейму `B2bSaJ` (секция «Документы»), сверка с макетом в этой же задаче
- [x] 12.3 TDD: `ProgramCard` показывает ссылки в значениях полей и в тексте секций: ссылка ведёт на адрес, у неё `target="_blank"`, текст вокруг остаётся текстом, `javascript:` остаётся текстом. Значения полей не обрезаются, а `HighlightedSpan` для текстовых частей сохраняется. Тесты: ui-kit/src/chat/spec/ProgramCard.test.tsx (сценарии «Ссылка в тексте поля», «Небезопасная схема»). Реализация: ProgramCard.tsx. Вёрстка по фреймам `B2bSaJ`, `JTIB2`, сверка с макетом в этой же задаче
- [x] 12.4 TDD: в `SPEC_RULES` правило: адреса (учебный план, презентация и т. п.) переносятся в поля и текст `ProgramCard` полностью и без изменений, без markdown-разметки ссылок. Эталон `widgets-prompt.fixture.txt` перегенерирован через `UPDATE_CONTRACT=1`, константа `SPEC_WIDGETS_PROMPT` в backend обновлена тем же текстом. Тесты: ui-kit/src/chat/spec/catalog.test.ts; ui-kit/src/chat/spec/widgets-prompt.contract.test.ts; backend/src/modules/assistant/infrastructure/spec-widgets-prompt.contract.spec.ts. Готово, когда тесты green, typecheck и lint ui-kit проходят

## 13. Code review
> track: review
> depends: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12

- [x] 13.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`)
- [x] 13.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная
