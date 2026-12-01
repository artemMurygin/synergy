# Architecture: catalog-cards-prices-documents

## Scope
Backend `price-policy-rag` (чтение цен и документов по HTTP, подходящие курсы) и `assistant` (инструкция блоков). ui-kit `src/chat/spec` (вид списка, попап, карточка). CC и MH — реализация порта. Portal не затрагивается.

---

## Backend — Domain Model

### Entities
| Name | Status (new/existing) | Aggregate root? | Ключевые поля | Назначение |
|---|---|---|---|---|
| — | — | — | — | Не меняются: каталог только читается |

### Aggregates
| Aggregate | Root entity | Входит в состав (entities/VO) | Инварианты, которые защищает |
|---|---|---|---|
| — | — | — | — |

### Value Objects
| Name | Поля | Почему VO (immutable/self-validating) |
|---|---|---|
| `CatalogOffers` (new, `domain/offers/catalog-offers.ts`) | `sourceId`, `kind`, `title`, `priceRange \| null`, `offers`, `documents` | read-модель ответа, readonly |
| `ProgramOffer`, `CourseOffer` (new, там же) | форма, база или тариф, срок, часы, примечание, цены | размеченное объединение по `kind` |
| `PriceRange` (new, там же) | `min`, `max`, `period: first_year \| course` | `min <= max` |
| `CatalogDocument` (new, `domain/offers/catalog-document.ts`) | `kind`, `title`, `note \| null`, `url \| null` | `url` только http/https |
| `CatalogCard` (existing) | + `formatsShort` | |
| `SearchOutcome` (existing) | + `relatedCourses?: readonly CatalogCard[]` | |
| `CatalogId` (existing) | без изменений | формат id |

### Services
| Service | Слой (application/domain/infrastructure) | Ответственность |
|---|---|---|
| `GetCatalogOffersUseCase` (new, `application/use-cases/get-catalog-offers.use-case.ts`) | application | id → цены, диапазон, документы |
| `CatalogOffersQueryPort` (new, `domain/ports/catalog-offers-query.port.ts`) | domain | порт чтения |
| `CatalogOffersQuery` (new, `infrastructure/persistence/catalog-offers-query.ts`) | infrastructure | Slonik, один запрос на цены и один на документы |
| `parseDocuments` (new, `domain/offers/parse-documents.ts`) | domain | разбор текста колонки на документы |
| `buildPriceRange` (new, `domain/offers/price-range.ts`) | domain | диапазон по правилу поиска |
| `shortFormats` (new, `domain/search/short-formats.ts`) | domain | коды форм → подписи групп |
| `higherEducation` (new, `domain/search/higher-education.ts`) | domain | коды уровней ВО и правило «запрос о ВО» |
| `RelatedCoursesFinder` (new, `application/related-courses-finder.ts`) | application | тема → курсы с порогом, сбой → пусто |
| `SearchCatalogUseCase` (existing) | application | вызывает `RelatedCoursesFinder` |
| `CatalogOffersController` (new, `interface/http/catalog-offers.controller.ts`) | interface | `GET /catalog/records/:sourceId/offers` |
| `registerCatalogErrorStatuses` (new, `interface/catalog-error-status.ts`) | interface | коды ошибок → HTTP |

### Method Signatures (ключевые, по каждому сервису)
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| `GetCatalogOffersUseCase.execute` | `sourceId: string` | `Promise<CatalogOffers>` | `CatalogIdInvalidError` (400), `CatalogRecordNotFoundError` (404); оба `BaseError` |
| `CatalogOffersQueryPort.load` | `id: CatalogId` | `Promise<RawCatalogOffers \| null>` | null — записи нет |
| `parseDocuments` | `raw: RawDocuments` | `readonly CatalogDocument[]` | D2 |
| `buildPriceRange` | `kind, offers` | `PriceRange \| null` | D1 |
| `shortFormats` | `formats: readonly { code, name }[]` | `readonly string[]` | D6 |
| `isHigherEducationRequest` | `filter, programLevels` | `boolean` | D8 |
| `RelatedCoursesFinder.find` | `{ topic, queryVector \| null, excludeIds }` | `Promise<readonly CatalogCard[]>` | D8 |

Конфиг `price-policy-rag.config.ts`: `relatedCoursesLimit: 5`, `relatedCoursesMinScore` (по замеру). Промпты: `catalog-agent-prompt.ts`, `catalog-tools.ts` (`related_courses`, `formats_short`), `catalog-tool-budget.ts`, `assistant/infrastructure/orchestrator-prompt.ts`, `spec-widgets-prompt.ts`.

---

## Frontend — UI Model

### Pages
| Page | Route | Структура (ui / +model / +mediator) | Назначение |
|---|---|---|---|
| — | — | — | Страниц нет: экраны — состояния ответа в чате |

