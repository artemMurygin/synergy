# Architecture: program-widget-extra-fields

## Scope

Backend `price-policy-rag` (карточка `search_catalog`, режим «все разделы» и новые поля `get_details`, промпт специалиста по каталогу), backend `assistant` (правила оркестратора и константа инструкции блоков), ui-kit `src/chat/spec` (каталог, сужение props, таблица, карусель, карточка, кнопка «Подробнее»). Control Center и Manager Helper получают изменения через исходники ui-kit без своих правок. Portal не затрагивается.

---

## Backend — Domain Model

Модуль работает с read-моделью каталога: агрегатов и сущностей с поведением в этом change нет. Новое — значения (VO) ответа инструментов и чистые доменные функции.

### Entities
| Name | Status (new/existing) | Aggregate root? | Ключевые поля | Назначение |
|---|---|---|---|---|
| — | — | — | — | Сущности не добавляются и не меняются. Таблицы `programs`, `program_offers` и т. д. только читаются |

### Aggregates
| Aggregate | Root entity | Входит в состав (entities/VO) | Инварианты, которые защищает |
|---|---|---|---|
| — | — | — | Нет: read-only запросы каталога |

### Value Objects
| Name | Поля | Почему VO (immutable/self-validating) |
|---|---|---|
| `CardData` (existing, `domain/search/catalog-card.ts`) | + `details?: RawProgramCardDetails` | Сырые данные карточки из БД, `readonly` |
| `RawProgramCardDetails` (new, `domain/search/program-card-details.ts`) | `level`, `governmentSupport: boolean \| null`, `direction`, `directionCode`, `specialization`, `profile`, `qualificationDiploma`, `notes: string \| null`, `durations`, `admissionBases`, `offerNotes: string[] \| null` | Строка БД как есть, до очистки |
| `ProgramCardDetails` (new, там же) | `level?`, `government_support?: true`, `direction?`, `direction_code?`, `specialization?`, `profile?`, `qualification_diploma?`, `notes?`, `durations?`, `admission_bases?`, `offer_notes?` | Ключи в snake_case ответа инструмента. Инвариант: нет пустых значений, примечания не длиннее предела |
| `CatalogCard` (existing, `domain/search/catalog-card.ts`) | + `details?: ProgramCardDetails` (только `kind = 'program'`) | Ответ инструмента, `readonly` |
| `DetailsFields` (new, `domain/details/details-sections.ts`) | `'all' \| readonly DetailsSection[]` | Вход «какие разделы» |
| `CatalogDetailsRecord` (existing, `domain/details/catalog-details.ts`) | без изменений формы, разделы без пустых полей | — |

