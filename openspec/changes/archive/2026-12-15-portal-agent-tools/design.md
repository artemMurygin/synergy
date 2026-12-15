## Context

Мотивация описана в proposal.md (раздел Why), требования — в specs/. Здесь только то, что определяет реализацию.

- **Возможности агента.** Модули предоставляют возможности по контракту `AgentCapability` (`src/shared/agent-capability`): `name`, `description`, `mode` и `buildAgent(ctx)`. `AgentProfileFactory` в `assistant` превращает их в субагентов оркестратора профиля «приложение». Образец для портала — `tasks/interface/agent/*`: `TasksAgentCapability`, `createTaskTools(deps, ctx)` (LangChain `tool` + Zod), системный промпт и скилл `SKILL.md` с правилами карточки и подтверждения.
- **Контекст запуска.** В `AgentRunContext` есть только `userId`, ролей там нет. В HTTP роли проверяет глобальный `RolesGuard` по `@Roles(...)` на контроллерах; use case'ы портала роли не проверяют и actor не принимают.
- **Роли в других модулях.** Фасад `ACCESS_SCOPE_RESOLVER.effective(userId)` возвращает `systemRoles` (admin, developer) из БД на момент вызова. Модуль `tasks` обращается к нему через свой порт и адаптер `auth-task-access-scopes.ts`.
- **Каталог.** Агенты и продукты пока создаются только в `AcceptRequestUseCase`: генерация `Slug.fromName`, `nextFreeSlug` и повтор при `SlugTakenError` (`createWithFreeSlug`). Название проверяется до вставки через `findAgentByName` и `findProductByName`. Уникальность названий в БД гарантируют индексы `portal_agents_name_uq` и `portal_products_name_uq` по `lower(btrim(name))` (миграция 035). Связи агента с продуктами хранятся в `portal_agent_products`.
- **Обновления сейчас.** `CatalogRepository.saveAgent` обновляет только `archived_at`. `Product` — плоский объект без методов изменения. `SkillRepository.save(skill, expectedStatus)` при `expectedStatus` обновляет статус с оптимистичной проверкой.
- **Сидер.** `PORTAL_CATALOG` и `seed:portal` остаются как есть.
- **Рабочая копия.** В `assistant.config.ts` есть незакоммиченная правка `specWidgets: true`. С этим change она не пересекается: мы трогаем `assistant.module.ts` и `agent-profile-factory.ts`, а config не меняем.

## Goals / Non-Goals

**Goals:**
- **Одни правила для двух входов.** Правила ролей, полей и ошибок одинаковы для HTTP и для инструментов агента. Таблица «действие → роль» живёт в одном месте, и тест не даёт ей разойтись с `@Roles`.
- **Один слой логики.** Инструменты — тонкий адаптер interface-слоя над теми же use case'ами, что и контроллеры. Своей бизнес-логики у них нет.
- **Без миграций БД.**

**Non-Goals:**
- **Подтверждение на сервере.** Черновики и токены подтверждения, как у пакетного создания задач, не делаем (см. D4).
- **Telegram и UI.** Профиль «Telegram» и веб-UI портала не меняются. Новые эндпоинты делаются для симметрии API, но фикстуры контрактов портала под них не заводим, пока их не использует UI.
- **Доменные события.** Новых событий на создание и изменение продукта, агента и навыка нет. Смена статуса навыка, как и раньше, публикует `portal.skill_status_changed` через существующий use case.

## Decisions

### D1. Возможность `portal` в модуле `portal`, режим `fork`
`PortalAgentCapability` лежит в `portal/interface/agent/`. Модуль отдаёт её под токеном `PORTAL_AGENT_CAPABILITY` из `shared/agent-capability/agent-capability-tokens.ts`. `AssistantModule` импортирует `PortalModule` и добавляет возможность в список `AgentProfileFactory` профиля «приложение». Режим `fork` нужен, потому что спека требует историю чата: продолжение заявки и подтверждение карточки следующим сообщением. Модель и параметры задаются в `PORTAL_AGENT_CONFIG` в новом `portal/portal.config.ts`, по образцу `TASKS_AGENT_CONFIG`. Обратной зависимости `portal` → `assistant` нет, поэтому цикла модулей не будет.

