# Architecture: portal-agent-tools

## Scope

Затрагивается только backend. В модуле `portal` появляются возможность агента «Портал» (инструменты, промпт, скиллы), use case'ы создания и изменения продукта и агента, изменение навыка, таблица политики ролей и порт ролей. В `shared/agent-capability` добавляется токен, в `assistant` возможность подключается в профиль «приложение». Фронтенд (portal, CC, MH) не меняется: ответы специалиста идут по существующему протоколу чата.

Пути ниже — относительно `backend/src/modules/portal/`, если не указано иное.

---

## Backend — Domain Model

### Entities
| Name | Status | Aggregate root? | Ключевые поля | Назначение | Файл |
|---|---|---|---|---|---|
| `Agent` | existing, расширяется | да | `slug`, `name`, `productIds`, `archivedAt` | Агент каталога. Новое: `rename(name)`, `replaceProducts(ids)` | `domain/agent.ts` |
| `Product` | existing, переделывается | да | `id`, `slug`, `name` | Продукт каталога. Из плоского объекта становится сущностью с `rename(CatalogName)` и `hasSameName(key)` | `domain/product.ts` |
| `Skill` | existing, расширяется | да | `agentId`, `name`, `description`, `status`, `archivedAt` | Навык агента. Новое: `rename(SkillName)`, `describe(text)`, `ensureEditable()` | `domain/skill.ts` |

### Aggregates
| Aggregate | Root entity | Входит в состав | Инварианты, которые защищает |
|---|---|---|---|
| Agent | `Agent` | ссылки на `Product` по id, `CatalogName` | хотя бы один продукт, без дубликатов; архивного агента менять нельзя (`AgentArchivedError`); `slug` после создания не меняется |
| Product | `Product` | `CatalogName` | непустое название в пределах лимита; `slug` после создания не меняется |
| Skill | `Skill` | `SkillName`, `SkillStatus` | архивный навык нельзя редактировать (`SkillArchivedError`); правка названия и описания не меняет статус, `statusChangedAt` и `launchedAt` |

Уникальность названий между агрегатами обеспечивают проверка в application и уникальные индексы БД (`portal_agents_name_uq`, `portal_products_name_uq`).

### Value Objects
| Name | Status | Поля | Почему VO | Файл |
|---|---|---|---|---|
| `CatalogName` | existing | `value`, `key` (lower+trim) | нормализует и валидирует название агента или продукта | `domain/catalog-name.ts` |
| `SkillName` | existing | `value` | непустое, в пределах лимита | `domain/skill-name.ts` |
| `Slug` | existing | `fromName(name, base)` | детерминированная транслитерация | `domain/slug.ts` |
| `PortalRole` | new | `'admin' \| 'developer'` | собственный тип портала: домен не импортирует `auth`; адаптер отбрасывает прочие роли (`employee`) | `domain/portal-action-policy.ts` |
| `PortalAction` | new | union строк: `catalog.read`, `guide.read`, `archive.read`, `request.submit`, `request.read_own`, `product.create`, `product.update`, `product.set_departments`, `agent.create`, `agent.update`, `agent.archive`, `skill.create`, `skill.update`, `skill.change_status`, `skill.archive`, `guide.save` | закрытый перечень действий, которые проверяет политика | `domain/portal-action-policy.ts` |