### Services
| Service | Слой (application/domain/infrastructure) | Ответственность |
|---|---|---|
| `buildProgramCardDetails` (new fn, `domain/search/program-card-details.ts`) | domain | Очистка пустых значений, `government_support` только `true`, усечение примечаний |
| `compactSection` (new fn, `domain/details/compact-section.ts`) | domain | Удаление `null`/пустых/пробельных полей внутри раздела (рекурсивно для объектов и списков) |
| `resolveDetailsSections` (new fn, `domain/details/details-sections.ts`) | domain | `'all'` → `sectionsOf(entity)`; ошибка при `'all'` и нескольких id |
| `CatalogSearchQuery` (existing, `infrastructure/persistence/catalog-search-query.ts`) | infrastructure | `loadCards` читает поля программы и агрегаты `durations`, `admission_bases`, `offer_notes` |
| `VARIANTS_CTE`, `matchedCte` (existing, `infrastructure/persistence/catalog-search-sql.ts`) | infrastructure | Колонки варианта `duration`, `base_name`, `offer_notes` и их агрегаты |
| `SearchCatalogUseCase` (existing, `application/use-cases/search-catalog.use-case.ts`) | application | `buildCards` добавляет `details` через `buildProgramCardDetails` |
| `CatalogDetailsQuery` (existing, `infrastructure/persistence/catalog-details-query.ts`) | infrastructure | Новые поля `overview` и `qualification`, новые текстовые колонки `program_info` |
| `GetCatalogDetailsUseCase` (existing, `application/use-cases/get-catalog-details.use-case.ts`) | application | Режим `'all'`: раскрытие разделов, `omitEmpty`, `compactSection` |
| `catalog-tool-schemas.ts` (existing, `interface/agent/`) | interface | `fields: 'all' \| enum[]` |
| `catalog-tools.ts` / `catalog-tool-budget.ts` (existing, `interface/agent/`) | interface | Лимит `maxDetailsAllResponseChars` для режима `'all'` |
| `CATALOG_AGENT_SYSTEM_PROMPT` (existing, `interface/agent/catalog-agent-prompt.ts`) | interface | Разделы «Данные списка:» и «Данные карточки:», `get_details` с `fields: "all"` для «Подробнее» |
| `PRICE_POLICY_RAG_CONFIG`, `CATALOG_AGENT_CONFIG` (existing, `price-policy-rag.config.ts`) | config | `cardNotesMaxChars = 200`, `maxDetailsAllResponseChars = 20_000`, `timeoutMs = 45_000` |
| `PROGRAM_LIST_RULES`, `PROGRAM_LIST_COLUMNS` (existing/new, `assistant/infrastructure/orchestrator-prompt.ts`) | infrastructure | Обязательный блок, словарь колонок программ и курсов, `group` строки, сборка `ProgramList`/`ProgramCard` из служебных разделов |
| `SPEC_WIDGETS_PROMPT` (existing, `assistant/infrastructure/spec-widgets-prompt.ts`) | infrastructure | Константа = новый эталон ui-kit |

### Method Signatures (ключевые, по каждому сервису)
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| `buildProgramCardDetails` | `raw: RawProgramCardDetails, limits: { notesMaxChars: number }` | `ProgramCardDetails \| undefined` | `undefined`, если после очистки ничего не осталось |
| `compactSection` | `value: SectionValue` | `SectionValue \| undefined` | `undefined` для полностью пустого раздела |
| `resolveDetailsSections` | `entity: DetailsEntity, fields: DetailsFields, idsCount: number` | `{ sections: DetailsSection[]; omitEmpty: boolean }` | Бросает новую `DetailsAllMultipleIdsError` (рядом с `InvalidDetailsSectionError` в `domain/errors.ts`) при `'all'` и `idsCount > 1`, при чужом разделе — существующая ошибка |
| `CatalogSearchQuery.loadCards` | `refs, filter` | `Promise<CardData[]>` | У программ заполняет `details` (raw) |
| `SearchCatalogUseCase.buildCards` | `refs, data, query` | `CatalogCard[]` | `details` только у программ |
| `GetCatalogDetailsUseCase.execute` | `{ entity, ids, fields: DetailsFields }` | `Promise<{ records, not_found }>` | В режиме `'all'` пустые разделы опущены |
| `CatalogDetailsQuery.loadSections` | `entity, ids, sections` | `Promise<CatalogDetailsRecord[]>` | Сигнатура без изменений, расширен состав |
| `fitDetailsResponse` | `payload, maxChars` | `string` | Без изменений, вызывается с лимитом режима |
| `buildOrchestratorPrompt` | `capabilities, options` | `string` | При `specWidgets` добавляет новые `PROGRAM_LIST_RULES` со словарём колонок |

---

## Frontend — UI Model

UI Kit `@synergy/ui-kit` поставляется исходниками, структура `pages/features` портала к нему не применяется. Всё живёт в `ui-kit/src/chat/spec/` рядом с существующими блоками, публичный API не меняется (`ProgramList`, `ProgramCard` регистрируются через каталог).