*Альтернатива:* добавить инструменты портала прямо оркестратору. Отклонена: так нарушается требование «возможности подключаются модулями», а промпт оркестратора раздувается.

### D2. Роли проверяет адаптер инструментов по общей таблице политики
- **Таблица политики.** В домене портала появляется таблица `PORTAL_ACTION_ROLES` (`domain/portal-action-policy.ts`): действие → требуемая системная роль или `null` (любой вошедший). Например, `product.create → admin`, `agent.update → developer`, `request.submit → null`.
- **Порт ролей.** Порт `PortalActorRoles.systemRoles(userId)` реализует адаптер `infrastructure/auth-portal-actor-roles.ts` поверх `ACCESS_SCOPE_RESOLVER.effective`; `PortalModule` импортирует `AuthModule`.
- **Проверка в инструменте.** Каждый инструмент, прежде чем вызвать use case, получает роли собеседника. Если роли не хватает, инструмент возвращает модели отказ «действие доступно только …», данные не меняются.
- **Свежие роли.** Роли читаются на каждый вызов, а не берутся из токена. Поэтому снятие роли посреди диалога действует сразу, как требует спека.
- **HTTP не меняется.** Контроллеры оставляют `@Roles`. Тест `portal-action-policy.spec.ts` проходит по маршрутам контроллеров портала и сверяет метаданные `@Roles` с таблицей: правило задано в одном месте, а расхождение ловит тест.

*Альтернатива:* передавать actor в use case'ы и проверять роли там. Логичнее с точки зрения DDD, но пришлось бы переписать сигнатуры и тесты примерно 15 существующих use case'ов и контроллеров. Для change такого объёма это слишком дорого. Таблица и тест сверки дают ту же гарантию, что правило одно.

*Альтернатива:* выдавать модели разный набор инструментов по ролям. Отклонена: `buildAgent` синхронный, роли могут смениться посреди диалога, а проверка на вызове нужна всё равно. Поэтому набор инструментов у всех одинаковый, отказывает сам вызов. В промпт добавляется правило: если инструмент ответил отказом по правам, повторять вызов нельзя.

### D3. Состав инструментов
Инструменты работают с идентификаторами из ответов инструментов чтения. Пользователю идентификаторы не показываются, промпт требует называть записи по названию. Неоднозначность модель решает по результатам чтения, как в правиле 3 агента задач.

| Инструмент | Действие (политика) | Use case |
|---|---|---|
| `get_catalog` `{ onlyLaunched? }` | `catalog.read` (все) | `GetCatalogUseCase`; фильтр `launched` применяет адаптер |
| `get_agent_guide` `{ agentId }` | `guide.read` (все) | `GetAgentGuideUseCase` |
| `get_archive` | `archive.read` (developer) | `GetArchiveUseCase` |
| `list_departments` | `product.set_departments` (admin) | порт `DepartmentLookup`, новый метод списка |
| `submit_request` `{ поля заявки без вложений }` | `request.submit` (все) | `SubmitRequestUseCase` |
| `list_my_requests`, `get_request` `{ requestId }` | `request.read_own` (все) | `ListMyRequestsUseCase`, `GetRequestUseCase` (чужая → «не найдена») |
| `create_product` `{ name }`, `update_product` `{ productId, name }` | admin | новые `CreateProductUseCase`, `UpdateProductUseCase` |
| `set_product_departments` `{ productId, departmentIds }` | admin | `SetProductDepartmentsUseCase` |
| `create_agent` `{ name, productIds }`, `update_agent` `{ agentId, name?, productIds? }` | developer | новые `CreateAgentUseCase`, `UpdateAgentUseCase` |
| `archive_agent`, `restore_agent` `{ agentId }` | developer | `ArchiveAgentUseCase.execute` / `.restore` |
| `create_skill` `{ agentId, name, description }`, `update_skill` `{ skillId, name?, description? }` | developer | `CreateSkillUseCase`, новый `UpdateSkillUseCase` |
| `change_skill_status` `{ skillId, status }` | developer | `ChangeSkillStatusUseCase` |
| `archive_skill`, `restore_skill` `{ skillId }` | developer | `ArchiveSkillUseCase.execute` / `.restore` |
| `save_agent_guide` `{ agentId, body }` | developer | `SaveAgentGuideUseCase` |

