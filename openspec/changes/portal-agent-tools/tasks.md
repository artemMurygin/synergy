## 1. portal, домен: политика ролей и методы изменения `Agent`, `Product`, `Skill`
> track: backend
> depends: —
> specs: portal-agent-tools → «Действие от имени собеседника»; featurer-catalog → «Создание и смена статуса навыка только разработчиком»; featurer-catalog → «Создание и изменение продукта»; featurer-catalog → «Создание и изменение агента»; featurer-catalog → «Изменение навыка»; featurer-catalog → «Slug нового агента и продукта»
> arch: Value Objects/PortalRole; Value Objects/PortalAction; Services/PortalActionPolicy; Services/PortalActorRoles; Entities/Agent; Entities/Product; Entities/Skill
> files: backend/src/modules/portal/domain/portal-action-policy.ts, backend/src/modules/portal/domain/portal-action-policy.spec.ts, backend/src/modules/portal/domain/ports/portal-actor-roles.port.ts, backend/src/modules/portal/domain/agent.ts, backend/src/modules/portal/domain/agent.spec.ts, backend/src/modules/portal/domain/product.ts, backend/src/modules/portal/domain/product.spec.ts, backend/src/modules/portal/domain/skill.ts, backend/src/modules/portal/domain/skill.spec.ts
> frames: —

- [x] 1.1 TDD: таблица `PORTAL_ACTION_ROLES` задаёт роль для всех 16 действий `PortalAction`: `product.create`, `product.update`, `product.set_departments` → `admin`; действия с агентами, навыками, архивом и инструкцией → `developer`; `catalog.read`, `guide.read`, `request.submit`, `request.read_own` → `null`. `isAllowed(action, roles)` для `null` всегда `true`; `developer` без `admin` не проходит `product.*`. Тип `PortalRole = 'admin' | 'developer'`, абстрактный порт `PortalActorRoles.systemRoles(userId): Promise<readonly PortalRole[]>`. Тесты: domain/portal-action-policy.spec.ts. Реализация: domain/portal-action-policy.ts, domain/ports/portal-actor-roles.port.ts
- [x] 1.2 TDD: `Agent.rename(CatalogName)` и `Agent.replaceProducts(ids)` возвращают, изменилось ли состояние, и бросают `AgentArchivedError` у архивного агента. Набор продуктов не может быть пустым (`ArgumentInvalidError`), дубликаты схлопываются, порядок не важен; `slug` и `archivedAt` не меняются; `touch()` вызывается только при изменении. Тесты: domain/agent.spec.ts. Реализация: domain/agent.ts
- [x] 1.3 TDD: `Product` становится сущностью с `create`/`restore`, `rename(CatalogName): boolean` и `hasSameName(key)`. Переименование в то же название с другим регистром меняет `name`, а `hasSameName` считает его своим. `slug` не меняется. Все существующие места создания `Product` (`Product.create`, `toProduct` в репозитории, сидер, тестовые двойники) продолжают компилироваться. Тесты: domain/product.spec.ts. Реализация: domain/product.ts. Готово, когда тесты green и `npm run typecheck` проходит
- [x] 1.4 TDD: `Skill.rename(SkillName)`, `Skill.describe(text)` и `ensureEditable()`. У архивного навыка бросается `SkillArchivedError`. Статус, `statusChangedAt`, `launchedAt` и `agentId` не меняются; возвращается, изменилось ли состояние. Тесты: domain/skill.spec.ts. Реализация: domain/skill.ts

## 2. portal, инфраструктура: сохранение агента и продукта, детали навыка, роли, отделы
> track: backend
> depends: 1
> specs: featurer-catalog → «Уникальность названий агентов и продуктов»; featurer-catalog → «Создание и изменение агента»; featurer-catalog → «Изменение навыка»; portal-agent-tools → «Действие от имени собеседника»
> arch: Services/CatalogRepository (порт); Services/SlonikCatalogRepository; Services/SkillRepository (порт) + SlonikSkillRepository; Services/DepartmentLookupPort + SlonikDepartmentLookup; Services/AuthPortalActorRoles
> files: backend/src/modules/portal/domain/ports/catalog-repository.port.ts, backend/src/modules/portal/domain/ports/skill-repository.port.ts, backend/src/modules/portal/domain/ports/department-lookup.port.ts, backend/src/modules/portal/infrastructure/slonik-catalog.repository.ts, backend/src/modules/portal/infrastructure/slonik-skill.repository.ts, backend/src/modules/portal/infrastructure/slonik-department-lookup.ts, backend/src/modules/portal/infrastructure/auth-portal-actor-roles.ts, backend/src/modules/portal/infrastructure/auth-portal-actor-roles.spec.ts, backend/src/modules/portal/infrastructure/postgres-portal.repositories.spec.ts, backend/src/modules/portal/application/test-doubles.ts
> frames: —