### Pages
| Page | Route | Структура (ui / +model / +mediator) | Назначение |
|---|---|---|---|
| — | — | — | Страницы не меняются: блоки рендерятся внутри сообщения чата CC и MH |

### Features (переиспользуемые модули с бизнес-логикой)
| Feature | Статус (new/existing) | Публичный API (index.ts) | model/ (хуки, api.ts) | Назначение |
|---|---|---|---|---|
| `chat/spec` | existing | без изменений (`catalog`, `buildSpecWidgetsPrompt`, компоненты через реестр) | `program-data.ts`, `cell-format.ts`, `catalog.ts` | Блоки ответа агента |

### UI-компоненты (page-local и shared)
| Component | Расположение (features/<f>/ui · components/ui · pages) | Props (основные) | Назначение |
|---|---|---|---|
| `ProgramList` (existing) | `ui-kit/src/chat/spec/ProgramList.tsx` | spec props | Делит строки на группы (`groupRows`) и рендерит `ProgramGroup` на каждую |
| `ProgramGroup` (new) | `ui-kit/src/chat/spec/ProgramGroup.tsx` | `label?: string, count, columns, rows, visibleRows, layout` | Заголовок группы и своя таблица или карусель |
| `ProgramTable` (existing) | `ui-kit/src/chat/spec/ProgramTable.tsx` | `title?, columns, rows, visibleRows` | Скрывает колонки, пустые у всех строк; `ClampText` в ячейке; `flag` чипом |
| `ProgramCarousel` / `ProgramMiniCard` (existing) | `ui-kit/src/chat/spec/ProgramCarousel.tsx` | `title?, columns, rows` / `title, id?, fields` | Все непустые поля строки, без `MINI_CARD_FIELDS`; равная высота карточек; размер по макету |
| `ProgramCard` (existing) | `ui-kit/src/chat/spec/ProgramCard.tsx` | spec props | Секции с `text`, пустые поля и секции скрыты, `ClampText` |
| `DetailsButton` (existing) | `ui-kit/src/chat/spec/DetailsButton.tsx` | `title, id?` | «о курсе» для `КРС-…` |
| `ClampText` (new) | `ui-kit/src/chat/spec/ClampText.tsx` | `text: string, lines: 2 \| 4, className?, linkify?` | Усечение по строкам и «ещё» / «свернуть» только при переполнении |
| `LinkifiedText` (new) | `ui-kit/src/chat/spec/LinkifiedText.tsx` | `text: string` | http/https-адреса в тексте — ссылки `target=_blank`, `rel=noopener noreferrer`, текст ссылки сокращён (D12) |
| `FlagChip` (new) | `ui-kit/src/chat/spec/FlagChip.tsx` | `label: string` | Признак подписью (господдержка) на токенах UI Kit |

### Hooks (model)
| Hook | Расположение | Тип (state-хук / query options factory) | Возвращает |
|---|---|---|---|
| `useOverflow` (new) | `ui-kit/src/chat/spec/use-overflow.ts` | state-хук (`ResizeObserver`) | `{ ref, overflowing }` для `ClampText` |

Чистые функции model (не хуки):
| Function | Расположение | Назначение |
|---|---|---|
| `isEmptyCell` (new) | `program-data.ts` | Единое правило пустого значения (D4) |
| `visibleColumns` (new) | `program-data.ts` | Колонки, заполненные хотя бы в одной строке группы |
| `groupRows` (new) | `program-data.ts` | Группы по `row.group` в порядке первой записи, строки без группы в конце |
| `filledFields` (new) | `program-data.ts` | Непустые поля строки в порядке колонок (карусель) |
| `toProgramListData` / `toProgramCardData` (existing) | `program-data.ts` | Поддержка `group` строки, `boolean`, `flag`, `text` секции, отбрасывание пустого |
| `formatCell` (existing) | `cell-format.ts` | Формат `flag` (текстовое представление для `aria`/фолбэка) |
| `detailsMessage` (existing) | `DetailsButton.tsx` | Программа/курс по префиксу id |
| `splitLinks` (new) | `links.ts` | Деление текста на части «текст / ссылка», отрезание хвостовой пунктуации, сокращение подписи |
| `trimGenericPrompt` (new) | `catalog.ts` | Вырезание `Actions`, `Expressions`, `Visibility and repetition` из `catalog.prompt` |