Для «что ты умеешь» отдельный инструмент не нужен: `get_catalog` с `onlyLaunched: true` возвращает только запущенные навыки неархивных агентов, так что модели не из чего домыслить «доступность» навыков в разработке. Инструкцию агента модель дочитывает через `get_agent_guide`.

Инструментов удаления, разбора заявок (`take`, `accept`, `reject`), багов, комментариев и вложений нет: границы спеки обеспечивает сам набор инструментов, промпт только объясняет отказ.

### D4. Подтверждение — правилами скилла, без серверного черновика
Правила карточки, «было → стало», правки, отказа и пакета действий описаны в скилле `portal/interface/agent/skills/catalog-changes/SKILL.md` (+ `request-submission/SKILL.md` для заявки) и подключаются middleware'ом по образцу `createTaskSkillsMiddleware`. Мутирующие инструменты выполняют действие сразу.

*Альтернатива:* серверный черновик, как `TaskBatchDraft` (propose → confirm по `draftId`). Он гарантирует, что без карточки ничего не изменится, но требует таблицы, use case'ов и тестов для каждого вида действия, а их 12. Отклонена, потому что риск ограничен:
- менять каталог могут только developer и admin;
- все изменения обратимы: переименование, архив и восстановление, смена набора продуктов;
- удаления нет.

Риск и защита от него — в разделе Risks. Если потребуется жёсткая гарантия, черновик добавляется позже без изменения спеки.

### D5. Создание и изменение продукта и агента: общий сервис slug и названия
Логику `createWithFreeSlug` и проверку занятого названия выносим из `AcceptRequestUseCase` в application-сервис `CatalogEntryCreator`: `createProduct(name)` и `createAgent(name, productIds)` с повтором при `SlugTakenError`. Его используют `AcceptRequestUseCase`, `CreateProductUseCase` и `CreateAgentUseCase`.

Изменения:
- **Product** становится сущностью с методом `rename(CatalogName)`. Это нужно и для проверки «то же название в другом регистре — не конфликт»: сравниваем ключ `lower(btrim)` с текущим.
- **Agent** получает `rename(name)` и `replaceProducts(ids)` (непустой набор, дубликаты схлопываются, `ensureActive`).
- **Репозиторий.** `saveAgent` расширяется до полного сохранения: `name`, `archived_at` и синхронизация `portal_agent_products` (удалить лишние, добавить недостающие). Добавляется `saveProduct`.
- **Конкурентность.** Чтение `findAgentForUpdate` и `findProductForUpdate` (новый) идёт в транзакции. Гонка переименований ловится уникальным индексом: адаптер переводит `unique_violation` по `portal_agents_name_uq` или `portal_products_name_uq` в `AgentNameTakenError` или `ProductNameTakenError` (409).
- **Продукты в наборе.** Существование проверяет `findProductsByIds`; неизвестный id → `ProductNotFoundError` (404).

### D6. Изменение навыка
`Skill` получает `rename(SkillName)` и `describe(text)`; `ensureEditable()` бросает `SkillArchivedError` для архивного навыка. Архивного агента проверяет use case: `findAgentForShare` и `ensureActive`. В `SkillRepository` добавляется `saveDetails(skill)`: `UPDATE name, description` без статуса, чтобы не конфликтовать с оптимистичной проверкой статуса. Ответ строится через `SkillQuery.findView` + `toSkillView`, как в `CreateSkillUseCase`.

### D7. HTTP-эндпоинты
- **Новые маршруты** `/portal`:
  - `POST /products`, `PATCH /products/:id` — `@Roles('admin')`;
  - `POST /agents`, `PATCH /agents/:id` — `@Roles('developer')`;
  - `PATCH /skills/:id` — `@Roles('developer')`.