- [x] 2.1 TDD (DB-тест, ParadeDB, `PROGRAMS_ETL_TEST_ADMIN_URL`): `saveAgent` сохраняет `name` и `archived_at` и синхронизирует `portal_agent_products`: удаляет лишние связи и добавляет недостающие. `findProductForUpdate` читает продукт `FOR UPDATE`, `saveProduct` обновляет `name`. `unique_violation` по `portal_agents_name_uq` / `portal_products_name_uq` при `saveAgent` / `saveProduct` / `insertAgent` / `insertProduct` переводится в `AgentNameTakenError` / `ProductNameTakenError`. In-memory двойник `CatalogRepository` в `application/test-doubles.ts` повторяет это поведение. Тесты: infrastructure/postgres-portal.repositories.spec.ts. Реализация: domain/ports/catalog-repository.port.ts, infrastructure/slonik-catalog.repository.ts, application/test-doubles.ts
- [x] 2.2 TDD (DB-тест): `SkillRepository.saveDetails(skill)` обновляет только `name` и `description`; статус, `status_changed_at` и `launched_at` остаются прежними. Двойник обновлён. Тесты: infrastructure/postgres-portal.repositories.spec.ts. Реализация: domain/ports/skill-repository.port.ts, infrastructure/slonik-skill.repository.ts, application/test-doubles.ts
- [x] 2.3 TDD (DB-тест): `DepartmentLookupPort.listAll()` возвращает `{ id, name }[]` всех отделов, отсортированных по названию. Двойник обновлён. Тесты: infrastructure/postgres-portal.repositories.spec.ts. Реализация: domain/ports/department-lookup.port.ts, infrastructure/slonik-department-lookup.ts, application/test-doubles.ts
- [x] 2.4 TDD: `AuthPortalActorRoles.systemRoles(userId)` берёт `systemRoles` из `ACCESS_SCOPE_RESOLVER.effective(userId)` при каждом вызове, оставляет только `admin` и `developer` и отбрасывает `employee`. Образец — `tasks/infrastructure/auth-task-access-scopes.ts`. Двойник `FakePortalActorRoles` с настраиваемыми ролями — в `application/test-doubles.ts`. Тесты: infrastructure/auth-portal-actor-roles.spec.ts. Реализация: infrastructure/auth-portal-actor-roles.ts

## 3. portal, application: создание и изменение продукта, агента и навыка
> track: backend
> depends: 1
> specs: featurer-catalog → «Продукты и агенты из seed»; featurer-catalog → «Slug нового агента и продукта»; featurer-catalog → «Уникальность названий агентов и продуктов»; featurer-catalog → «Создание и изменение продукта»; featurer-catalog → «Создание и изменение агента»; featurer-catalog → «Изменение навыка»
> arch: Services/CatalogEntryCreator; Services/AcceptRequestUseCase; Services/CreateProductUseCase; Services/UpdateProductUseCase; Services/CreateAgentUseCase; Services/UpdateAgentUseCase; Services/UpdateSkillUseCase
> files: backend/src/modules/portal/application/catalog-entry-creator.ts, backend/src/modules/portal/application/catalog-entry-creator.spec.ts, backend/src/modules/portal/application/accept-request.use-case.ts, backend/src/modules/portal/application/create-product.use-case.ts, backend/src/modules/portal/application/update-product.use-case.ts, backend/src/modules/portal/application/create-agent.use-case.ts, backend/src/modules/portal/application/update-agent.use-case.ts, backend/src/modules/portal/application/update-skill.use-case.ts, backend/src/modules/portal/application/catalog-edit.use-cases.spec.ts, backend/src/modules/portal/application/product-view.ts
> frames: —