### Services
| Service | Status | Слой | Ответственность | Файл |
|---|---|---|---|---|
| `PortalActionPolicy` (`PORTAL_ACTION_ROLES`, `requiredRole`, `isAllowed`) | new | domain | таблица «действие → системная роль или `null`»; решение по набору ролей | `domain/portal-action-policy.ts` |
| `PortalActorRoles` (порт) | new | domain/ports | системные роли пользователя на момент вызова | `domain/ports/portal-actor-roles.port.ts` |
| `AuthPortalActorRoles` | new | infrastructure | адаптер порта поверх `ACCESS_SCOPE_RESOLVER.effective` | `infrastructure/auth-portal-actor-roles.ts` |
| `CatalogEntryCreator` | new | application | создание продукта и агента: проверка занятого названия, свободный `slug`, повтор при `SlugTakenError`; общий для принятия заявки и прямого создания | `application/catalog-entry-creator.ts` |
| `CreateProductUseCase` | new | application | создание продукта (admin) | `application/create-product.use-case.ts` |
| `UpdateProductUseCase` | new | application | переименование продукта | `application/update-product.use-case.ts` |
| `CreateAgentUseCase` | new | application | создание агента с продуктами | `application/create-agent.use-case.ts` |
| `UpdateAgentUseCase` | new | application | переименование агента и замена набора продуктов | `application/update-agent.use-case.ts` |
| `UpdateSkillUseCase` | new | application | правка названия и описания навыка | `application/update-skill.use-case.ts` |
| `AcceptRequestUseCase` | existing, рефакторинг | application | создание агента и продукта переводится на `CatalogEntryCreator` | `application/accept-request.use-case.ts` |
| `GetCatalogUseCase`, `GetAgentGuideUseCase`, `GetArchiveUseCase`, `SubmitRequestUseCase`, `ListMyRequestsUseCase`, `GetRequestUseCase`, `SetProductDepartmentsUseCase`, `ArchiveAgentUseCase`, `CreateSkillUseCase`, `ChangeSkillStatusUseCase`, `ArchiveSkillUseCase`, `SaveAgentGuideUseCase` | existing | application | используются инструментами без изменений | `application/*.use-case.ts` |
| `CatalogRepository` (порт) | existing, расширяется | domain/ports | новое: `findProductForUpdate`, `saveProduct`; `saveAgent` сохраняет `name` и связи с продуктами | `domain/ports/catalog-repository.port.ts` |
| `SlonikCatalogRepository` | existing, расширяется | infrastructure | реализация; `unique_violation` по индексам названий → `AgentNameTakenError` / `ProductNameTakenError` | `infrastructure/slonik-catalog.repository.ts` |
| `SkillRepository` (порт) + `SlonikSkillRepository` | existing, расширяется | domain/ports, infrastructure | новое: `saveDetails(skill)` — `UPDATE name, description` | `domain/ports/skill-repository.port.ts`, `infrastructure/slonik-skill.repository.ts` |
| `DepartmentLookupPort` + `SlonikDepartmentLookup` | existing, расширяется | domain/ports, infrastructure | новое: `listAll()` для инструмента `list_departments` | `domain/ports/department-lookup.port.ts`, `infrastructure/slonik-department-lookup.ts` |
| `CatalogController` | existing, расширяется | interface/http | `POST /portal/products`, `PATCH /portal/products/:id` (admin); `POST /portal/agents`, `PATCH /portal/agents/:id` (developer) | `interface/http/catalog.controller.ts`, `catalog.schemas.ts`, `catalog.responses.ts` |
| `SkillsController` | existing, расширяется | interface/http | `PATCH /portal/skills/:id` (developer) | `interface/http/skills.controller.ts`, `skills.schemas.ts` |
| `createPortalTools` | new | interface/agent | 19 инструментов LangChain (Zod-схемы), проверка роли через политику, вызов use case'ов, ответ JSON-строкой | `interface/agent/portal-tools.ts` |
| `explainPortalError` | new | interface/agent | доменная ошибка → русский текст отказа для модели | `interface/agent/portal-tool-errors.ts` |
| `buildPortalAgentPrompt` | new | interface/agent | системный промпт специалиста | `interface/agent/portal-agent-prompt.ts` |
| `createPortalSkillsMiddleware` | new | interface/agent | подключение скиллов `catalog-changes` и `request-submission` (по образцу `createTaskSkillsMiddleware`) | `interface/agent/portal-agent-skills.ts`, `interface/agent/skills/*/SKILL.md` |
| `PortalAgentCapability` | new | interface/agent | `AgentCapability`: `name='portal'`, `mode='fork'`, `buildAgent(ctx)` | `interface/agent/portal-agent.capability.ts` |
| `PORTAL_AGENT_CONFIG` | new | config | модель специалиста | `portal.config.ts` |
| `PORTAL_AGENT_CAPABILITY` | new | shared | DI-токен | `backend/src/shared/agent-capability/agent-capability-tokens.ts` |
| `PortalModule` | existing, расширяется | module | импорт `AuthModule`; провайдеры новых use case'ов, порта ролей и возможности; `exports: [PORTAL_AGENT_CAPABILITY]` | `portal.module.ts` |
| `AssistantModule`, `AgentProfileFactory` | existing, расширяется | assistant | импорт `PortalModule`; возможность `portal` в списке профиля «приложение» | `backend/src/modules/assistant/assistant.module.ts`, `assistant/infrastructure/agent-profile-factory.ts` |