- **Схемы и ошибки.** Zod-схемы лежат в `catalog.schemas.ts` и `skills.schemas.ts`. В PATCH обязательно хотя бы одно поле, иначе 400. Ошибки маппятся в статусы существующим маппингом портала, коды из спеки — 400/403/404/409.
- **Порядок маршрутов.** Маршруты объявляются до параметрических, где есть пересечения (`agents/:id/archive` и т. п. уже существуют).

### D8. Ответы и ошибки инструментов
Инструменты возвращают JSON-строку с краткими данными: названия, статусы, `slug`, id для последующих вызовов. Доменные ошибки (`BaseError` с кодом) переводятся в понятный русский текст отказа по таблице `explainPortalError`; образец — `explainBatch` в `task-tools.ts`. Неожиданные ошибки дают обобщённый ответ «не удалось выполнить» и пишутся в лог со стеком; стек модели не передаётся. В лог попадают `userId`, имя инструмента и итог. Тексты заявок и инструкций в лог не пишутся (правило `logging.md`).

### D9. Промпт
`buildPortalAgentPrompt()` описывает:
- роль специалиста;
- инструменты;
- правила: не придумывать значения, переспрашивать при неоднозначности, называть записи по названию, не повторять вызов после отказа по правам, перед изменением следовать скиллу, отвечать коротко по-русски;
- границы: что делается только в портале.

`description` возможности перечисляет темы для маршрутизации оркестратором: возможности агентов, каталог, заявки, изменения каталога. Отдельное правило в промпте оркестратора не нужно: `buildOrchestratorPrompt` строится из `description` возможностей.

## Risks / Trade-offs

- **[Риск] Модель вызовет мутирующий инструмент без подтверждения пользователя** (D4) → защита:
  - явное правило в промпте и скилле;
  - тест capability на сценарии «показать карточку → нет вызова мутации до подтверждения» на фейковой модели;
  - права ограничены developer и admin, действия обратимы, удаления нет.

  Если это случится на практике, вводим серверный черновик.
- **[Риск] Таблица политики разойдётся с `@Roles`** → тест сверки метаданных контроллеров с `PORTAL_ACTION_ROLES` (D2).
- **[Риск] Лишний запрос к БД за ролями на каждый вызов инструмента** → вызовов инструментов за ход мало, задержка пренебрежимо мала по сравнению с вызовом LLM. Если `effective` вызывается внутри `RequestContext`, он мемоизирован на время запроса: роль, снятая посреди одного хода агента, подействует со следующего сообщения. Сценарий спеки (подтверждение карточки следующим сообщением) это покрывает.
- **[Компромисс] Каталог отдаётся модели целиком** → сейчас в нём десятки агентов и навыков, ответ укладывается в несколько тысяч токенов. Если каталог вырастет, добавим фильтр по агенту и продукту в `get_catalog`. Спеку это не меняет.
- **[Риск] Рефакторинг `AcceptRequestUseCase` на `CatalogEntryCreator` сломает принятие заявки** → существующие тесты `accept-request.use-case.spec.ts` и e2e `portal-flow.e2e.spec.ts` прогоняются без изменений ожиданий.
- **[Компромисс] Пакет действий не атомарен:** каждое действие — отдельный вызов, частичный успех возможен → спека этого и требует: результат сообщается по каждому действию.

## Migration Plan

1. Миграций БД нет: индексы уникальности и таблица связей уже есть.
2. Деплой backend. Специалист по порталу появляется в профиле «приложение» сразу.
3. Начальное наполнение по runbook, `openspec/changes/portal-agent-tools/runbook.md` создаётся в задачах:
   1. `seed:portal`, если каталог пуст;
   2. администратор в чате CC создаёт недостающие продукты и назначает отделы;
   3. разработчик заводит агентов, навыки со статусами и инструкции.
4. **Откат.**
   - Убрать возможность из списка `AgentProfileFactory` (одна строка) и задеплоить.
   - Новые эндпоинты безопасно оставить или откатить вместе с релизом.
   - Данные, созданные через агента, — обычные записи каталога, откат их не трогает.

## Open Questions

- **Модель специалиста.** По умолчанию берём ту же, что у агента задач (`anthropic/claude-haiku-5.5`, low reasoning). Если качество карточек окажется слабым, поменяем в `PORTAL_AGENT_CONFIG` без изменения спек и задач.