- [x] 3.1 TDD: `CatalogEntryCreator.createProduct(name)` и `createAgent(name, productIds)` работают внутри уже открытой транзакции. Оба бросают `ProductNameTakenError` / `AgentNameTakenError` при занятом названии (без учёта регистра, архивные учитываются), подбирают `slug` через `Slug.fromName` + `nextFreeSlug` и повторяют попытку при `SlugTakenError`. Логика переносится из `AcceptRequestUseCase.createWithFreeSlug`, а сам `AcceptRequestUseCase` переводится на сервис. Существующий `accept-request.use-case.spec.ts` проходит без изменения ожиданий. Тесты: application/catalog-entry-creator.spec.ts, application/accept-request.use-case.spec.ts. Реализация: application/catalog-entry-creator.ts, application/accept-request.use-case.ts
- [x] 3.2 TDD: `CreateProductUseCase.execute({ name })` возвращает `ProductView { id, slug, name }`; пустое название → 400 (`ArgumentInvalidError`), занятое → `ProductNameTakenError`. `UpdateProductUseCase.execute({ productId, name })`: неизвестный продукт → `ProductNotFoundError`; занятое чужое название → `ProductNameTakenError`; своё название в другом регистре допустимо; `slug` не меняется. Тесты: application/catalog-edit.use-cases.spec.ts. Реализация: application/create-product.use-case.ts, application/update-product.use-case.ts, application/product-view.ts
- [x] 3.3 TDD: `CreateAgentUseCase.execute({ name, productIds })` создаёт неархивного агента без навыков. Пустой набор продуктов → `ArgumentInvalidError`, неизвестный продукт → `ProductNotFoundError`, занятое название → `AgentNameTakenError`; возвращается `AgentView`. `UpdateAgentUseCase.execute({ agentId, name?, productIds? })`: без полей → `ArgumentInvalidError`; неизвестный агент → `AgentNotFoundError`; архивный → `AgentArchivedError`; набор продуктов заменяется целиком; навыки, инструкция и `archivedAt` не меняются. Тесты: application/catalog-edit.use-cases.spec.ts. Реализация: application/create-agent.use-case.ts, application/update-agent.use-case.ts
- [x] 3.4 TDD: `UpdateSkillUseCase.execute({ skillId, name?, description? })`: без полей → `ArgumentInvalidError`; неизвестный навык → `SkillNotFoundError`; архивный навык → `SkillArchivedError`; архивный агент → `AgentArchivedError`. Статус и `launchedAt` не меняются. Ответ строится через `SkillQuery.findView` + `toSkillView`, как в `CreateSkillUseCase`. Тесты: application/catalog-edit.use-cases.spec.ts. Реализация: application/update-skill.use-case.ts

## 4. portal, HTTP: эндпоинты продукта, агента и навыка, сверка политики с `@Roles`
> track: backend
> depends: 3
> specs: featurer-catalog → «Создание и изменение продукта»; featurer-catalog → «Создание и изменение агента»; featurer-catalog → «Изменение навыка»; featurer-catalog → «Создание и смена статуса навыка только разработчиком»
> arch: Services/CatalogController; Services/SkillsController; Services/PortalActionPolicy
> files: backend/src/modules/portal/interface/http/catalog.controller.ts, backend/src/modules/portal/interface/http/catalog.schemas.ts, backend/src/modules/portal/interface/http/catalog.responses.ts, backend/src/modules/portal/interface/http/catalog.controller.spec.ts, backend/src/modules/portal/interface/http/skills.controller.ts, backend/src/modules/portal/interface/http/skills.schemas.ts, backend/src/modules/portal/interface/http/skills.controller.spec.ts, backend/src/modules/portal/interface/http/portal-action-policy-sync.spec.ts, backend/src/modules/portal/portal.module.ts
> frames: —