### Паттерны, которые нужно учесть при проектировании
- [x] Публичный API фичи только через `index.ts` — не применимо (ui-kit, API не меняется)
- [x] Запросы к backend через query options factory — не применимо, запросов нет
- [x] Ошибки API через `ApiError` — не применимо
- [x] `mediator/`-компонент — не применимо
- [x] Именованные слоты в layout — не применимо
- [x] `isInitialLoad` / `isRefreshing` — не применимо
- [x] Новые общие компоненты (`ClampText`, `FlagChip`) — в UI Kit, цвета, радиусы и типографика только токенами `design-kit.lib.pen` / CSS-токенами ui-kit

---

## Diagrams

Шаблон требует нарисовать диаграммы на доске Miro. Пользователь подтвердил архитектуру с диаграммами, описанными словами (2026-11-23), рисунки в Miro не делались.

### 1. Domain Entity Interaction
Read-модель: `programs` → (`organisation`, `program_levels`, `program_info`, `qualification_project`) и `programs` 1—N `program_offers` → (`study_formats`, `admission_bases`, `offer_prices`). `CardData` собирается из `programs` + `matched`-агрегатов `program_offers`. `RawProgramCardDetails` → `buildProgramCardDetails` → `ProgramCardDetails` ⊂ `CatalogCard`. `CatalogDetailsRecord.sections` строятся из тех же таблиц, каждый раздел проходит `compactSection`.
Miro link: не создавалась, диаграмма описана словами выше

### 2. External Modules Interaction
Клиент (CC / MH, ui-kit) → backend `assistant` (оркестратор, deepagents) → `task` → специалист каталога (`price-policy-rag`, LangChain-агент) → инструменты `search_catalog` / `get_details` → PostgreSQL. Эмбеддинги и реранкер OpenRouter не меняются. Ответ: специалист → текст + «Данные списка:» / «Данные карточки:» → оркестратор → текст + ```` ```spec ```` `ProgramList` / `ProgramCard` → поток в клиент → ui-kit рендерит блок: `ProgramList` → `groupRows` → `ProgramGroup` на каждый уровень и «Курсы». «Подробнее» → `useChatSend` → новое сообщение пользователя → тот же путь. Всё синхронно в рамках одного запуска агента, поток — SSE.
Miro link: не создавалась, диаграмма описана словами выше

### 3. Layer Interaction — от Controller до Response
`search_catalog`: tool (`interface/agent/catalog-tools.ts`, zod-схема) → `SearchCatalogUseCase.execute` → `CatalogSearchQuery` (`withFiltered` → `variants` → `matched` → `loadCards`) → `CardData[]` → `buildCards` + `buildProgramCardDetails` → `fitSearchResponse(12 000)` → JSON агенту.
`get_details`: tool (схема `fields: 'all' | enum[]`) → `GetCatalogDetailsUseCase` → `resolveDetailsSections` (ошибки `InvalidDetailsSectionError` и `DetailsAllMultipleIdsError` → текст ошибки агенту с перечнем) → `CatalogDetailsQuery` по разделам → `compactSection` / `omitEmpty` → `fitDetailsResponse(12 000 или 20 000 для 'all')` → JSON агенту.
Miro link: не создавалась, диаграмма описана словами выше

---

## Confirmation Checklist
- [x] Названия entity/aggregate/VO согласованы
- [x] Названия и сигнатуры ключевых методов сервисов согласованы
- [x] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы
- [x] Диаграммы взаимодействия отражают ожидаемую реализацию
- [x] Пользователь подтвердил переход к tasks.md