### Features (переиспользуемые модули с бизнес-логикой)
| Feature | Статус (new/existing) | Публичный API (index.ts) | model/ (хуки, api.ts) | Назначение |
|---|---|---|---|---|
| ui-kit `chat/spec` | existing | + `CatalogOffersProvider`, `CatalogOffersPort`, `CatalogOffersError`, типы | `useCatalogOffers` | список, карточка, попап |
| CC `features/chat` | existing | — | `use-catalog-offers-port.ts` | порт через `fetchBackend` |
| MH `sidepanel` | existing | — | `catalog/use-catalog-offers-port.ts`, `shared/catalog-api.ts` | порт через API расширения |

### UI-компоненты (page-local и shared)
| Component | Расположение | Props (основные) | Назначение |
|---|---|---|---|
| `ProgramRow` (new) | `ui-kit/src/chat/spec/ProgramRow.tsx` | `row`, `columns` | строка десктопа |
| `ProgramRows` (new) | `.../ProgramRows.tsx` | `rows`, `columns`, `visibleRows` | список строк со спойлером; заменяет `ProgramTable` |
| `ProgramMiniCard` (existing) | `.../ProgramCarousel.tsx` | `row`, `columns` | карточка v3 |
| `MoreFields` (new) | `.../MoreFields.tsx` | `fields` | «Ещё N полей» |
| `OfferButtons` (new) | `.../OfferButtons.tsx` | `id`, `title`, `subtitle` | «Цены», «Документы» |
| `CatalogOffersPopup` (new) | `.../offers/CatalogOffersPopup.tsx` | `id`, `title`, `subtitle`, `initialTab`, `open`, `onOpenChange` | диалог или шторка |
| `PriceList` (new) | `.../offers/PriceList.tsx` | `offers` | цены по формам |
| `DocumentList`, `DocumentLink` (new) | `.../offers/DocumentList.tsx` | `documents` | ссылки и заметки |
| `QuickAccess` (new) | `.../QuickAccess.tsx` | `offers`, `fallback` | верх карточки деталей |
| `ProgramCard` (existing) | `.../ProgramCard.tsx` | + `id?` | D7 |

### Hooks (model)
| Hook | Расположение | Тип (state-хук / query options factory) | Возвращает |
|---|---|---|---|
| `useCatalogOffers` (new) | `ui-kit/src/chat/spec/offers/use-catalog-offers.ts` | state-хук | `{ status: idle \| loading \| ready \| error, offers, retry }` |
| `useCatalogOffersPort` (new) | CC и MH | порт | `CatalogOffersPort` |

Функции: `splitPrice`, `pickKeyFields` (`program-fields.ts`), `recordId` (`record-id.ts`).

### Паттерны, которые нужно учесть при проектировании
- [x] Платформенный код (запросы) — в приложении, в ui-kit приходит порт
- [x] Одна раскладка по `useLayoutMode`, без копий под приложение
- [x] Токены и иконки только из ui-kit; новые мастера сначала в `design-kit.lib.pen`
- [x] Ответ эндпоинта в клиентах валидируется на границе
- [x] Контракт инструкции блоков: `widgets-prompt.fixture.txt` ↔ `SPEC_WIDGETS_PROMPT`

---

## Diagrams
Диаграммы описаны словами, как в `program-widget-extra-fields`. Доска Miro не создавалась; нужна ли она — решает пользователь.

### 1. Domain Entity Interaction
`CatalogId` → `programs` или `courses` → варианты (`program_offers`, `course_offers`) → цены (`offer_prices`, `course_prices`). `programs` → `qualification_project` (документы). Всё собирается в `CatalogOffers`.
Miro link: не создавалась

### 2. External Modules Interaction
CC/MH (порт) → HTTP → `price-policy-rag` → PostgreSQL: синхронно, без LLM. Чат: `assistant` → специалист `catalog` → `search_catalog` → PostgreSQL и OpenRouter (эмбеддинг, реранкинг программ, реранкинг курсов).
Miro link: не создавалась

### 3. Layer Interaction — от Controller до Response
`CatalogOffersController` → `GetCatalogOffersUseCase` → `parseCatalogId` (400) → `CatalogOffersQuery.load` (null → 404) → `parseDocuments`, `buildPriceRange` → `CatalogOffers` → response-DTO.
Miro link: не создавалась

---

## Confirmation Checklist
- [x] Названия entity/aggregate/VO согласованы
- [x] Названия и сигнатуры ключевых методов сервисов согласованы
- [x] Слои, структура ui-kit и порты приложений согласованы
- [x] Диаграммы (словами) отражают ожидаемую реализацию
- [x] Пользователь подтвердил переход к tasks.md