- [x] 4.1 TDD: `POST /portal/products` (201) и `PATCH /portal/products/:id` (200) с `@Roles('admin')`. Zod-схема: `name` — непустая строка; ответ `{ id, slug, name }`. Статусы: 400 — невалидное тело, 403 — не admin (в том числе developer), 404 — неизвестный продукт, 409 — занятое название. Use case'ы зарегистрированы в `PortalModule`. Тесты: interface/http/catalog.controller.spec.ts. Реализация: interface/http/catalog.controller.ts, catalog.schemas.ts, catalog.responses.ts, portal.module.ts
- [x] 4.2 TDD: `POST /portal/agents` (201) и `PATCH /portal/agents/:id` (200) с `@Roles('developer')`. В PATCH обязательно хотя бы одно из полей `name` / `productIds`, иначе 400; `productIds` — непустой массив UUID. Ответ — `AgentView`. Статусы: 404 — продукт или агент не найден, 409 — архивный агент или занятое название. Маршруты не конфликтуют с `agents/:id/archive|restore|guide`. Тесты: interface/http/catalog.controller.spec.ts. Реализация: interface/http/catalog.controller.ts, catalog.schemas.ts
- [x] 4.3 TDD: `PATCH /portal/skills/:id` с `@Roles('developer')`; в теле хотя бы одно из полей `name` / `description`. Ответ — карточка навыка в формате `GET /portal/skills/:id` для разработчика. Статусы: 400, 403, 404, 409 (архивный навык или агент). Тесты: interface/http/skills.controller.spec.ts. Реализация: interface/http/skills.controller.ts, skills.schemas.ts
- [x] 4.4 TDD: тест сверки проходит по таблице «маршрут → `PortalAction`» для всех маршрутов портала, которые соответствуют действиям политики. Он читает метаданные `@Roles` через `Reflector` и проверяет совпадение с `PORTAL_ACTION_ROLES`; маршрут без `@Roles` соответствует `null`. Расхождение валит тест с именем маршрута. Тесты: interface/http/portal-action-policy-sync.spec.ts. Реализация: без изменений кода, если расхождений нет

## 5. portal, инструменты агента
> track: backend
> depends: 1, 3
> specs: portal-agent-tools → «Действие от имени собеседника»; portal-agent-tools → «Чтение каталога»; portal-agent-tools → «Ответ «что умеют агенты» по данным портала»; portal-agent-tools → «Подача заявки через чат»; portal-agent-tools → «Свои заявки и их статус»; portal-agent-tools → «Управление каталогом через чат»; portal-agent-tools → «Границы возможностей специалиста по порталу»
> arch: Services/createPortalTools; Services/explainPortalError; Services/PortalActionPolicy; Services/PortalActorRoles
> files: backend/src/modules/portal/interface/agent/portal-tools.ts, backend/src/modules/portal/interface/agent/portal-tools.spec.ts, backend/src/modules/portal/interface/agent/portal-tool-errors.ts, backend/src/modules/portal/interface/agent/portal-tool-errors.spec.ts
> frames: —

- [x] 5.1 TDD: каркас `createPortalTools(deps, ctx)`. Каждый инструмент сначала проверяет `isAllowed(action, await roles.systemRoles(ctx.userId))`. При отказе use case не вызывается, а инструмент возвращает текст «действие доступно только администраторам/разработчикам». Неожиданная ошибка даёт общий текст «не удалось выполнить» и пишется в лог со стеком (`userId`, имя инструмента), стек модели не передаётся. Тексты заявок и инструкций в лог не попадают. Образец — `tasks/interface/agent/task-tools.ts`. Тесты: interface/agent/portal-tools.spec.ts. Реализация: interface/agent/portal-tools.ts
- [x] 5.2 TDD: `explainPortalError(error)` переводит доменные ошибки портала в русский текст для модели и возвращает `null` для неизвестных:
  - `AgentNameTakenError` / `ProductNameTakenError` — «агент/продукт с таким названием уже есть»;
  - `InvalidSkillTransitionError` — с перечнем допустимых следующих статусов из `SkillStatus.allowedNext`;
  - `AgentArchivedError`, `SkillArchivedError`;
  - `*NotFoundError` (для заявок — «не нашёл»);
  - `ArgumentInvalidError` и ошибки валидации заявки — с названием поля.

  Тесты: interface/agent/portal-tool-errors.spec.ts. Реализация: interface/agent/portal-tool-errors.ts
- [x] 5.3 TDD: инструменты чтения:
  - `get_catalog { onlyLaunched? }`: при `onlyLaunched` только навыки `launched` неархивных агентов; поля — названия, статусы, отделы продукта, id для последующих вызовов;
  - `get_agent_guide { agentId }`;
  - `get_archive` (developer, сотруднику — отказ);
  - `list_departments` (admin).

  Тесты: interface/agent/portal-tools.spec.ts. Реализация: interface/agent/portal-tools.ts
