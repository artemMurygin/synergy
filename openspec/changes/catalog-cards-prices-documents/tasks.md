## 1. backend: домен цен и документов
> track: backend
> depends: —
> specs: programs-catalog-offers → «Цены и документы записи»; programs-catalog-offers → «Документы записи»
> arch: Value Objects/CatalogOffers; Value Objects/ProgramOffer, CourseOffer; Value Objects/PriceRange; Value Objects/CatalogDocument; Services/parseDocuments; Services/buildPriceRange
> files: backend/src/modules/price-policy-rag/domain/offers/**
> frames: —

- [ ] 1.1 TDD: `parseDocuments` (D2): подпись и URL, многострочная подпись, несколько URL, текст без URL, не-http схема, повтор URL внутри вида, «Квалификация: …». Тесты: domain/offers/parse-documents.spec.ts. Реализация: domain/offers/parse-documents.ts, catalog-document.ts. Готово, когда тесты и typecheck зелёные
- [ ] 1.2 TDD: `buildPriceRange` (D1): программа — first_year/standard, курс — full, иначе lump_sum, нет цен — null. Тесты: domain/offers/price-range.spec.ts. Реализация: domain/offers/price-range.ts, catalog-offers.ts. Готово, когда тесты и typecheck зелёные

## 2. backend: чтение и эндпоинт цен и документов
> track: backend
> depends: 1
> specs: programs-catalog-offers → «Цены и документы записи»; programs-catalog-offers → «Документы записи»; programs-catalog-offers → «Ошибки запроса»
> arch: Services/GetCatalogOffersUseCase; Services/CatalogOffersQueryPort; Services/CatalogOffersQuery; Services/CatalogOffersController; Services/registerCatalogErrorStatuses
> files: backend/src/modules/price-policy-rag/{application/use-cases,domain/ports,domain/errors.ts,infrastructure/persistence,interface/http,interface/catalog-error-status.ts,price-policy-rag.module.ts}
> frames: —

- [ ] 2.1 TDD: `GetCatalogOffersUseCase`: неверный id -> `CatalogIdInvalidError`, нет записи -> `CatalogRecordNotFoundError` (оба `BaseError`), программа и курс собираются в `CatalogOffers`. Тесты: application/use-cases/get-catalog-offers.use-case.spec.ts. Реализация: use case и порт `CatalogOffersQueryPort`
- [ ] 2.2 TDD (DB): `CatalogOffersQuery` — варианты, обычная цена и гарантия, курс с тремя видами оплаты, документы программы и проекта «Квалификация», нет записи -> null. Тесты: infrastructure/persistence/catalog-offers-query.spec.ts (с `PROGRAMS_ETL_TEST_ADMIN_URL`)
- [ ] 2.3 TDD: `GET /catalog/records/:sourceId/offers` — 200 (форма ответа из design.md D1, без внутреннего id), 400 `CATALOG_ID_INVALID`, 404 `CATALOG_RECORD_NOT_FOUND`, 401; response-DTO и Swagger; регистрация в модуле. Тесты: interface/http/catalog-offers.controller.spec.ts

## 3. backend: подходящие курсы и короткие формы в поиске
> track: backend
> depends: —
> specs: programs-catalog-search → «Подходящие курсы к высшему образованию»; programs-catalog-search → «Карточка в выдаче»; programs-catalog-search → «Фильтры чужого типа»
> arch: Services/shortFormats; Services/higherEducation; Services/RelatedCoursesFinder; Services/SearchCatalogUseCase; Value Objects/CatalogCard; Value Objects/SearchOutcome
> files: backend/src/modules/price-policy-rag/{domain/search,application/related-courses-finder.ts,application/use-cases/search-catalog.use-case.ts,infrastructure/persistence/catalog-search-query.ts,price-policy-rag.config.ts,price-policy-rag.module.ts}
> frames: —

- [ ] 3.1 TDD: `shortFormats` (D6) и коды форм в `loadCards`. Тесты: domain/search/short-formats.spec.ts, infrastructure/persistence/catalog-search-query.spec.ts
- [ ] 3.2 TDD: `isHigherEducationRequest` (D8): коды ВО, СПО, смешанный набор, уровень не задан, `kind=course`. Тесты: domain/search/higher-education.spec.ts
- [ ] 3.3 TDD: `RelatedCoursesFinder`: порог, лимит 5, исключение курсов основной выдачи, нет темы, нет реранкинга или его сбой -> пусто, переиспользование вектора. Тесты: application/related-courses-finder.spec.ts. Конфиг: `relatedCoursesLimit` 5, `relatedCoursesMinScore` 0.3 (предварительно, см. 11.4)
- [ ] 3.4 TDD: `SearchCatalogUseCase` добавляет `relatedCourses`; тема из направлений без `query`; фильтры программ не применяются; сбой не меняет основную выдачу. Тесты: application/use-cases/search-catalog.use-case.spec.ts

## 4. backend: инструменты и промпт специалиста каталога
> track: backend
> depends: 3
> specs: programs-catalog-agent → «Контракт ответа агента»; programs-catalog-search → «Подходящие курсы к высшему образованию»
> arch: Services/SearchCatalogUseCase
> files: backend/src/modules/price-policy-rag/interface/agent/**, backend/src/modules/price-policy-rag/README.md
> frames: —

- [ ] 4.1 TDD: ответ `search_catalog` содержит `formats_short` и `related_courses`; описание инструмента обновлено. Тесты: interface/agent/catalog-tools.spec.ts
- [ ] 4.2 TDD: бюджет сначала отбрасывает `related_courses` (D9). Тесты: interface/agent/catalog-tool-budget.spec.ts
- [ ] 4.3 TDD: промпт: группа «Подходящие курсы» последней, ключ `formats_short`, не выводить курсы по просьбе «только программы». Тесты: interface/agent/catalog-agent-prompt.spec.ts

## 5. ui-kit: данные, порт и попап
> track: ui-kit
> depends: —
> specs: chat-program-widgets → «Попап цен и документов»; chat-program-widgets → «Кнопки «Цены» и «Документы»»; chat-program-widgets → «Доступность»
> arch: Features/ui-kit chat/spec; UI-компоненты/OfferButtons; UI-компоненты/CatalogOffersPopup; UI-компоненты/PriceList; UI-компоненты/DocumentList, DocumentLink; Hooks/useCatalogOffers
> files: ui-kit/src/chat/spec/offers/**, ui-kit/src/chat/spec/OfferButtons.tsx, ui-kit/src/chat/spec/record-id.ts, ui-kit/src/icons.ts, ui-kit/src/index.ts
> frames: HwSNl, aPi76, Bvk2o, CsNd8, EAdae, Ce4rj, qNgj8, ZeuuH, cggfS, etUEU

- [ ] 5.1 TDD: типы ответа по design.md D1, `recordId` (id поля или из подзаголовка), `CatalogOffersProvider` с памятью и `useCatalogOffers` (один запрос на id, ошибка не запоминается, повтор, отмена). Тесты: offers/use-catalog-offers.test.tsx, record-id.test.ts. Порт, провайдер и типы — в `src/index.ts`
- [ ] 5.2 TDD: `PriceList`: группы по форме, база, срок, примечание, первый и последующие годы, гарантия отдельной строкой, курс, null-суммы. Тесты: offers/PriceList.test.tsx. Вёрстка по `HwSNl`, `EAdae`, `Ce4rj`
- [ ] 5.3 TDD: `DocumentList`: ссылка в новом окне, текст без ссылки, пустой список. Тесты: offers/DocumentList.test.tsx. Вёрстка по `Bvk2o`
- [ ] 5.4 TDD: `CatalogOffersPopup`: диалог или шторка по режиму, начальная вкладка, переключение без запроса, загрузка, ошибка с «Повторить», нет цен, нет документов, Escape и возврат фокуса. Тесты: offers/CatalogOffersPopup.test.tsx. Вёрстка по `aPi76`, `CsNd8`, `qNgj8`, `ZeuuH`, `cggfS`, `etUEU`
- [ ] 5.5 TDD: `OfferButtons`: имена с названием записи, нет id или провайдера -> нет кнопок, доступны во время ответа агента. Тесты: OfferButtons.test.tsx

## 6. ui-kit: список (вариант А) и карусель
> track: ui-kit
> depends: 5
> specs: chat-program-widgets → «Список программ»; chat-program-widgets → «Строки на широком экране»; chat-program-widgets → «Ограничение видимых строк и спойлер»; chat-program-widgets → «Малая карточка программы»; chat-program-widgets → «Кнопка «Подробнее»»; chat-program-widgets → «Отдельный список на каждый уровень образования»; chat-program-widgets → «Доступность»
> arch: UI-компоненты/ProgramRow; UI-компоненты/ProgramRows; UI-компоненты/ProgramMiniCard; UI-компоненты/MoreFields
> files: ui-kit/src/chat/spec/{ProgramRow,ProgramRows,MoreFields,ProgramCarousel,ProgramGroup,ProgramList,ProgramTable,DetailsButton}*, ui-kit/src/chat/spec/program-fields*
> frames: ucVkM, K63Aa, YdtcQ, f5Fub, ear2i

- [ ] 6.1 TDD: `pickKeyFields` и `splitPrice` (D5): ключи, `formats_short` важнее `formats`, строка под названием (id, направление, код), нет ключевых колонок -> первые три, цена не делится. Тесты: program-fields.test.ts
- [ ] 6.2 TDD: `MoreFields`: «Ещё N полей» со склонением, «Свернуть», `aria-expanded`, нет полей -> нет кнопки. Тесты: MoreFields.test.tsx. Вёрстка по `f5Fub`, `ear2i`
- [ ] 6.3 TDD: `ProgramRow` и `ProgramRows` со спойлером, группы, старый ответ без `formats_short`; `ProgramTable` и её тесты удалить. Тесты: ProgramRows.test.tsx, ProgramList.test.tsx. Вёрстка по `ucVkM`
- [ ] 6.4 TDD: `ProgramMiniCard` v3: цена, кнопки, ключевые поля, раскрытие, одинаковая высота в ленте. Тесты: ProgramCarousel.test.tsx. Вёрстка по `K63Aa`, `YdtcQ`

## 7. ui-kit: карточка деталей и инструкция блоков
> track: ui-kit
> depends: 5
> specs: chat-program-widgets → «Карточка программы»; chat-answer-widgets → «Обязательный блок для программ»
> arch: UI-компоненты/QuickAccess; UI-компоненты/ProgramCard
> files: ui-kit/src/chat/spec/{QuickAccess,ProgramCard,program-data,catalog}*, ui-kit/src/chat/spec/widgets-prompt.fixture.txt, ui-kit/CLAUDE.md
> frames: vXP03, sUgyF

- [ ] 7.1 TDD: `QuickAccess` и `ProgramCard` (D7): документы и цена вверху, «Все цены» открывает попап, скелет, скрытие секций «Стоимость» и «Документы» только после загрузки, запасной вид при ошибке, без id и без провайдера. Тесты: ProgramCard.test.tsx, QuickAccess.test.tsx. Вёрстка по `vXP03`, `sUgyF`
- [ ] 7.2 TDD: каталог: `id` у `ProgramCard`, правило группы «Подходящие курсы» в `SPEC_RULES`, эталон `widgets-prompt.fixture.txt` (`UPDATE_CONTRACT=1`). Тесты: catalog.test.ts, widgets-prompt.contract.test.ts
- [ ] 7.3 Обновить раздел блоков в ui-kit/CLAUDE.md, без тестов: документация

## 8. backend: инструкция оркестратора
> track: backend
> depends: 4, 7
> specs: chat-answer-widgets → «Обязательный блок для программ»
> arch: —
> files: backend/src/modules/assistant/infrastructure/{orchestrator-prompt,spec-widgets-prompt}*
> frames: —

- [ ] 8.1 TDD: `SPEC_WIDGETS_PROMPT` совпадает с эталоном ui-kit; `PROGRAM_LIST_COLUMNS` содержит `formats_short` -> «Форма», подпись `formats` -> «Форма полностью»; правила группы «Подходящие курсы» последней и `id` карточки. Тесты: orchestrator-prompt.spec.ts и контрактный тест

## 9. Клиенты: порт в control-center
> track: control-center
> depends: 2, 5
> specs: chat-program-widgets → «Попап цен и документов»
> arch: Features/CC features/chat; Hooks/useCatalogOffersPort
> files: control-center/src/renderer/src/features/chat/{use-catalog-offers-port*,ChatThread.tsx}
> frames: —

- [ ] 9.1 TDD: `useCatalogOffersPort`: адрес с кодированием id, разбор и валидация ответа, отмена, ошибки; подключение `CatalogOffersProvider` в `ChatThread`. Тесты: use-catalog-offers-port.test.ts, ChatThread.test.tsx

## 10. Клиенты: порт в manager-helper
> track: manager-helper
> depends: 2, 5
> specs: chat-program-widgets → «Попап цен и документов»
> arch: Features/MH sidepanel; Hooks/useCatalogOffersPort
> files: manager-helper/src/sidepanel/{catalog/**,ThreadView.tsx}, manager-helper/src/shared/catalog-api*
> frames: —

- [ ] 10.1 TDD: `catalog-api` и `useCatalogOffersPort` (как в CC), подключение провайдера в `ThreadView`. Тесты: shared/catalog-api.test.ts, ThreadView.test.tsx

## 11. Интеграционная проверка и документация
> track: integration
> depends: 6, 7, 8, 9, 10
> specs: programs-catalog-offers → «Цены и документы записи»; chat-program-widgets → «Попап цен и документов»; programs-catalog-search → «Подходящие курсы к высшему образованию»
> arch: —
> files: backend/CLAUDE.md, backend/src/modules/price-policy-rag/README.md, backend/scripts/catalog-search-eval/**
> frames: —

- [ ] 11.1 Контракт: фикстура ответа эндпоинта из теста контроллера проверяется тестом разбора в CC и MH. Готово, когда оба теста зелёные
- [ ] 11.2 Сквозная проверка UI по `frontend-ui-verification`: список, «Цены», «Документы», карточка деталей, старый ответ, в CC и MH (400 и 720 px); консоль без ошибок. Что не удалось проверить — перечислить
- [ ] 11.3 Обновить README и backend/CLAUDE.md (эндпоинт, `related_courses`, `formats_short`), без тестов: документация
- [ ] 11.4 Режим замера подходящих курсов в `catalog:search-eval` (12 вопросов, вывод оценок). Тест: eval-metrics.spec.ts. Платный запуск и выбор `relatedCoursesMinScore` выполняет пользователь

## 12. Code review
> track: review
> depends: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11

- [ ] 12.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`)
- [ ] 12.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная
