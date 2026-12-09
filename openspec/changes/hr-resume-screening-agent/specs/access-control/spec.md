## MODIFIED Requirements

### Requirement: Каталог прав
Система SHALL определять закрытый каталог прав в виде пар «ресурс.действие». Каталог MUST содержать: `tasks.read`, `tasks.update`, `tasks.delete`, `tasks.create`, `transcripts.read`, `transcripts.update`, `site_monitor.read`, `recruiting.screen`. Права `tasks.read`, `tasks.update`, `tasks.delete`, `transcripts.read`, `transcripts.update` MUST иметь область действия; `tasks.create`, `site_monitor.read` и `recruiting.screen` области не имеют. Каталог MUST расширяться добавлением новых пар без изменения механизма ролей. Роль MUST NOT содержать право, которого нет в каталоге.

Право `site_monitor.read` разрешает просмотр отчётов монитора сайта. Системная роль `admin` MUST иметь его, как и все права каталога. Системные роли `developer` и `employee` MUST NOT получать его по умолчанию: право выдаётся через роль, которую назначает администратор.

Право `recruiting.screen` разрешает подбор резюме на hh.ru через агента: предпросмотр поиска, разбор таблицы, запуск, статус и отмену своих задач отбора. Системная роль `admin` MUST иметь его. Системные роли `developer` и `employee` MUST NOT получать его по умолчанию: право выдаётся через роль, которую назначает администратор.

#### Scenario: Неизвестное право
- **WHEN** администратор сохраняет роль с правом `tasks.export`
- **THEN** система отвечает 400 и роль не меняется

#### Scenario: Область у права без области
- **WHEN** администратор указывает область для `tasks.create`
- **THEN** система отвечает 400

#### Scenario: Право монитора сайта в каталоге
- **WHEN** администратор запрашивает `GET /admin/permissions`
- **THEN** в ответе есть `site_monitor.read` без допустимых областей

#### Scenario: Роль «Монитор сайта»
- **WHEN** администратор создаёт роль «Монитор сайта» с правом `site_monitor.read` без области и назначает её сотруднику
- **THEN** `GET /auth/me` этого сотрудника содержит `site_monitor.read`, без нового входа

#### Scenario: Область у права монитора
- **WHEN** администратор сохраняет роль с `site_monitor.read` = `all`
- **THEN** система отвечает 400 и роль не меняется

#### Scenario: Стартовые роли без права монитора
- **WHEN** сотрудник имеет только роль `employee` или `developer`
- **THEN** в его эффективных правах нет `site_monitor.read`

#### Scenario: Право подбора резюме в каталоге
- **WHEN** администратор запрашивает `GET /admin/permissions`
- **THEN** в ответе есть `recruiting.screen` без допустимых областей

#### Scenario: Роль «Рекрутер»
- **WHEN** администратор создаёт роль «Рекрутер» с правом `recruiting.screen` и назначает её сотруднику
- **THEN** `GET /auth/me` этого сотрудника содержит `recruiting.screen`, без нового входа

#### Scenario: Стартовые роли без права подбора
- **WHEN** сотрудник имеет только роль `employee` или `developer`
- **THEN** в его эффективных правах нет `recruiting.screen`