- [x] 5.4 TDD: инструменты заявок:
  - `submit_request` — поля «Подачи идеи» без вложений, автор = `ctx.userId`; недопустимое значение даёт текст с названием поля;
  - `list_my_requests`;
  - `get_request { requestId }` — чужая заявка отвечается как «не найдена»; для отклонённой — причина, для принятой — название и описание навыка.

  Тесты: interface/agent/portal-tools.spec.ts. Реализация: interface/agent/portal-tools.ts
- [x] 5.5 TDD: мутирующие инструменты:
  - `create_product`, `update_product`, `set_product_departments` (admin);
  - `create_agent`, `update_agent`, `archive_agent`, `restore_agent`, `create_skill`, `update_skill`, `change_skill_status`, `archive_skill`, `restore_skill`, `save_agent_guide` (developer).

  Каждый вызывает соответствующий use case и возвращает краткий результат. Проверяется:
  - developer получает отказ на `create_product`;
  - сотрудник без ролей — на `create_agent`;
  - роль, снятая между вызовами (фейк ролей меняется), даёт отказ на следующем вызове;
  - инструментов удаления и разбора заявок в наборе нет.

  Тесты: interface/agent/portal-tools.spec.ts. Реализация: interface/agent/portal-tools.ts

## 6. portal + assistant: возможность «Портал», промпт, скиллы, подключение в профиль
> track: backend
> depends: 2, 5
> specs: portal-agent-tools → «Управление каталогом через чат»; portal-agent-tools → «Подача заявки через чат»; portal-agent-tools → «Ответ «что умеют агенты» по данным портала»; portal-agent-tools → «Границы возможностей специалиста по порталу»; assistant-agent-profiles → «Состав профиля «приложение»»
> arch: Services/buildPortalAgentPrompt; Services/createPortalSkillsMiddleware; Services/PortalAgentCapability; Services/PORTAL_AGENT_CONFIG; Services/PORTAL_AGENT_CAPABILITY; Services/PortalModule; Services/AssistantModule, AgentProfileFactory
> files: backend/src/modules/portal/interface/agent/portal-agent-prompt.ts, backend/src/modules/portal/interface/agent/portal-agent-prompt.spec.ts, backend/src/modules/portal/interface/agent/portal-agent-skills.ts, backend/src/modules/portal/interface/agent/skills/catalog-changes/SKILL.md, backend/src/modules/portal/interface/agent/skills/request-submission/SKILL.md, backend/src/modules/portal/interface/agent/portal-agent.capability.ts, backend/src/modules/portal/interface/agent/portal-agent.capability.spec.ts, backend/src/modules/portal/portal.config.ts, backend/src/modules/portal/portal.module.ts, backend/src/shared/agent-capability/agent-capability-tokens.ts, backend/src/modules/assistant/assistant.module.ts, backend/src/modules/assistant/infrastructure/agent-profile-factory.ts
> frames: —

- [x] 6.1 TDD: `buildPortalAgentPrompt()` содержит:
  - роль специалиста и список инструментов;
  - правила: не придумывать значения, переспрашивать при неоднозначном названии, не показывать id, не повторять вызов после отказа по правам, перед любым изменением следовать скиллу `catalog-changes`, перед заявкой — `request-submission`, на «что умеешь» отвечать по `get_catalog { onlyLaunched: true }` и не выдавать навыки в разработке за доступные;
  - границы: удаление и разбор заявок, баги, пользователи, роли — только в портале; на «удали агента» предлагать архив.

  Тесты проверяют наличие ключевых правил. Тесты: interface/agent/portal-agent-prompt.spec.ts. Реализация: interface/agent/portal-agent-prompt.ts
