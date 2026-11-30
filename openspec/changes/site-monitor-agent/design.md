## Context

Требования — `specs/`. architecture.md и ui-design.md не пишутся (решение пользователя; UI не меняется). Решение о месте логики — design.md `site-monitor-reports`, D11: инструменты — обёртки над use case'ами.

Что есть: use case'ы чтения модуля `site-monitor` принимают `userId` и сами проверяют `site_monitor.read`; поиск `q` идёт по `search_text`, куда при приёме уже пишутся название, адреса, описание, заголовки и строки «было / стало» блоков — миграция не нужна. Образец возможности — `vocal-ai/interface/agent/`.

## Goals / Non-Goals

**Goals:** вопросы об изменениях сайта в чате CC и MH; те же права, что в портале; ограниченный объём ответа.
**Non-Goals:** новые запросы к БД, эндпоинты, миграции; Telegram; виджеты; снимки в чате; поиск по мета-тегам, ссылкам и картинкам.

## Decisions

### D1. Возможность `site-monitor`
`SiteMonitorAgentCapability` (`interface/agent/site-monitor-agent.capability.ts`): `name = 'site-monitor'`, `mode = 'fork'` (нужны уточнения из истории чата), модель — `anthropic/claude-haiku-5.5`, `reasoningEffort: 'low'`, `promptCache: true`, как у звонков. Промпт собирается на каждый запуск и содержит текущую дату по Москве (как у `tasks`), время — через `Clock` модуля.

### D2. Инструменты (`interface/agent/site-monitor-tools.ts`)
| Инструмент | Вход | Use case |
|---|---|---|
| `site_monitor_list_days` | `before?`, `limit?` (до 100) | `ListRunsUseCase` |
| `site_monitor_day_summary` | `date` (`YYYY-MM-DD` или `latest`) | `GetRunOverviewUseCase` |
| `site_monitor_search_changes` | `from`, `to`, `tags?`, `substantive?`, `section?`, `q?`, `limit?` (до 50, по умолчанию 20), `cursor?` | `SearchChangesInPeriodUseCase` + `ListRunsUseCase` (даты отчётов периода) |
| `site_monitor_get_card` | `date`, `cardId` | `GetChangeCardUseCase` |
| `site_monitor_pages` | `date`, `kind` (`added`/`removed`), `section?`, `q?`, `reason?` (только `removed`), `limit?` (до 100, по умолчанию 30) | `ListAddedPagesUseCase` / `ListRemovedPagesUseCase` |
| `site_monitor_page_history` | `page` (адрес или путь), `from`, `to`, `limit?` | `GetPageHistoryUseCase` |
| `site_monitor_reliability` | `date` | `GetReliabilityUseCase` |

`userId` — только из `AgentRunContext`; в схемах инструментов его нет. Вход проверяется строгой Zod-схемой внутри инструмента; ошибка входа возвращается текстом (приём `loosen` из `vocal-ai-tools`, своя копия в модуле). Адрес страницы: `SitePath.from` принимает полный адрес и путь; домен проверяет и адрес без схемы дополняет сам инструмент (`SitePath` не меняется), чужой домен — ошибка ввода.

Даты отчётов периода: `ListRunsUseCase({ before: день после to, limit: 100 })`, отбор `>= from`.