### Method Signatures
| Service.Method | Params | Returns | Краткое описание |
|---|---|---|---|
| `PortalActionPolicy.requiredRole` | `action: PortalAction` | `PortalRole \| null` | роль из `PORTAL_ACTION_ROLES` |
| `PortalActionPolicy.isAllowed` | `action: PortalAction, roles: readonly PortalRole[]` | `boolean` | `null` → всегда `true` |
| `PortalActorRoles.systemRoles` | `userId: string` | `Promise<readonly PortalRole[]>` | свежие роли из auth |
| `CatalogEntryCreator.createProduct` | `name: CatalogName` | `Promise<Product>` | 409 при занятом названии, свободный `slug`, `insertProduct`; вызывается внутри транзакции |
| `CatalogEntryCreator.createAgent` | `name: CatalogName, productIds: readonly string[]` | `Promise<Agent>` | то же для агента, `insertAgent` |
| `CreateProductUseCase.execute` | `{ name: string }` | `Promise<ProductView>` | `{ id, slug, name }` |
| `UpdateProductUseCase.execute` | `{ productId: string, name: string }` | `Promise<ProductView>` | 404 / 409; своё название в другом регистре — не конфликт |
| `CreateAgentUseCase.execute` | `{ name: string, productIds: readonly string[] }` | `Promise<AgentView>` | 400 при пустом наборе, 404 при неизвестном продукте, 409 при занятом названии |
| `UpdateAgentUseCase.execute` | `{ agentId: string, name?: string, productIds?: readonly string[] }` | `Promise<AgentView>` | 400 без полей; 409 для архивного агента или занятого названия |
| `UpdateSkillUseCase.execute` | `{ skillId: string, name?: string, description?: string }` | `Promise<SkillView>` | 400 без полей; 404; 409 для архивного навыка или агента |
| `Agent.rename` | `name: CatalogName` | `boolean` | изменилось ли; `ensureActive` |
| `Agent.replaceProducts` | `ids: readonly string[]` | `boolean` | дубликаты схлопываются, пустой набор → `ArgumentInvalidError` |
| `Product.rename` | `name: CatalogName` | `boolean` | изменилось ли |
| `Skill.rename` / `Skill.describe` | `SkillName` / `string` | `boolean` | `ensureEditable` |
| `CatalogRepository.findProductForUpdate` | `id: string` | `Promise<Product \| null>` | `SELECT … FOR UPDATE` |
| `CatalogRepository.saveProduct` | `product: Product` | `Promise<void>` | `UPDATE name` |
| `CatalogRepository.saveAgent` | `agent: Agent` | `Promise<void>` | `UPDATE name, archived_at` + синхронизация `portal_agent_products` |
| `SkillRepository.saveDetails` | `skill: Skill` | `Promise<void>` | `UPDATE name, description` |
| `DepartmentLookupPort.listAll` | — | `Promise<{ id, name }[]>` | активные отделы для назначения продукту |
| `createPortalTools` | `deps: PortalToolsDeps, ctx: AgentRunContext` | `Record<string, StructuredTool>` | `deps` = use case'ы + `PortalActorRoles` + логгер |
| `explainPortalError` | `error: unknown` | `string \| null` | `null` — неизвестная ошибка, общий ответ и запись в лог |
| `PortalAgentCapability.buildAgent` | `ctx: AgentRunContext, options?: BuildAgentOptions` | `CapabilityAgent` | `createAgent({ model, tools, systemPrompt, middleware, checkpointer })` |

---

## Frontend — UI Model

Фронтенд не меняется: портал, Control Center и Manager Helper показывают ответы специалиста обычными сообщениями чата. Новых страниц, фич, компонентов и хуков нет; веб-формы — отдельный change (proposal.md).

### Pages
| Page | Route | Структура | Назначение |
|---|---|---|---|
| — | — | — | изменений нет |

### Features
| Feature | Статус | Публичный API | model/ | Назначение |
|---|---|---|---|---|
| — | — | — | — | изменений нет |

### UI-компоненты
| Component | Расположение | Props | Назначение |
|---|---|---|---|
| — | — | — | изменений нет |

### Hooks (model)
| Hook | Расположение | Тип | Возвращает |
|---|---|---|---|
| — | — | — | изменений нет |

### Паттерны, которые нужно учесть при проектировании
Не применимо: UI не меняется.

---

## Diagrams

### 1. Domain Entity Interaction
Miro link: https://miro.com/app/board/uXjVEJWo7Js=/?moveToWidget=3458764691748228902

### 2. External Modules Interaction
Miro link: https://miro.com/app/board/uXjVEJWo7Js=/?moveToWidget=3458764691748228898

### 3. Layer Interaction — от Controller до Response
Miro link: https://miro.com/app/board/uXjVEJWo7Js=/?moveToWidget=3458764691748228899

---

## Confirmation Checklist
- [ ] Названия entity/aggregate/VO согласованы
- [ ] Названия и сигнатуры ключевых методов сервисов согласованы
- [ ] Слои (pages/features/components), структура model/ui и паттерны фронта согласованы
- [ ] Диаграммы взаимодействия отражают ожидаемую реализацию
- [ ] Пользователь подтвердил переход к tasks.md