- [x] 6.2 Скиллы `catalog-changes/SKILL.md` и `request-submission/SKILL.md` и middleware их подключения (по образцу `tasks/interface/agent/tasks-agent-skills.ts`).
  - `catalog-changes`: карточка действия с «было → стало», для смены статуса — допустимые следующие статусы; выполнение только после явного подтверждения; правка даёт новую карточку, отказ отменяет; пакет — одна карточка со списком, итог по каждому действию.
  - `request-submission`: все обязательные поля «Подачи идеи», вопросы о недостающих, карточка, подтверждение, вложения только в портале.

  TDD для middleware: скиллы находятся и читаются, при отсутствии файла модуль не стартует (как `assertTaskSkillsPresent`). Тесты: interface/agent/portal-agent.capability.spec.ts. Реализация: interface/agent/portal-agent-skills.ts, skills/*/SKILL.md
- [x] 6.3 TDD: `PortalAgentCapability`: `name='portal'`, `mode='fork'`, `description` перечисляет темы маршрутизации (что умеют агенты, каталог, заявки на навыки и их статус, изменения каталога), `buildAgent(ctx)` собирает агента с инструментами из `createPortalTools(deps, ctx)`. Сценарий на фейковой модели: после карточки без подтверждения мутирующий инструмент не вызывается, после ответа «да» — вызывается. `PORTAL_AGENT_CONFIG` в `portal.config.ts` (модель `anthropic/claude-haiku-5.5`, `reasoningEffort: 'low'`, `promptCache: true`). Тесты: interface/agent/portal-agent.capability.spec.ts. Реализация: interface/agent/portal-agent.capability.ts, portal.config.ts
- [x] 6.4 TDD: подключение:
  - токен `PORTAL_AGENT_CAPABILITY` в `shared/agent-capability`;
  - `PortalModule` импортирует `AuthModule`, регистрирует `PortalActorRoles` → `AuthPortalActorRoles` и фабрику возможности, экспортирует токен;
  - `AssistantModule` импортирует `PortalModule`;
  - `AgentProfileFactory` добавляет возможность `portal` в список профиля «приложение», профиль «Telegram» не меняется.

  Тесты: существующий тест фабрики профилей проверяет, что у профиля «приложение» есть субагент `portal`, а у «Telegram» его нет; `dependency-direction.spec.ts` зелёный. Незакоммиченную правку `specWidgets` в `assistant.config.ts` не трогать. Тесты: backend/src/modules/assistant/infrastructure/agent-profile-factory.spec.ts. Реализация: перечисленные файлы

## 7. Интеграционная проверка и документация
> track: integration
> depends: 4, 6
> specs: portal-agent-tools → «Управление каталогом через чат»; featurer-catalog → «Создание и изменение агента»; featurer-catalog → «Продукты и агенты из seed»
> arch: Services/PortalModule; Services/CatalogController
> files: backend/src/modules/portal/portal-flow.e2e.spec.ts, backend/CLAUDE.md, backend/src/modules/assistant/README.md, openspec/changes/portal-agent-tools/runbook.md
> frames: —

- [x] 7.1 TDD: сквозной сценарий в `portal-flow.e2e.spec.ts` (HTTP-фикстура портала):
  - admin создаёт продукт;
  - developer создаёт агента в нём, переименовывает его и меняет продукты;
  - developer создаёт навык и правит его описание;
  - каталог для сотрудника без ролей показывает изменения;
  - developer получает 403 на создание продукта, сотрудник — на создание агента;
  - сидер после этого не создаёт дубликатов.

  Тесты: backend/src/modules/portal/portal-flow.e2e.spec.ts
- [x] 7.2 Документация, без тестов: документация.
  - `backend/CLAUDE.md`: раздел «Агент портала» — эндпоинты, роли, инструменты, где политика, откат.
  - `assistant/README.md`: специалист `portal` в профиле «приложение».
  - `openspec/changes/portal-agent-tools/runbook.md`: начальное наполнение — `seed:portal` при пустом каталоге; admin в чате CC создаёт продукты и назначает отделы; developer заводит агентов, навыки со статусами и инструкции; примеры фраз и проверка в каталоге портала.
- [x] 7.3 Регрессия backend: `npm test`, `npm run typecheck`, `npm run lint` из `backend/`; DB-тесты — с `PROGRAMS_ETL_TEST_ADMIN_URL`. Если БД недоступна, это фиксируется в отчёте. Готово, когда всё зелёное

## 8. Code review
> track: review
> depends: 1, 2, 3, 4, 5, 6, 7

- [x] 8.1 Code review всех изменений change от base commit по измерениям: соответствие specs/design, стандарты проекта, корректность (выполняет фаза Review workflow `apply-openspec-change`)
- [x] 8.2 Исправить blocking и major (дефекты поведения — через тест, воспроизводящий ошибку), не больше 2 раундов ревью; оставшиеся minor перечислить в итоге; регрессия зелёная