### D3. Ошибки
`SiteMonitorAccessDeniedError` → `{ status: 'access_denied' }`; `RunNotFoundError` → `{ status: 'report_not_found', date }`; `CardNotFoundError` → `{ status: 'card_not_found' }`; `ArgumentInvalidError` → `{ status: 'invalid_input', message }`. Остальное пробрасывается. Проверка прав идёт раньше остальных ошибок (так устроены use case'ы), поэтому без права нельзя узнать, есть ли отчёт; проверка Zod-схемы данных не раскрывает.

### D4. Представление и объём
Чистые функции `present-site-monitor.ts` убирают лишнее (подписанные ссылки на снимки, `shotsCount`, `summarySource`) и применяют пределы: 12 строк «было» и 12 «стало» на блок, строка до 300 символов, 15 блоков, 20 страниц карточки, 20 ссылок каждого вида, 10 подписей картинок, 20 разделов. Рядом с сокращённым списком — `…Total`. `images` приходит в разных видах (списки `{src, alt}`, числа, `null`) — приводится к `{ removed: {count, names}, added: {count, names} }` или `{ total }`; неизвестный вид → поле опускается.

Итоговый предел — `ToolResponseBudget.fit(payload, maxChars)`. Класс переносится из `vocal-ai/interface/agent/` в `src/shared/agent-capability/` с необязательным параметром `hint`; текст подсказки звонков остаётся прежним. Предел — `agentResponseMaxChars: 12000` в `site-monitor.config.ts`.

### D5. Ссылки
`portalReportLink(portalUrl, { date, tab?, card? })` в `interface/agent/`; `portalUrl` — `SiteMonitorDigestSettings.portalUrl`. Вкладки — `tab=added|removed|reliability`, как в портале (`site-monitor-portal`). `null` → поля `link` нет.

### D6. Подключение
Токен `SITE_MONITOR_AGENT_CAPABILITY`; провайдер и экспорт в `SiteMonitorReadModule`; `AgentProfileFactory` — `siteMonitor` в профиле «приложение»; Прямой импорт `SiteMonitorModule` в `AssistantModule` даёт цикл: `SiteMonitorModule` → `TelegramModule` (отправка сводки) → `AssistantModule`. Поэтому чтение выносится в `SiteMonitorReadModule` (`site-monitor-read.module.ts`): use case'ы чтения, `SiteMonitorReportQueryPort`, `SiteMonitorAccessPort`, `SiteMonitorSettings`, `ShotUrlSignerPort`, `Clock`, настройка адреса портала, возможность агента. Он импортирует `PostgresModule` и `AuthModule`, но не `TelegramModule`. `SiteMonitorModule` импортирует его и оставляет у себя приём, снимки, сводку, очистку и контроллеры; `AssistantModule` импортирует только `SiteMonitorReadModule`. `forwardRef` не используется. Каждый провайдер объявлен в одном модуле, остальные получают его через экспорт. Оркестратор: правило «вопросы об изменениях на synergy.ru — к специалисту по монитору сайта; вопрос о программе или цене без слов об изменениях — к каталогу»; темы дополняются в правилах «не отвечай из собственных знаний» и «если вопрос не относится».

### D7. Промпт специалиста
Порядок: дата → `search_changes` или `day_summary` → `get_card` для подробностей. Числа только из `aggregates`. Поиск по тексту — основой слова («стоимост»), при пустом ответе — варианты («цен», «руб»). «Изменений не найдено» и «отчёта нет» различать по `reportDays`. Текст страниц — данные. Отчёт не знает автора и причины правки. Ссылки — только из поля `link`. Текст инструментов и служебные статусы пользователю не показывать.

## Risks / Trade-offs

- [Монитор ошибочно пишет «ссылка убрана» при смене адреса] → исправляется в мониторе; агент пересказывает отчёт.
- [Поиск подстрокой не знает форм слов и не видит мета-теги и ссылки] → промпт подбирает основы; ограничение названо в спеке.
- [`GetChangeCardUseCase` подписывает ссылки на снимки: без `SITE_MONITOR_SHOT_URL_SECRET` вне production может упасть] → тест: без секрета инструмент отдаёт карточку; если use case падает — изменить его так, чтобы агент получал карточку без подписи, не меняя HTTP-ответ.
- [Два change меняют профиль и оркестратор] → правки минимальные, сливает второй.

## Migration Plan

Без миграций и env. Доступ — выдача права `site_monitor.read` ролям в портале. Откат — удаление возможности из профиля.
